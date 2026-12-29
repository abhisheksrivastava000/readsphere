import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AudioJob } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AudiobooksService } from '../audiobooks/audiobooks.service';
import { BookTextService } from '../ai/book-text.service';
import { BookStorageService } from '../storage/book-storage.service';
import { articleRequiresPayment } from '../space/article-access';

const DEFAULT_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';
const AUDIO_PREFIX = 'audio/';
const WORKER_INTERVAL_MS = 15_000;

export type NarrationStatus = {
  status: 'NONE' | AudioJob['status'];
  ready: boolean;
  configured: boolean;
  audioUrl: string | null;
  error: string | null;
  jobId: string | null;
};

function narrationText(article: { category: string; title: string; subtitle: string; body: string }) {
  const text = article.body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (article.category.trim().toLowerCase() === 'article') {
    return [article.title.trim(), article.subtitle.trim(), text].filter(Boolean).join('. ');
  }
  return text;
}

@Injectable()
export class NarrationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NarrationService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audiobooks: AudiobooksService,
    private readonly storage: BookStorageService,
    private readonly bookText: BookTextService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.runLoop(), WORKER_INTERVAL_MS);
    void this.runLoop();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private isConfigured() {
    return Boolean(this.config.get<string>('ELEVENLABS_API_KEY'));
  }

  private voiceId() {
    return this.config.get<string>('ELEVENLABS_VOICE_ID') || DEFAULT_VOICE_ID;
  }

  private async assertArticleVisible(viewerId: string, articleId: string) {
    const article = await this.prisma.article.findUnique({
      where: { id: articleId },
      select: { id: true, authorId: true, status: true, visibility: true, body: true },
    });
    if (!article || (article.status === 'DRAFT' && article.authorId !== viewerId)) {
      throw new NotFoundException('Article not found');
    }
    if (article.authorId !== viewerId) {
      const requirement = articleRequiresPayment(article);
      if (requirement === 'subscription') {
        const subscription = await this.prisma.subscription.findUnique({
          where: { userId: viewerId },
          select: { status: true, periodEnd: true },
        });
        const active = Boolean(subscription && subscription.status === 'ACTIVE' && subscription.periodEnd > new Date());
        if (!active) throw new ForbiddenException('Become a paid member to listen to this article.');
      } else if (requirement === 'purchase') {
        const purchase = await this.prisma.articlePurchase.findUnique({
          where: { articleId_userId: { articleId, userId: viewerId } },
          select: { id: true },
        });
        if (!purchase) throw new ForbiddenException('Buy this article to listen to it.');
      }
    }
    return article;
  }

  private async assertBookAudioAccess(viewerId: string, bookId: string) {
    const book = await this.prisma.book.findUnique({
      where: { id: bookId },
      select: { id: true, priceCents: true, files: { select: { id: true } } },
    });
    if (!book) throw new NotFoundException('Book not found');
    const now = new Date();
    const [item, rental, subscription] = await Promise.all([
      this.prisma.libraryItem.findUnique({
        where: { userId_bookId: { userId: viewerId, bookId } },
        select: { hasAudio: true },
      }),
      this.prisma.rental.findFirst({
        where: { userId: viewerId, bookId, kind: 'AUDIO', expiresAt: { gt: now } },
        select: { id: true },
      }),
      this.prisma.subscription.findUnique({
        where: { userId: viewerId },
        select: { status: true, periodEnd: true },
      }),
    ]);
    const activeSubscription = Boolean(subscription && subscription.status === 'ACTIVE' && subscription.periodEnd > now);
    const freeBook = book.priceCents === 0 && book.files.length > 0;
    if (!item?.hasAudio && !rental && !activeSubscription && !freeBook) {
      throw new ForbiddenException('Buy or rent this audiobook to listen.');
    }
    return book;
  }

  async getBookNarration(viewerId: string, bookId: string): Promise<NarrationStatus> {
    await this.assertBookAudioAccess(viewerId, bookId);
    const job = await this.prisma.audioJob.findFirst({
      where: { bookId },
      orderBy: { createdAt: 'desc' },
    });
    return this.toStatus('books', bookId, job);
  }

  async requestBookNarration(viewerId: string, bookId: string): Promise<NarrationStatus> {
    const book = await this.assertBookAudioAccess(viewerId, bookId);
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        'Generated audio is not configured. Set ELEVENLABS_API_KEY to enable stored narration.',
      );
    }
    const latest = await this.prisma.audioJob.findFirst({
      where: { bookId },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && (latest.status === 'READY' || latest.status === 'QUEUED' || latest.status === 'PROCESSING')) {
      return this.toStatus('books', bookId, latest);
    }
    if (!book.files.length) {
      throw new NotFoundException('This book has no readable file to narrate.');
    }
    const job = await this.prisma.audioJob.create({
      data: { bookId, voice: this.voiceId(), status: 'QUEUED' },
    });
    void this.runLoop();
    return this.toStatus('books', bookId, job);
  }

  async getBookAudio(viewerId: string, bookId: string): Promise<Buffer> {
    await this.assertBookAudioAccess(viewerId, bookId);
    const job = await this.prisma.audioJob.findFirst({
      where: { bookId, status: 'READY' },
      orderBy: { createdAt: 'desc' },
    });
    if (!job?.storageKey) throw new NotFoundException('Narration audio is not ready for this book.');
    return this.storage.readAudio(job.storageKey);
  }

  async getArticleNarration(viewerId: string, articleId: string): Promise<NarrationStatus> {
    await this.assertArticleVisible(viewerId, articleId);
    const job = await this.prisma.audioJob.findFirst({
      where: { articleId },
      orderBy: { createdAt: 'desc' },
    });
    return this.toStatus('articles', articleId, job);
  }

  async requestArticleNarration(viewerId: string, articleId: string): Promise<NarrationStatus> {
    const article = await this.assertArticleVisible(viewerId, articleId);
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        'Generated audio is not configured. Set ELEVENLABS_API_KEY to enable stored narration.',
      );
    }
    const latest = await this.prisma.audioJob.findFirst({
      where: { articleId },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && (latest.status === 'READY' || latest.status === 'QUEUED' || latest.status === 'PROCESSING')) {
      return this.toStatus('articles', articleId, latest);
    }
    if (!article.body.trim()) {
      throw new NotFoundException('This post has no text to narrate.');
    }
    const job = await this.prisma.audioJob.create({
      data: { articleId, voice: this.voiceId(), status: 'QUEUED' },
    });
    void this.runLoop();
    return this.toStatus('articles', articleId, job);
  }

  async getArticleAudio(viewerId: string, articleId: string): Promise<Buffer> {
    await this.assertArticleVisible(viewerId, articleId);
    const job = await this.prisma.audioJob.findFirst({
      where: { articleId, status: 'READY' },
      orderBy: { createdAt: 'desc' },
    });
    if (!job?.storageKey) throw new NotFoundException('Narration audio is not ready for this post.');
    return this.storage.readAudio(job.storageKey);
  }

  private toStatus(scope: 'articles' | 'books', targetId: string, job: AudioJob | null): NarrationStatus {
    const status = job?.status ?? 'NONE';
    const ready = status === 'READY' && Boolean(job?.storageKey);
    return {
      status,
      ready,
      configured: this.isConfigured(),
      audioUrl: ready ? `/narration/${scope}/${encodeURIComponent(targetId)}/audio` : null,
      error: status === 'FAILED' ? job?.error ?? 'Audio generation failed.' : null,
      jobId: job?.id ?? null,
    };
  }

  private async runLoop() {
    if (this.running) return;
    this.running = true;
    try {
      while (await this.processNextJob()) {
        // Keep draining queued jobs one at a time.
      }
    } catch (error) {
      this.logger.error('Narration worker loop failed', error instanceof Error ? error.stack : undefined);
    } finally {
      this.running = false;
    }
  }

  private async processNextJob(): Promise<boolean> {
    const next = await this.prisma.audioJob.findFirst({
      where: { status: 'QUEUED' },
      orderBy: { createdAt: 'asc' },
    });
    if (!next) return false;
    const claim = await this.prisma.audioJob.updateMany({
      where: { id: next.id, status: 'QUEUED' },
      data: { status: 'PROCESSING', error: null },
    });
    if (claim.count === 0) return true;

    try {
      if (!this.isConfigured()) {
        throw new ServiceUnavailableException('Audio generation is not configured.');
      }
      let text = '';
      let storageKey = '';
      if (next.articleId) {
        const article = await this.prisma.article.findUnique({
          where: { id: next.articleId },
          select: { category: true, title: true, subtitle: true, body: true },
        });
        if (!article) throw new NotFoundException('Article not found.');
        text = narrationText(article);
        if (!text) throw new NotFoundException('Article has no text to narrate.');
        storageKey = `${AUDIO_PREFIX}articles/${next.id}.mp3`;
      } else if (next.bookId) {
        const book = await this.prisma.book.findUnique({
          where: { id: next.bookId },
          select: {
            title: true,
            author: true,
            files: { select: { format: true, storageKey: true } },
          },
        });
        if (!book) throw new NotFoundException('Book not found.');
        const file = book.files.find((candidate) => candidate.format === 'EPUB' || candidate.format === 'PDF');
        if (!file) throw new NotFoundException('This book has no readable file to narrate.');
        const content = await this.storage.read(file.storageKey);
        const sections = await this.bookText.extract(file.format, content);
        text = [
          book.title.trim(),
          book.author.trim() ? `by ${book.author.trim()}` : '',
          ...sections.map((section) => section.text),
        ].filter(Boolean).join('\n\n').trim();
        if (!text) throw new NotFoundException('This book has no extractable text to narrate.');
        storageKey = `${AUDIO_PREFIX}books/${next.id}.mp3`;
      } else {
        throw new NotFoundException('Audio job has no article or book.');
      }
      const audio = await this.audiobooks.generate({ text, voiceId: next.voice || this.voiceId() });
      await this.storage.putAudio(storageKey, audio);
      await this.prisma.audioJob.update({
        where: { id: next.id },
        data: { status: 'READY', storageKey, error: null },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Audio generation failed.';
      await this.prisma.audioJob
        .update({ where: { id: next.id }, data: { status: 'FAILED', error: message.slice(0, 500) } })
        .catch(() => undefined);
    }
    return true;
  }
}

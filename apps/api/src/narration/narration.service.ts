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

  async getArticleNarration(viewerId: string, articleId: string): Promise<NarrationStatus> {
    await this.assertArticleVisible(viewerId, articleId);
    const job = await this.prisma.audioJob.findFirst({
      where: { articleId },
      orderBy: { createdAt: 'desc' },
    });
    return this.toStatus(articleId, job);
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
      return this.toStatus(articleId, latest);
    }
    if (!article.body.trim()) {
      throw new NotFoundException('This post has no text to narrate.');
    }
    const job = await this.prisma.audioJob.create({
      data: { articleId, voice: this.voiceId(), status: 'QUEUED' },
    });
    void this.runLoop();
    return this.toStatus(articleId, job);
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

  private toStatus(articleId: string, job: AudioJob | null): NarrationStatus {
    const status = job?.status ?? 'NONE';
    const ready = status === 'READY' && Boolean(job?.storageKey);
    return {
      status,
      ready,
      configured: this.isConfigured(),
      audioUrl: ready ? `/narration/articles/${encodeURIComponent(articleId)}/audio` : null,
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
      if (!next.articleId) {
        throw new NotFoundException('Only article narration jobs are supported right now.');
      }
      const article = await this.prisma.article.findUnique({
        where: { id: next.articleId },
        select: { category: true, title: true, subtitle: true, body: true },
      });
      if (!article) throw new NotFoundException('Article not found.');
      const text = narrationText(article);
      if (!text) throw new NotFoundException('Article has no text to narrate.');
      const audio = await this.audiobooks.generate({ text, voiceId: next.voice || this.voiceId() });
      const storageKey = `${AUDIO_PREFIX}articles/${next.id}.mp3`;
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

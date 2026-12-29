import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StoryKind } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { CreateStoryDto } from './dto/story.dto';

export const MAX_STORY_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_STORY_BYTES = 10 * 1024 * 1024;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

type MediaKind = 'AUDIO' | 'VIDEO';
type MediaType = { kind: MediaKind; ext: string; container: 'mp3' | 'ftyp' | 'ogg' | 'wav' | 'ebml'; mimeType: string };
type ImageType = { mimeType: string; extension: string };

const MEDIA_TYPES: Record<string, MediaType> = {
  'audio/mpeg': { kind: 'AUDIO', ext: 'mp3', container: 'mp3', mimeType: 'audio/mpeg' },
  'audio/mp3': { kind: 'AUDIO', ext: 'mp3', container: 'mp3', mimeType: 'audio/mpeg' },
  'audio/mp4': { kind: 'AUDIO', ext: 'm4a', container: 'ftyp', mimeType: 'audio/mp4' },
  'audio/x-m4a': { kind: 'AUDIO', ext: 'm4a', container: 'ftyp', mimeType: 'audio/mp4' },
  'audio/m4a': { kind: 'AUDIO', ext: 'm4a', container: 'ftyp', mimeType: 'audio/mp4' },
  'audio/ogg': { kind: 'AUDIO', ext: 'ogg', container: 'ogg', mimeType: 'audio/ogg' },
  'audio/wav': { kind: 'AUDIO', ext: 'wav', container: 'wav', mimeType: 'audio/wav' },
  'audio/x-wav': { kind: 'AUDIO', ext: 'wav', container: 'wav', mimeType: 'audio/wav' },
  'audio/wave': { kind: 'AUDIO', ext: 'wav', container: 'wav', mimeType: 'audio/wav' },
  'audio/webm': { kind: 'AUDIO', ext: 'webm', container: 'ebml', mimeType: 'audio/webm' },
  'video/mp4': { kind: 'VIDEO', ext: 'mp4', container: 'ftyp', mimeType: 'video/mp4' },
  'video/webm': { kind: 'VIDEO', ext: 'webm', container: 'ebml', mimeType: 'video/webm' },
  'video/quicktime': { kind: 'VIDEO', ext: 'mov', container: 'ftyp', mimeType: 'video/quicktime' },
  'video/ogg': { kind: 'VIDEO', ext: 'ogv', container: 'ogg', mimeType: 'video/ogg' },
};

const userSelect = {
  id: true,
  email: true,
  profile: { select: { name: true, avatarUrl: true } },
} as const;

function displayName(user: { email: string; profile: { name: string | null } | null }) {
  return user.profile?.name?.trim() || user.email.split('@')[0];
}

function hasMediaSignature(buffer: Buffer, container: MediaType['container']) {
  if (buffer.length < 12) return false;
  if (container === 'mp3') {
    return buffer.subarray(0, 3).toString() === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
  }
  if (container === 'ftyp') {
    return buffer.subarray(4, 8).toString() === 'ftyp';
  }
  if (container === 'ogg') {
    return buffer.subarray(0, 4).toString() === 'OggS';
  }
  if (container === 'wav') {
    return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WAVE';
  }
  return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
}

function detectImageType(buffer: Buffer): ImageType | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  const head = buffer.subarray(0, 12).toString('latin1');
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) {
    return { mimeType: 'image/gif', extension: 'gif' };
  }
  if (buffer.length >= 12 && head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  if (buffer.length >= 12 && head.slice(4, 8) === 'ftyp' && (head.slice(8, 12) === 'avif' || head.slice(8, 12) === 'avis')) {
    return { mimeType: 'image/avif', extension: 'avif' };
  }
  return null;
}

@Injectable()
export class StoryService {
  private readonly logger = new Logger(StoryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: BookStorageService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private isAdmin(role: string) {
    return role === 'ADMIN' || role === 'SUPER_ADMIN';
  }

  private mediaBaseUrl() {
    return (this.config?.get<string>('API_BASE_URL') || '').replace(/\/+$/, '');
  }

  private storyView(
    story: {
      id: string;
      userId: string;
      kind: StoryKind;
      text: string;
      storageKey: string | null;
      mimeType: string | null;
      sizeBytes: number;
      createdAt: Date;
      expiresAt: Date;
    },
    viewerId: string,
    user?: { id: string; email: string; profile: { name: string | null; avatarUrl: string | null } | null },
  ) {
    return {
      id: story.id,
      userId: story.userId,
      userName: user ? displayName(user) : '',
      avatarUrl: user?.profile?.avatarUrl ?? null,
      kind: story.kind,
      text: story.text,
      mediaUrl: story.storageKey ? `${this.mediaBaseUrl()}/stories/${encodeURIComponent(story.id)}/media` : null,
      mimeType: story.mimeType,
      sizeBytes: story.sizeBytes,
      createdAt: story.createdAt,
      expiresAt: story.expiresAt,
      mine: story.userId === viewerId,
    };
  }

  private async pruneExpired() {
    const now = new Date();
    const expired = await this.prisma.story.findMany({
      where: { expiresAt: { lte: now } },
      select: { id: true, storageKey: true },
    });
    if (!expired.length) return;
    await this.prisma.story.deleteMany({ where: { id: { in: expired.map((item) => item.id) } } });
    await Promise.all(
      expired
        .filter((item) => item.storageKey)
        .map((item) =>
          this.storage.remove(item.storageKey as string).catch((error: unknown) =>
            this.logger.warn(`Could not remove expired story file ${item.storageKey}: ${error instanceof Error ? error.message : 'unknown'}`),
          ),
        ),
    );
  }

  async listStories(viewerId: string) {
    await this.pruneExpired();
    const now = new Date();
    const follows = await this.prisma.authorFollow.findMany({
      where: { followerId: viewerId },
      select: { authorId: true },
    });
    const userIds = [viewerId, ...follows.map((follow) => follow.authorId)];
    const stories = await this.prisma.story.findMany({
      where: { userId: { in: userIds }, expiresAt: { gt: now } },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: userSelect } },
    });
    const grouped = new Map<string, { userId: string; name: string; avatarUrl: string | null; mine: boolean; latest: Date; stories: ReturnType<StoryService['storyView']>[] }>();
    for (const story of stories) {
      const existing = grouped.get(story.userId);
      const view = this.storyView(story, viewerId, story.user);
      if (existing) {
        existing.stories.push(view);
        existing.latest = story.createdAt;
      } else {
        grouped.set(story.userId, {
          userId: story.userId,
          name: displayName(story.user),
          avatarUrl: story.user.profile?.avatarUrl ?? null,
          mine: story.userId === viewerId,
          latest: story.createdAt,
          stories: [view],
        });
      }
    }
    return [...grouped.values()]
      .sort((a, b) => {
        if (a.mine !== b.mine) return a.mine ? -1 : 1;
        return b.latest.getTime() - a.latest.getTime();
      })
      .map((group) => ({
        userId: group.userId,
        name: group.name,
        avatarUrl: group.avatarUrl,
        mine: group.mine,
        stories: group.stories,
      }));
  }

  private detectFile(file: Express.Multer.File) {
    if (!file.buffer?.length) throw new BadRequestException('Choose a file to upload');
    if (file.size > MAX_STORY_BYTES || file.buffer.length > MAX_STORY_BYTES) {
      throw new BadRequestException('Story files can be up to 25 MB');
    }
    const mime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (mime.startsWith('image/')) {
      if (file.buffer.length > MAX_IMAGE_STORY_BYTES) {
        throw new BadRequestException('Story images can be up to 10 MB');
      }
      const image = detectImageType(file.buffer);
      if (!image) {
        throw new BadRequestException('Upload a valid image (PNG, JPEG, GIF, WebP or AVIF)');
      }
      return { kind: 'IMAGE' as StoryKind, ext: image.extension, mimeType: image.mimeType };
    }
    const media = MEDIA_TYPES[mime];
    if (!media || !hasMediaSignature(file.buffer, media.container)) {
      throw new BadRequestException('Upload a valid image, audio or video file (PNG, JPEG, GIF, WebP, AVIF, MP3, M4A, OGG, WAV, WebM, MP4 or MOV)');
    }
    return { kind: media.kind as StoryKind, ext: media.ext, mimeType: media.mimeType };
  }

  async createStory(viewerId: string, dto: CreateStoryDto, file?: Express.Multer.File) {
    await this.pruneExpired();
    const text = (dto.text ?? '').trim();
    if (text.length > 500) throw new BadRequestException('Story text can be up to 500 characters');
    const expiresAt = new Date(Date.now() + STORY_TTL_MS);

    if (!file) {
      if (!text) throw new BadRequestException('Write some text or choose a file for your story');
      const story = await this.prisma.story.create({
        data: { userId: viewerId, kind: 'TEXT', text, expiresAt },
        include: { user: { select: userSelect } },
      });
      return this.storyView(story, viewerId, story.user);
    }

    const media = this.detectFile(file);
    const storageKey = `stories/${viewerId}/${randomUUID()}.${media.ext}`;
    await this.storage.putFeedMedia(storageKey, file.buffer, media.mimeType);
    try {
      const story = await this.prisma.story.create({
        data: {
          userId: viewerId,
          kind: media.kind,
          text,
          storageKey,
          mimeType: media.mimeType,
          sizeBytes: file.buffer.length,
          expiresAt,
        },
        include: { user: { select: userSelect } },
      });
      return this.storyView(story, viewerId, story.user);
    } catch (error) {
      await this.storage.remove(storageKey).catch(() => undefined);
      throw error;
    }
  }

  async deleteStory(viewerId: string, role: string, id: string) {
    const story = await this.prisma.story.findUnique({ where: { id } });
    if (!story) throw new NotFoundException('Story not found');
    if (story.userId !== viewerId && !this.isAdmin(role)) {
      throw new ForbiddenException('Only the story owner can delete this story');
    }
    await this.prisma.story.delete({ where: { id } });
    if (story.storageKey) {
      await this.storage.remove(story.storageKey).catch((error: unknown) =>
        this.logger.warn(`Could not remove story file ${story.storageKey}: ${error instanceof Error ? error.message : 'unknown'}`),
      );
    }
    return { success: true };
  }

  async getStoryMedia(id: string) {
    const story = await this.prisma.story.findUnique({ where: { id } });
    if (!story || story.expiresAt.getTime() <= Date.now() || !story.storageKey || !story.mimeType) {
      throw new NotFoundException('Story not found');
    }
    const buffer = await this.storage.readFeedMedia(story.storageKey);
    return { mimeType: story.mimeType, buffer };
  }
}

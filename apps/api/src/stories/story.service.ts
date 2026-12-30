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
import { detectImageType, detectMediaType } from '../storage/media-types';
import { CreateStoryDto } from './dto/story.dto';

export const MAX_STORY_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_STORY_BYTES = 10 * 1024 * 1024;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;

const userSelect = {
  id: true,
  email: true,
  profile: { select: { name: true, avatarUrl: true } },
} as const;

function displayName(user: { email: string; profile: { name: string | null } | null }) {
  return user.profile?.name?.trim() || user.email.split('@')[0];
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
    const media = detectMediaType(mime, file.buffer);
    if (!media) {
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

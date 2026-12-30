import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { detectMediaType } from '../storage/media-types';
import { CreatePodcastDto, UpdatePodcastDto, UploadEpisodeDto } from './dto/podcast.dto';

export const MAX_EPISODE_BYTES = 25 * 1024 * 1024;

const ownerSelect = {
  id: true,
  email: true,
  profile: { select: { name: true } },
} as const;

function displayName(owner: { email: string; profile: { name: string | null } | null }) {
  return owner.profile?.name?.trim() || owner.email.split('@')[0];
}

@Injectable()
export class PodcastService {
  private readonly logger = new Logger(PodcastService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: BookStorageService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  private isAdmin(role: string) {
    return role === 'ADMIN' || role === 'SUPER_ADMIN';
  }

  private assertOwner(viewerId: string, role: string, ownerId: string) {
    if (viewerId !== ownerId && !this.isAdmin(role)) {
      throw new ForbiddenException('Only the podcast owner can change this podcast');
    }
  }

  private cleanTitle(value: string | undefined, label: string, max: number) {
    const trimmed = (value ?? '').trim();
    if (!trimmed) throw new BadRequestException(`Add a ${label}`);
    if (trimmed.length > max) throw new BadRequestException(`The ${label} is too long`);
    return trimmed;
  }

  private episodeView(episode: {
    id: string;
    title: string;
    description: string;
    kind: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: Date;
  }) {
    return {
      id: episode.id,
      title: episode.title,
      description: episode.description,
      kind: episode.kind,
      mimeType: episode.mimeType,
      sizeBytes: episode.sizeBytes,
      createdAt: episode.createdAt,
      streamUrl: `${(this.config?.get<string>('API_BASE_URL') || '').replace(/\/+$/, '')}/podcasts/episodes/${encodeURIComponent(episode.id)}/media`,
    };
  }

  async listPodcasts(viewerId: string) {
    const podcasts = await this.prisma.podcast.findMany({
      include: {
        owner: { select: ownerSelect },
        _count: { select: { episodes: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return podcasts.map((podcast) => ({
      id: podcast.id,
      title: podcast.title,
      description: podcast.description,
      ownerId: podcast.ownerId,
      ownerName: displayName(podcast.owner),
      mine: podcast.ownerId === viewerId,
      episodeCount: podcast._count.episodes,
      createdAt: podcast.createdAt,
      updatedAt: podcast.updatedAt,
    }));
  }

  async getPodcast(viewerId: string, id: string) {
    const podcast = await this.prisma.podcast.findUnique({
      where: { id },
      include: {
        owner: { select: ownerSelect },
        episodes: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!podcast) throw new NotFoundException('Podcast not found');
    return {
      id: podcast.id,
      title: podcast.title,
      description: podcast.description,
      ownerId: podcast.ownerId,
      ownerName: displayName(podcast.owner),
      mine: podcast.ownerId === viewerId,
      episodeCount: podcast.episodes.length,
      createdAt: podcast.createdAt,
      updatedAt: podcast.updatedAt,
      episodes: podcast.episodes.map((episode) => this.episodeView(episode)),
    };
  }

  async createPodcast(viewerId: string, dto: CreatePodcastDto) {
    const title = this.cleanTitle(dto.title, 'podcast title', 120);
    const description = (dto.description ?? '').trim();
    if (description.length > 2000) throw new BadRequestException('The description is too long');
    const podcast = await this.prisma.podcast.create({
      data: { ownerId: viewerId, title, description },
    });
    return this.getPodcast(viewerId, podcast.id);
  }

  async updatePodcast(viewerId: string, role: string, id: string, dto: UpdatePodcastDto) {
    const podcast = await this.prisma.podcast.findUnique({ where: { id } });
    if (!podcast) throw new NotFoundException('Podcast not found');
    this.assertOwner(viewerId, role, podcast.ownerId);
    const data: { title?: string; description?: string } = {};
    if (dto.title !== undefined) data.title = this.cleanTitle(dto.title, 'podcast title', 120);
    if (dto.description !== undefined) {
      const description = dto.description.trim();
      if (description.length > 2000) throw new BadRequestException('The description is too long');
      data.description = description;
    }
    await this.prisma.podcast.update({ where: { id }, data });
    return this.getPodcast(viewerId, id);
  }

  async deletePodcast(viewerId: string, role: string, id: string) {
    const podcast = await this.prisma.podcast.findUnique({
      where: { id },
      include: { episodes: { select: { storageKey: true } } },
    });
    if (!podcast) throw new NotFoundException('Podcast not found');
    this.assertOwner(viewerId, role, podcast.ownerId);
    await this.prisma.podcast.delete({ where: { id } });
    await Promise.all(
      podcast.episodes.map((episode) =>
        this.storage.remove(episode.storageKey).catch((error: unknown) =>
          this.logger.warn(`Could not remove podcast file ${episode.storageKey}: ${error instanceof Error ? error.message : 'unknown'}`),
        ),
      ),
    );
    return { success: true };
  }

  private detectMedia(file: Express.Multer.File) {
    if (file.size > MAX_EPISODE_BYTES || file.buffer.length > MAX_EPISODE_BYTES) {
      throw new BadRequestException('Episodes can be up to 25 MB');
    }
    const media = detectMediaType(file.mimetype, file.buffer);
    if (!media) {
      throw new BadRequestException('Upload a valid audio or video file (MP3, M4A, OGG, WAV, WebM, MP4 or MOV)');
    }
    return media;
  }

  async addEpisode(
    viewerId: string,
    role: string,
    podcastId: string,
    dto: UploadEpisodeDto,
    file?: Express.Multer.File,
  ) {
    const podcast = await this.prisma.podcast.findUnique({ where: { id: podcastId } });
    if (!podcast) throw new NotFoundException('Podcast not found');
    this.assertOwner(viewerId, role, podcast.ownerId);
    if (!file) throw new BadRequestException('Choose an audio or video file');
    const title = this.cleanTitle(dto.title, 'episode title', 160);
    const description = (dto.description ?? '').trim();
    if (description.length > 2000) throw new BadRequestException('The description is too long');
    const media = this.detectMedia(file);
    const storageKey = `podcasts/${podcastId}/${randomUUID()}.${media.ext}`;
    await this.storage.putFeedMedia(storageKey, file.buffer, media.mimeType);
    try {
      const episode = await this.prisma.podcastEpisode.create({
        data: {
          podcastId,
          title,
          description,
          kind: media.kind,
          storageKey,
          mimeType: media.mimeType,
          sizeBytes: file.buffer.length,
        },
      });
      await this.prisma.podcast.update({ where: { id: podcastId }, data: { updatedAt: new Date() } });
      return this.episodeView(episode);
    } catch (error) {
      await this.storage.remove(storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeEpisode(viewerId: string, role: string, podcastId: string, episodeId: string) {
    const episode = await this.prisma.podcastEpisode.findUnique({
      where: { id: episodeId },
      include: { podcast: { select: { id: true, ownerId: true } } },
    });
    if (!episode || episode.podcastId !== podcastId) throw new NotFoundException('Episode not found');
    this.assertOwner(viewerId, role, episode.podcast.ownerId);
    await this.prisma.podcastEpisode.delete({ where: { id: episode.id } });
    await this.storage.remove(episode.storageKey).catch((error: unknown) =>
      this.logger.warn(`Could not remove podcast file ${episode.storageKey}: ${error instanceof Error ? error.message : 'unknown'}`),
    );
    return { success: true };
  }

  async getEpisodeMedia(episodeId: string) {
    const episode = await this.prisma.podcastEpisode.findUnique({
      where: { id: episodeId },
      select: { storageKey: true, mimeType: true },
    });
    if (!episode) throw new NotFoundException('Episode not found');
    const buffer = await this.storage.readFeedMedia(episode.storageKey);
    return { buffer, mimeType: episode.mimeType };
  }
}

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { PodcastService } from './podcast.service';

const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);
const MP4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, ...Array(32).fill(0)]);
const WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, ...Array(32).fill(0)]);

function uploadFile(buffer: Buffer, mimetype: string, name = 'episode.bin'): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: name,
    encoding: '7bit',
    mimetype,
    size: buffer.length,
    buffer,
  } as Express.Multer.File;
}

describe('PodcastService', () => {
  const prisma = {
    podcast: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    podcastEpisode: {
      findUnique: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
  } as unknown as PrismaService;
  const storage = {
    putFeedMedia: jest.fn(),
    readFeedMedia: jest.fn(),
    remove: jest.fn(),
  } as unknown as BookStorageService;
  const config = {
    get: jest.fn((key: string) => (key === 'API_BASE_URL' ? 'https://api.readsphere.test/' : undefined)),
  } as unknown as ConfigService;
  const service = new PodcastService(prisma, storage, config);

  beforeEach(() => {
    jest.clearAllMocks();
    (storage.remove as jest.Mock).mockResolvedValue(undefined);
  });

  it('rejects updates from a reader who does not own the podcast', async () => {
    (prisma.podcast.findUnique as jest.Mock).mockResolvedValue({ id: 'podcast-1', ownerId: 'owner-1' });

    await expect(service.updatePodcast('other-user', 'CUSTOMER', 'podcast-1', { title: 'New' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.podcast.update).not.toHaveBeenCalled();
  });

  it('lets an admin delete a podcast', async () => {
    (prisma.podcast.findUnique as jest.Mock).mockResolvedValue({
      id: 'podcast-1',
      ownerId: 'owner-1',
      episodes: [{ storageKey: 'podcasts/podcast-1/one.mp3' }],
    });
    (prisma.podcast.delete as jest.Mock).mockResolvedValue({});

    await expect(service.deletePodcast('admin-1', 'ADMIN', 'podcast-1')).resolves.toEqual({ success: true });
    expect(prisma.podcast.delete).toHaveBeenCalledWith({ where: { id: 'podcast-1' } });
    expect(storage.remove).toHaveBeenCalledWith('podcasts/podcast-1/one.mp3');
  });

  it('rejects podcast titles that are only spaces', async () => {
    await expect(service.createPodcast('user-1', { title: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.podcast.create).not.toHaveBeenCalled();
  });

  it('stores an MP3 episode as AUDIO and returns a stream URL', async () => {
    (prisma.podcast.findUnique as jest.Mock).mockResolvedValue({ id: 'podcast-1', ownerId: 'user-1' });
    (prisma.podcastEpisode.create as jest.Mock).mockImplementation(({ data }) => ({
      id: 'episode-1',
      ...data,
      createdAt: new Date('2026-12-29T00:00:00Z'),
    }));
    (prisma.podcast.update as jest.Mock).mockResolvedValue({});

    const result = await service.addEpisode('user-1', 'CUSTOMER', 'podcast-1', { title: 'Episode one' }, uploadFile(MP3, 'audio/mpeg'));

    expect(result.kind).toBe('AUDIO');
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.streamUrl).toBe('https://api.readsphere.test/podcasts/episodes/episode-1/media');
    const key = (storage.putFeedMedia as jest.Mock).mock.calls[0][0] as string;
    expect(key).toMatch(/^podcasts\/podcast-1\/[0-9a-f-]+\.mp3$/);
  });

  it('stores an MP4 video as VIDEO', async () => {
    (prisma.podcast.findUnique as jest.Mock).mockResolvedValue({ id: 'podcast-1', ownerId: 'user-1' });
    (prisma.podcastEpisode.create as jest.Mock).mockImplementation(({ data }) => ({
      id: 'episode-2',
      ...data,
      createdAt: new Date('2026-12-29T00:00:00Z'),
    }));
    (prisma.podcast.update as jest.Mock).mockResolvedValue({});

    const result = await service.addEpisode('user-1', 'CUSTOMER', 'podcast-1', { title: 'Video one' }, uploadFile(MP4, 'video/mp4', 'clip.mp4'));

    expect(result.kind).toBe('VIDEO');
    expect((storage.putFeedMedia as jest.Mock).mock.calls[0][0]).toMatch(/\.mp4$/);
  });

  it('accepts WebM media', async () => {
    (prisma.podcast.findUnique as jest.Mock).mockResolvedValue({ id: 'podcast-1', ownerId: 'user-1' });
    (prisma.podcastEpisode.create as jest.Mock).mockImplementation(({ data }) => ({
      id: 'episode-3',
      ...data,
      createdAt: new Date(),
    }));
    (prisma.podcast.update as jest.Mock).mockResolvedValue({});

    const result = await service.addEpisode('user-1', 'CUSTOMER', 'podcast-1', { title: 'Screen clip' }, uploadFile(WEBM, 'video/webm'));

    expect(result.kind).toBe('VIDEO');
    expect(result.mimeType).toBe('video/webm');
  });

  it('rejects a fake media type and bad file signature', async () => {
    (prisma.podcast.findUnique as jest.Mock).mockResolvedValue({ id: 'podcast-1', ownerId: 'user-1' });

    await expect(service.addEpisode('user-1', 'CUSTOMER', 'podcast-1', { title: 'Bad' }, uploadFile(Buffer.from('not audio data at all'), 'audio/mpeg')))
      .rejects.toBeInstanceOf(BadRequestException);
    await expect(service.addEpisode('user-1', 'CUSTOMER', 'podcast-1', { title: 'Bad' }, uploadFile(MP3, 'image/png')))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(storage.putFeedMedia).not.toHaveBeenCalled();
  });

  it('rejects episodes larger than 25 MB', async () => {
    (prisma.podcast.findUnique as jest.Mock).mockResolvedValue({ id: 'podcast-1', ownerId: 'user-1' });
    const big = Buffer.concat([MP3, Buffer.alloc(25 * 1024 * 1024)]);

    await expect(service.addEpisode('user-1', 'CUSTOMER', 'podcast-1', { title: 'Big' }, uploadFile(big, 'audio/mpeg')))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects episode deletes from another reader', async () => {
    (prisma.podcastEpisode.findUnique as jest.Mock).mockResolvedValue({
      id: 'episode-1',
      podcastId: 'podcast-1',
      storageKey: 'podcasts/podcast-1/a.mp3',
      podcast: { id: 'podcast-1', ownerId: 'owner-1' },
    });

    await expect(service.removeEpisode('other-user', 'CUSTOMER', 'podcast-1', 'episode-1'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.podcastEpisode.delete).not.toHaveBeenCalled();
  });

  it('returns stored episode bytes and type', async () => {
    (prisma.podcastEpisode.findUnique as jest.Mock)
      .mockResolvedValueOnce({ storageKey: 'podcasts/podcast-1/a.mp3', mimeType: 'audio/mpeg' })
      .mockResolvedValueOnce(null);
    (storage.readFeedMedia as jest.Mock).mockResolvedValue(MP3);

    await expect(service.getEpisodeMedia('episode-1')).resolves.toEqual({ buffer: MP3, mimeType: 'audio/mpeg' });
    await expect(service.getEpisodeMedia('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});

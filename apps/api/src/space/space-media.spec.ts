import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { SpaceService } from './space.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(20)]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(8)]);

function uploadFile(buffer: Buffer, overrides: Partial<Express.Multer.File> = {}): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'photo.png',
    encoding: '7bit',
    mimetype: 'image/png',
    size: buffer.length,
    buffer,
    ...overrides,
  } as Express.Multer.File;
}

describe('Space media uploads', () => {
  const prisma = {
    articleMedia: {
      create: jest.fn(),
      findUnique: jest.fn(),
    },
  } as unknown as PrismaService;
  const storage = {
    putMedia: jest.fn(),
    readMedia: jest.fn(),
  } as unknown as BookStorageService;
  const config = {
    get: jest.fn((key: string) => (key === 'API_BASE_URL' ? 'https://api.readsphere.test/' : undefined)),
  } as unknown as ConfigService;
  const service = new SpaceService(prisma, storage, config);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores a PNG image and returns an absolute URL', async () => {
    (prisma.articleMedia.create as jest.Mock).mockResolvedValue({
      id: 'media-1',
      mimeType: 'image/png',
      size: PNG.length,
      createdAt: new Date('2026-12-26T00:00:00Z'),
    });

    const result = await service.uploadMedia('user-1', uploadFile(PNG));

    expect(result.url).toBe('https://api.readsphere.test/space/media/media-1');
    expect(result.mimeType).toBe('image/png');
    const key = (storage.putMedia as jest.Mock).mock.calls[0][0] as string;
    expect(key).toMatch(/^space\/[0-9a-f-]+\.png$/);
    expect((storage.putMedia as jest.Mock).mock.calls[0][2]).toBe('image/png');
    expect((prisma.articleMedia.create as jest.Mock).mock.calls[0][0].data).toMatchObject({
      ownerId: 'user-1',
      storageKey: key,
      mimeType: 'image/png',
      size: PNG.length,
    });
  });

  it('rejects non-image content even when the client sends an image type', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    await expect(service.uploadMedia('user-1', uploadFile(svg, { mimetype: 'image/png' })))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(storage.putMedia).not.toHaveBeenCalled();
    expect(prisma.articleMedia.create).not.toHaveBeenCalled();
  });

  it('rejects images larger than 5 MB', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);

    await expect(service.uploadMedia('user-1', uploadFile(big))).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.putMedia).not.toHaveBeenCalled();
  });

  it('stores an MP3 audio file in object storage', async () => {
    (prisma.articleMedia.create as jest.Mock).mockResolvedValue({
      id: 'media-2',
      mimeType: 'audio/mpeg',
      size: MP3.length,
      createdAt: new Date('2026-12-26T00:00:00Z'),
    });

    const result = await service.uploadMedia('user-1', uploadFile(MP3, { originalname: 'voice.mp3', mimetype: 'audio/mpeg' }));

    expect(result).toMatchObject({ id: 'media-2', url: 'https://api.readsphere.test/space/media/media-2', mimeType: 'audio/mpeg' });
    const key = (storage.putMedia as jest.Mock).mock.calls[0][0] as string;
    expect(key).toMatch(/^space\/[0-9a-f-]+\.mp3$/);
    expect((storage.putMedia as jest.Mock).mock.calls[0][2]).toBe('audio/mpeg');
  });

  it('stores an MP4 video file in object storage', async () => {
    (prisma.articleMedia.create as jest.Mock).mockResolvedValue({
      id: 'media-3',
      mimeType: 'video/mp4',
      size: MP4.length,
      createdAt: new Date('2026-12-26T00:00:00Z'),
    });

    const result = await service.uploadMedia('user-1', uploadFile(MP4, { originalname: 'clip.mp4', mimetype: 'video/mp4' }));

    expect(result.mimeType).toBe('video/mp4');
    const key = (storage.putMedia as jest.Mock).mock.calls[0][0] as string;
    expect(key).toMatch(/^space\/[0-9a-f-]+\.mp4$/);
  });

  it('rejects audio that does not match its type and files over 25 MB', async () => {
    await expect(service.uploadMedia('user-1', uploadFile(Buffer.from('not audio data at all'), { mimetype: 'audio/mpeg' })))
      .rejects.toBeInstanceOf(BadRequestException);
    const big = Buffer.concat([MP3, Buffer.alloc(25 * 1024 * 1024)]);
    await expect(service.uploadMedia('user-1', uploadFile(big, { mimetype: 'audio/mpeg' })))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(storage.putMedia).not.toHaveBeenCalled();
  });

  it('returns stored image bytes and type', async () => {
    (prisma.articleMedia.findUnique as jest.Mock)
      .mockResolvedValueOnce({ storageKey: 'space/one.png', mimeType: 'image/png' })
      .mockResolvedValueOnce(null);
    (storage.readMedia as jest.Mock).mockResolvedValue(PNG);

    await expect(service.getMedia('media-1')).resolves.toEqual({ mimeType: 'image/png', buffer: PNG });
    await expect(service.getMedia('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});

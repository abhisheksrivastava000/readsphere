import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { SpaceService } from './space.service';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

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

  it('returns stored image bytes and type', async () => {
    (prisma.articleMedia.findUnique as jest.Mock)
      .mockResolvedValueOnce({ storageKey: 'space/one.png', mimeType: 'image/png' })
      .mockResolvedValueOnce(null);
    (storage.readMedia as jest.Mock).mockResolvedValue(PNG);

    await expect(service.getMedia('media-1')).resolves.toEqual({ mimeType: 'image/png', buffer: PNG });
    await expect(service.getMedia('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});

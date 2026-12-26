import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { StudioService } from './studio.service';

const existingProject = {
  id: 'project-1',
  userId: 'user-1',
  title: 'Old title',
  subtitle: '',
  body: 'Old body',
  authors: ['Alice'],
  genre: 'Fiction',
  description: 'A story',
  tagline: '',
  isbn: '',
  publishedAt: null,
  priceCents: 999,
  priceInrCents: 82900,
  audiobookPriceCents: null,
  audiobookPriceInrCents: null,
  currency: 'USD',
  status: 'DRAFT',
  bookId: null,
  createdAt: new Date('2026-12-20T00:00:00Z'),
  updatedAt: new Date('2026-12-20T00:00:00Z'),
};

const versionRow = {
  id: 'version-1',
  projectId: 'project-1',
  userId: 'user-1',
  title: 'Earlier title',
  subtitle: 'Old subtitle',
  body: 'Earlier body',
  authors: ['Alice'],
  genre: 'Fiction',
  description: 'Earlier description',
  tagline: '',
  isbn: '',
  publishedAt: null,
  priceCents: 500,
  priceInrCents: 41500,
  audiobookPriceCents: null,
  audiobookPriceInrCents: null,
  currency: 'USD',
  reason: 'MANUAL',
  wordCount: 2,
  createdAt: new Date('2026-12-21T00:00:00Z'),
};

describe('Studio version history', () => {
  const prisma = {
    studioProject: {
      findFirst: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
    studioProjectVersion: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
  } as unknown as PrismaService;
  const storage = {} as BookStorageService;
  const service = new StudioService(prisma, storage);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('saves an autosave version when a project changes', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue(existingProject);
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({ ...existingProject, title: 'New title', body: 'New body text' });
    (prisma.studioProjectVersion.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.studioProjectVersion.findMany as jest.Mock).mockResolvedValue([]);

    await service.saveProject('user-1', { id: 'project-1', title: 'New title', body: 'New body text' });

    expect(prisma.studioProjectVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        projectId: 'project-1',
        userId: 'user-1',
        reason: 'AUTOSAVE',
        title: 'New title',
        body: 'New body text',
        wordCount: 3,
      }),
    });
  });

  it('updates the latest autosave within 10 minutes instead of adding a new row', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue(existingProject);
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({ ...existingProject, body: 'Changed body' });
    (prisma.studioProjectVersion.findFirst as jest.Mock).mockResolvedValue({
      ...versionRow,
      reason: 'AUTOSAVE',
      createdAt: new Date(Date.now() - 60 * 1000),
    });
    (prisma.studioProjectVersion.update as jest.Mock).mockResolvedValue({});

    await service.saveProject('user-1', { id: 'project-1', body: 'Changed body' });

    expect(prisma.studioProjectVersion.update).toHaveBeenCalledWith({
      where: { id: 'version-1' },
      data: expect.objectContaining({ body: 'Changed body', wordCount: 2 }),
    });
    expect(prisma.studioProjectVersion.create).not.toHaveBeenCalled();
  });

  it('rejects a version that belongs to another project', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue(existingProject);
    (prisma.studioProjectVersion.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(service.restoreVersion('user-1', 'project-1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.studioProject.update).not.toHaveBeenCalled();
  });

  it('restores an earlier version and records the restored draft', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue(existingProject);
    (prisma.studioProjectVersion.findFirst as jest.Mock)
      .mockResolvedValueOnce(versionRow)
      .mockResolvedValue(null);
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({ ...existingProject, ...versionRow, id: 'project-1' });
    (prisma.studioProjectVersion.findMany as jest.Mock).mockResolvedValue([]);

    const restored = await service.restoreVersion('user-1', 'project-1', 'version-1');

    expect(prisma.studioProject.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: expect.objectContaining({ title: 'Earlier title', body: 'Earlier body', priceCents: 500 }),
    });
    expect(prisma.studioProjectVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ reason: 'RESTORE', title: 'Earlier title', body: 'Earlier body' }),
    });
    expect(restored.title).toBe('Earlier title');
  });
});

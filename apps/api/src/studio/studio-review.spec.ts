import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { StudioService } from './studio.service';

const readyProject = {
  id: 'project-1',
  userId: 'user-1',
  title: 'A Story',
  subtitle: 'A short read',
  body: 'Chapter one text.',
  authors: ['Alice'],
  genre: 'Fiction',
  description: 'A story about a reader.',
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
  unpublishedAt: null,
  reviewNote: '',
  submittedAt: null,
  reviewedAt: null,
  createdAt: new Date('2026-12-20T00:00:00Z'),
  updatedAt: new Date('2026-12-20T00:00:00Z'),
};

describe('Studio review and pricing', () => {
  const prisma = {
    studioProject: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    studioProjectVersion: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    book: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  } as unknown as PrismaService;
  const storage = {
    store: jest.fn(),
    remove: jest.fn(),
  };
  const service = new StudioService(prisma, storage as unknown as BookStorageService);

  beforeEach(() => {
    jest.clearAllMocks();
    storage.store.mockResolvedValue({
      storageKey: 'books/story.epub',
      format: 'EPUB',
      checksum: 'checksum',
    });
    storage.remove.mockResolvedValue(undefined);
    (prisma.studioProjectVersion.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.studioProjectVersion.findMany as jest.Mock).mockResolvedValue([]);
  });

  it('sends a ready draft to review without building the EPUB', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue(readyProject);
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({ ...readyProject, status: 'IN_REVIEW' });

    const result = await service.submitProject('user-1', 'project-1');

    expect(prisma.studioProject.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: expect.objectContaining({ status: 'IN_REVIEW', reviewNote: '' }),
    });
    expect(storage.store).not.toHaveBeenCalled();
    expect(result.status).toBe('IN_REVIEW');
  });

  it('sends a published book through review again', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'PUBLISHED',
      bookId: 'book-1',
    });
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'IN_REVIEW',
      bookId: 'book-1',
    });

    const result = await service.submitProject('user-1', 'project-1');

    expect(prisma.studioProject.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: expect.objectContaining({ status: 'IN_REVIEW', reviewNote: '' }),
    });
    expect(result.status).toBe('IN_REVIEW');
  });

  it('blocks a submit when the description is missing', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({ ...readyProject, description: '' });

    await expect(service.submitProject('user-1', 'project-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.studioProject.update).not.toHaveBeenCalled();
  });

  it('approves a submitted book with admin prices and publishes the EPUB', async () => {
    (prisma.studioProject.findUnique as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'IN_REVIEW',
      submittedAt: new Date('2026-12-27T00:00:00Z'),
    });
    (prisma.book.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.book.create as jest.Mock).mockResolvedValue({ id: 'book-1' });
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'PUBLISHED',
      bookId: 'book-1',
      priceCents: 1299,
      priceInrCents: 107900,
    });

    const result = await service.approveProject('project-1', { priceCents: 1299, priceInrCents: 107900 });

    expect(storage.store).toHaveBeenCalled();
    expect(prisma.book.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: 'A Story',
        author: 'Alice',
        priceCents: 1299,
        priceInrCents: 107900,
        isPublished: true,
        files: { create: expect.objectContaining({ format: 'EPUB' }) },
      }),
    });
    expect(prisma.studioProject.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: expect.objectContaining({
        status: 'PUBLISHED',
        bookId: 'book-1',
        priceCents: 1299,
        priceInrCents: 107900,
        reviewNote: '',
        unpublishedAt: null,
      }),
    });
    expect(result.status).toBe('PUBLISHED');
  });

  it('requires both USD and INR admin prices', async () => {
    (prisma.studioProject.findUnique as jest.Mock).mockResolvedValue({ ...readyProject, status: 'IN_REVIEW' });

    await expect(service.approveProject('project-1', { priceCents: 1299 })).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.store).not.toHaveBeenCalled();
  });

  it('unpublishes a published book and keeps its book row and files', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'PUBLISHED',
      bookId: 'book-1',
    });
    (prisma.book.update as jest.Mock).mockResolvedValue({ id: 'book-1', isPublished: false });
    const unpublishedAt = new Date('2026-12-29T00:00:00Z');
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'PUBLISHED',
      bookId: 'book-1',
      unpublishedAt,
    });

    const result = await service.unpublishProject('user-1', 'project-1');

    expect(prisma.book.update).toHaveBeenCalledWith({
      where: { id: 'book-1' },
      data: { isPublished: false },
    });
    expect(prisma.studioProject.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: { unpublishedAt: expect.any(Date) },
    });
    expect(result.unpublishedAt).toEqual(unpublishedAt);
    expect(result.bookId).toBe('book-1');
  });

  it('does not unpublish a draft without a book', async () => {
    (prisma.studioProject.findFirst as jest.Mock).mockResolvedValue(readyProject);

    await expect(service.unpublishProject('user-1', 'project-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.book.update).not.toHaveBeenCalled();
  });

  it('rejects a submitted book and returns it to draft with a note', async () => {
    (prisma.studioProject.findUnique as jest.Mock).mockResolvedValue({ ...readyProject, status: 'IN_REVIEW' });
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'DRAFT',
      reviewNote: 'Tighten chapter two.',
    });

    const result = await service.rejectProject('project-1', '  Tighten chapter two. ');

    expect(prisma.studioProject.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: expect.objectContaining({ status: 'DRAFT', reviewNote: 'Tighten chapter two.' }),
    });
    expect(result.reviewNote).toBe('Tighten chapter two.');
  });

  it('keeps a published book live when a change request is rejected', async () => {
    (prisma.studioProject.findUnique as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'IN_REVIEW',
      bookId: 'book-1',
    });
    (prisma.studioProject.update as jest.Mock).mockResolvedValue({
      ...readyProject,
      status: 'PUBLISHED',
      bookId: 'book-1',
      reviewNote: 'Fix the last page.',
    });

    await service.rejectProject('project-1', 'Fix the last page.');

    expect(prisma.studioProject.update).toHaveBeenCalledWith({
      where: { id: 'project-1' },
      data: expect.objectContaining({ status: 'PUBLISHED', reviewNote: 'Fix the last page.' }),
    });
  });
});

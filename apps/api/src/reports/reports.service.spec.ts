import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';
import type { CreateContentReportDto } from './dto/create-content-report.dto';

describe('ReportsService', () => {
  const prisma = {
    article: { findUnique: jest.fn() },
    articleComment: { findUnique: jest.fn() },
    bookComment: { findUnique: jest.fn() },
    book: { findUnique: jest.fn() },
    whiteboard: { findUnique: jest.fn() },
    userReport: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
  };
  const service = new ReportsService(prisma as unknown as PrismaService);
  const baseDto: CreateContentReportDto = {
    targetType: 'ARTICLE',
    targetId: 'article-1',
    reason: 'spam',
    detail: '  Looks like an ad  ',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.userReport.findFirst.mockResolvedValue(null);
    prisma.userReport.create.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
      id: 'report-1',
      status: 'OPEN',
      targetType: data.targetType,
      targetId: data.targetId,
      targetTitle: data.targetTitle,
      reason: data.reason,
      createdAt: new Date('2026-12-30T00:00:00Z'),
    }));
  });

  it('reports a published post and records its author and title', async () => {
    prisma.article.findUnique.mockResolvedValue({ authorId: 'writer-1', title: 'My post', status: 'PUBLISHED' });

    const result = await service.createReport('reader-1', baseDto);

    expect(prisma.userReport.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reporterId: 'reader-1',
          reportedUserId: 'writer-1',
          targetType: 'ARTICLE',
          targetId: 'article-1',
          targetTitle: 'My post',
          reason: 'spam',
          detail: 'Looks like an ad',
        }),
      }),
    );
    expect(result).toMatchObject({ id: 'report-1', targetType: 'ARTICLE', message: 'Report sent to the moderators.' });
  });

  it('does not let a writer report their own post', async () => {
    prisma.article.findUnique.mockResolvedValue({ authorId: 'writer-1', title: 'My post', status: 'PUBLISHED' });
    await expect(service.createReport('writer-1', baseDto)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.userReport.create).not.toHaveBeenCalled();
  });

  it('reports a comment on a published post', async () => {
    prisma.articleComment.findUnique.mockResolvedValue({
      userId: 'reader-2',
      body: 'A rude   comment',
      article: { status: 'PUBLISHED' },
    });
    const result = await service.createReport('reader-1', {
      targetType: 'COMMENT',
      targetId: 'comment-1',
      reason: 'harassment',
    });
    expect(result).toMatchObject({ targetType: 'COMMENT', targetTitle: 'Comment: A rude comment' });
    expect(prisma.userReport.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reportedUserId: 'reader-2', targetId: 'comment-1' }) }),
    );
  });

  it('rejects a report for a missing or unpublished comment', async () => {
    prisma.articleComment.findUnique.mockResolvedValue({ userId: 'reader-2', body: 'Hidden', article: { status: 'DRAFT' } });
    prisma.bookComment.findUnique.mockResolvedValue(null);
    await expect(service.createReport('reader-1', {
      targetType: 'COMMENT',
      targetId: 'comment-1',
      reason: 'spam',
    })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('reports a comment on a book', async () => {
    prisma.articleComment.findUnique.mockResolvedValue(null);
    prisma.bookComment.findUnique.mockResolvedValue({ userId: 'reader-3', body: 'Spoilers in a book comment' });
    const result = await service.createReport('reader-1', {
      targetType: 'COMMENT',
      targetId: 'book-comment-1',
      reason: 'other',
    });
    expect(result).toMatchObject({ targetType: 'COMMENT', targetTitle: 'Comment: Spoilers in a book comment' });
    expect(prisma.userReport.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reportedUserId: 'reader-3', targetId: 'book-comment-1' }) }),
    );
  });

  it('reports a book without an owner user', async () => {
    prisma.book.findUnique.mockResolvedValue({ title: 'Bad Book' });
    const result = await service.createReport('reader-1', {
      targetType: 'BOOK',
      targetId: 'book-1',
      reason: 'other',
      detail: 'Wrong content',
    });
    expect(result).toMatchObject({ targetType: 'BOOK', targetTitle: 'Bad Book' });
    expect(prisma.userReport.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reportedUserId: null, targetTitle: 'Bad Book' }) }),
    );
  });

  it('reports a shared whiteboard and rejects a private one', async () => {
    prisma.whiteboard.findUnique.mockResolvedValueOnce({ userId: 'owner-1', title: 'Shared board', shareToken: 'token-1' });
    const result = await service.createReport('reader-1', {
      targetType: 'WHITEBOARD',
      targetId: 'board-1',
      reason: 'abuse',
    });
    expect(result).toMatchObject({ targetType: 'WHITEBOARD', targetTitle: 'Shared board' });
    expect(prisma.userReport.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reportedUserId: 'owner-1' }) }),
    );

    prisma.whiteboard.findUnique.mockResolvedValueOnce({ userId: 'owner-1', title: 'Private board', shareToken: null });
    await expect(service.createReport('reader-1', {
      targetType: 'WHITEBOARD',
      targetId: 'board-2',
      reason: 'abuse',
    })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('blocks a duplicate open report for the same content', async () => {
    prisma.article.findUnique.mockResolvedValue({ authorId: 'writer-1', title: 'My post', status: 'PUBLISHED' });
    prisma.userReport.findFirst.mockResolvedValue({ id: 'existing-report' });
    await expect(service.createReport('reader-1', baseDto)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.userReport.create).not.toHaveBeenCalled();
  });
});

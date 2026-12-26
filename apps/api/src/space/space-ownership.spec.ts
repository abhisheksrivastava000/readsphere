import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { BookStorageService } from '../storage/book-storage.service';
import { SpaceService } from './space.service';

describe('Space ownership rules', () => {
  const prisma = {
    article: {
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    articleComment: {
      findUnique: jest.fn(),
      delete: jest.fn(),
    },
  } as unknown as PrismaService;
  const storage = {} as BookStorageService;
  const config = { get: jest.fn() } as unknown as ConfigService;
  const service = new SpaceService(prisma, storage, config);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects edits from a user who does not own the article', async () => {
    (prisma.article.findUnique as jest.Mock).mockResolvedValue({
      id: 'article-1',
      authorId: 'owner-1',
      status: 'PUBLISHED',
      body: 'Body',
      visibility: 'everyone',
      commentPermission: 'everyone',
      commentOrder: 'newest',
      tags: [],
      priceCents: 0,
      priceInrCents: 0,
      currency: 'USD',
    });

    await expect(service.updateArticle('other-user', 'article-1', { title: 'Changed' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.article.update).not.toHaveBeenCalled();
  });

  it('rejects deletes from another reader but lets an admin delete', async () => {
    (prisma.article.findUnique as jest.Mock).mockResolvedValue({ id: 'article-1', authorId: 'owner-1' });
    (prisma.article.delete as jest.Mock).mockResolvedValue({});

    await expect(service.deleteArticle('other-user', 'CUSTOMER', 'article-1'))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.deleteArticle('admin-1', 'ADMIN', 'article-1'))
      .resolves.toEqual({ success: true });
  });

  it('rejects comment deletes from other users', async () => {
    (prisma.articleComment.findUnique as jest.Mock).mockResolvedValue({
      id: 'comment-1',
      articleId: 'article-1',
      userId: 'comment-owner',
    });

    await expect(service.deleteComment('other-user', 'CUSTOMER', 'article-1', 'comment-1'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.articleComment.delete).not.toHaveBeenCalled();
  });
});

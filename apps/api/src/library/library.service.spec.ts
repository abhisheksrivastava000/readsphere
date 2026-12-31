import { PrismaService } from '../prisma/prisma.service';
import { LibraryService } from './library.service';

describe('LibraryService account export', () => {
  const list = () => ({
    findMany: jest.fn().mockResolvedValue([]),
    findUnique: jest.fn().mockResolvedValue(null),
  });
  const prisma = {
    user: { findUnique: jest.fn() },
    libraryItem: list(),
    rental: list(),
    subscription: list(),
    readingProgress: list(),
    passage: list(),
    bookListEntry: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    note: list(),
    readingGoal: list(),
    readingSession: list(),
    bookRequest: list(),
    bookRating: list(),
    bookComment: list(),
    article: list(),
    articleLike: list(),
    articleComment: list(),
    authorFollow: list(),
    articlePurchase: list(),
    paymentOrder: list(),
    directMessage: list(),
    userBlock: list(),
    userReport: list(),
    whiteboard: list(),
    podcast: list(),
    story: list(),
    studioProject: list(),
    bookChatMessage: list(),
    pushDevice: list(),
  };
  const service = new LibraryService(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('searches library books, highlights, quotes and notes for the signed-in user', async () => {
    prisma.libraryItem.findMany.mockResolvedValueOnce([
      { bookId: 'book-1', book: { id: 'book-1', title: 'Small Hours', author: 'Mira Sen', genre: 'Fiction' } },
      { bookId: 'book-2', book: { id: 'book-2', title: 'Deep Work', author: 'Cal Newport', genre: 'Business' } },
    ]);
    prisma.rental.findMany.mockResolvedValueOnce([
      { book: { id: 'book-3', title: 'Small Talks', author: 'Ravi Rao', genre: 'Essays' } },
    ]);
    prisma.passage.findMany.mockResolvedValueOnce([
      { id: 'p-1', kind: 'HIGHLIGHT', bookId: 'book-1', bookTitle: 'Small Hours', chapter: 'One', text: 'Small hours are quiet hours.' },
    ]);
    prisma.note.findMany.mockResolvedValueOnce([
      { id: 'n-1', title: 'Small notes', subtitle: '', body: 'A small idea', bookTitle: null, bookId: null },
    ]);

    const result = await service.searchAccount('user-1', '  small ');

    expect(result.query).toBe('small');
    expect(result.books.map((book) => `${book.id}:${book.access}`)).toEqual(['book-1:owned', 'book-3:rental']);
    expect(result.passages).toHaveLength(1);
    expect(result.notes).toHaveLength(1);
    expect(prisma.passage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1', OR: expect.any(Array) },
    }));
  });

  it('returns empty search results for a blank query', async () => {
    jest.clearAllMocks();
    const result = await service.searchAccount('user-1', '   ');
    expect(result).toEqual({ query: '', books: [], passages: [], notes: [] });
    expect(prisma.passage.findMany).not.toHaveBeenCalled();
  });

  it('exports personal content without passwords, two-factor secrets or payout keys', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'reader@example.com',
      role: 'CUSTOMER',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      emailVerifiedAt: new Date('2026-01-02T00:00:00Z'),
      totpEnabledAt: null,
      profile: {
        name: 'Reader',
        bio: 'Hello',
        avatarUrl: null,
        reminderEnabled: true,
        reminderHour: 8,
        reminderUtcOffset: 0,
        razorpayAccountId: null,
        stripeAccountId: null,
        stripeOnboardingComplete: null,
        razorpayKeyId: null,
        stripePublishableKey: null,
      },
    });
    prisma.note.findMany.mockResolvedValue([{ id: 'note-1', userId: 'user-1', title: 'Note', body: 'Text' }]);
    prisma.article.findMany.mockResolvedValue([{ id: 'article-1', authorId: 'user-1', title: 'Post', body: 'Body' }]);

    const result = await service.exportAccount('user-1');

    expect(result.account).toMatchObject({
      email: 'reader@example.com',
      emailVerified: true,
      twoFactorEnabled: false,
    });
    expect(result.profile).toMatchObject({ name: 'Reader', reminderEnabled: true });
    expect(result.writing.articles).toHaveLength(1);
    expect(result.reading.passages).toEqual([]);
    expect(result.reading.bookLists).toEqual([]);
    const text = JSON.stringify(result);
    expect(text).not.toContain('passwordHash');
    expect(text).not.toContain('totpSecretEnc');
    expect(text).not.toContain('stripeRestrictedKeyEnc');
    expect(text).not.toContain('razorpayKeySecretEnc');
  });

  it('lists saved books by kind and adds or removes entries', async () => {
    prisma.bookListEntry.findMany.mockResolvedValue([
      { kind: 'SHELF', bookId: 'sample-1' },
      { kind: 'WISHLIST', bookId: 'book-1' },
      { kind: 'BOOKMARK', bookId: 'book-1' },
    ]);

    expect(await service.getBookLists('user-1')).toEqual({
      shelf: ['sample-1'],
      wishlist: ['book-1'],
      bookmark: ['book-1'],
    });

    expect(await service.addBookListEntry('user-1', 'WISHLIST', 'book-2')).toEqual({
      kind: 'WISHLIST',
      bookId: 'book-2',
      saved: true,
    });
    expect(prisma.bookListEntry.upsert).toHaveBeenCalledWith({
      where: { userId_kind_bookId: { userId: 'user-1', kind: 'WISHLIST', bookId: 'book-2' } },
      create: { userId: 'user-1', kind: 'WISHLIST', bookId: 'book-2' },
      update: {},
    });

    expect(await service.removeBookListEntry('user-1', 'WISHLIST', 'book-2')).toEqual({
      kind: 'WISHLIST',
      bookId: 'book-2',
      saved: false,
    });
    expect(prisma.bookListEntry.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', kind: 'WISHLIST', bookId: 'book-2' },
    });

    await expect(service.addBookListEntry('user-1', 'NOPE', 'book-3')).rejects.toThrow('Unknown book list');
  });

  it('throws when the user is missing', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.exportAccount('missing')).rejects.toThrow('User not found');
  });
});

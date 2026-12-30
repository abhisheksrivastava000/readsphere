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
    const text = JSON.stringify(result);
    expect(text).not.toContain('passwordHash');
    expect(text).not.toContain('totpSecretEnc');
    expect(text).not.toContain('stripeRestrictedKeyEnc');
    expect(text).not.toContain('razorpayKeySecretEnc');
  });

  it('throws when the user is missing', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.exportAccount('missing')).rejects.toThrow('User not found');
  });
});

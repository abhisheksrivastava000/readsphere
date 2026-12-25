import { ConfigService } from '@nestjs/config';
import { AiService } from './ai.service';
import { BooksService } from '../books/books.service';
import { PrismaService } from '../prisma/prisma.service';
import { BookChatService } from './book-chat.service';
import { BookTextService } from './book-text.service';

describe('BookChatService', () => {
  const book = {
    id: 'book-1',
    title: 'The Quiet Island',
    author: 'Mara Vale',
    genre: 'Literary',
    description: 'A homecoming story.',
    tagline: 'The island remembers.',
  };
  let prisma: {
    book: { findUnique: jest.Mock };
    readingProgress: { findUnique: jest.Mock };
    passage: { findMany: jest.Mock };
    bookChatMessage: { findMany: jest.Mock; create: jest.Mock; deleteMany: jest.Mock };
    $transaction: jest.Mock;
  };
  let books: { getPurchasedFile: jest.Mock };
  let bookText: { extract: jest.Mock };
  let ai: { complete: jest.Mock };
  let config: ConfigService;
  let service: BookChatService;

  beforeEach(() => {
    const tx = {
      bookChatMessage: {
        create: jest.fn()
          .mockResolvedValueOnce({ id: 'u1', role: 'USER', body: 'Who is Inez?', createdAt: new Date('2026-12-25T10:00:00Z') })
          .mockResolvedValueOnce({ id: 'a1', role: 'ASSISTANT', body: 'Inez is the mapmaker [1].', citations: [{ label: 'Page 1', excerpt: 'Inez came back to the island.' }], createdAt: new Date('2026-12-25T10:00:01Z') }),
      },
    };
    prisma = {
      book: { findUnique: jest.fn().mockResolvedValue(book) },
      readingProgress: { findUnique: jest.fn().mockResolvedValue(null) },
      passage: { findMany: jest.fn().mockResolvedValue([]) },
      bookChatMessage: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    books = { getPurchasedFile: jest.fn().mockResolvedValue({ format: 'PDF', content: Buffer.from('%PDF-') }) };
    bookText = {
      extract: jest.fn().mockResolvedValue([
        { label: 'Page 1', text: 'Inez came back to the island on a quiet morning.' },
        { label: 'Page 2', text: 'She found the lighthouse dark and the map unfinished.' },
        { label: 'Page 3', text: 'The hidden letter revealed the ending.' },
      ]),
    };
    ai = { complete: jest.fn().mockResolvedValue('Inez is the mapmaker [1].') };
    config = { get: jest.fn() } as unknown as ConfigService;
    service = new BookChatService(
      prisma as unknown as PrismaService,
      config,
      books as unknown as BooksService,
      bookText as unknown as BookTextService,
      ai as unknown as AiService,
    );
  });

  it('sends only content up to the saved reading position in spoiler-safe mode', async () => {
    prisma.readingProgress.findUnique.mockResolvedValue({ position: 'page:2', percent: 67 });

    const result = await service.send('user-1', 'book-1', { message: 'Who is Inez?' });

    expect(books.getPurchasedFile).toHaveBeenCalledWith('book-1', 'user-1');
    expect(bookText.extract).toHaveBeenCalledWith('PDF', expect.any(Buffer), { maxPages: 2 });
    const prompt = ai.complete.mock.calls[0][1] as string;
    expect(prompt).toContain('Inez came back to the island');
    expect(prompt).toContain('She found the lighthouse dark');
    expect(prompt).not.toContain('The hidden letter revealed the ending.');
    expect(prompt).toContain('Spoiler-safe: on');
    expect(result.messages[1]).toMatchObject({
      id: 'a1',
      role: 'ASSISTANT',
      body: 'Inez is the mapmaker [1].',
      citations: [{ label: 'Page 1', excerpt: 'Inez came back to the island.' }],
    });
  });

  it('uses only book details when there is no saved reading position', async () => {
    await service.send('user-1', 'book-1', { message: 'Recap so far' });

    expect(books.getPurchasedFile).not.toHaveBeenCalled();
    const prompt = ai.complete.mock.calls[0][1] as string;
    expect(prompt).toContain('A homecoming story.');
    expect(prompt).not.toContain('Inez came back to the island');
    expect(prompt).toContain('Spoiler-safe: on');
  });

  it('does not expose book text when the reader has no access', async () => {
    prisma.readingProgress.findUnique.mockResolvedValue({ position: 'page:3', percent: 100 });
    books.getPurchasedFile.mockRejectedValue(new Error('Purchase not found in your library.'));

    await service.send('user-1', 'book-1', { message: 'Tell me the ending', spoilerSafe: false });

    const prompt = ai.complete.mock.calls[0][1] as string;
    expect(prompt).not.toContain('The hidden letter revealed the ending.');
    expect(prompt).toContain('Spoiler-safe: off');
  });

  it('persists the user message and reply with citations', async () => {
    prisma.readingProgress.findUnique.mockResolvedValue({ position: 'page:1', percent: 33 });
    await service.send('user-1', 'book-1', { message: 'Who is Inez?' });

    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('returns the newest saved history in time order with citations', async () => {
    prisma.readingProgress.findUnique.mockResolvedValue({ position: 'page:2', percent: 67 });
    prisma.bookChatMessage.findMany.mockResolvedValue([
      { id: 'a2', role: 'ASSISTANT', body: 'Newest reply.', citations: [{ label: 'Page 1', excerpt: 'Inez.' }], createdAt: new Date('2026-12-25T10:00:02Z') },
      { id: 'u1', role: 'USER', body: 'Newest question.', citations: null, createdAt: new Date('2026-12-25T10:00:01Z') },
    ]);

    const result = await service.getHistory('user-1', 'book-1');

    expect(prisma.bookChatMessage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: { createdAt: 'desc' },
      take: 60,
    }));
    expect(result.progress).toEqual({ position: 'page:2', percent: 67 });
    expect(result.messages.map((message) => message.id)).toEqual(['u1', 'a2']);
    expect(result.messages[1].citations).toEqual([{ label: 'Page 1', excerpt: 'Inez.' }]);
  });
});

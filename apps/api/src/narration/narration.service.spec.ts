import { ConfigService } from '@nestjs/config';
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AudiobooksService } from '../audiobooks/audiobooks.service';
import { BookStorageService } from '../storage/book-storage.service';
import { BookTextService } from '../ai/book-text.service';
import { NarrationService } from './narration.service';

describe('NarrationService book audiobooks', () => {
  const prisma = {
    book: { findUnique: jest.fn() },
    libraryItem: { findUnique: jest.fn() },
    rental: { findFirst: jest.fn() },
    subscription: { findUnique: jest.fn() },
    article: { findUnique: jest.fn() },
    audioJob: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  } as unknown as PrismaService;
  const config = { get: jest.fn() } as unknown as ConfigService;
  const audiobooks = { generate: jest.fn() } as unknown as AudiobooksService;
  const storage = { read: jest.fn(), readAudio: jest.fn(), putAudio: jest.fn() } as unknown as BookStorageService;
  const bookText = { extract: jest.fn() } as unknown as BookTextService;
  const service = new NarrationService(prisma, config, audiobooks, storage, bookText);

  const paidBook = { id: 'book-1', priceCents: 1200, files: [{ id: 'file-1' }] };

  beforeEach(() => {
    jest.resetAllMocks();
    (prisma.book.findUnique as jest.Mock).mockResolvedValue(paidBook);
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.rental.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.subscription.findUnique as jest.Mock).mockResolvedValue(null);
    (prisma.audioJob.findFirst as jest.Mock).mockResolvedValue(null);
  });

  it('denies book audio to a reader without an audiobook entitlement', async () => {
    await expect(service.getBookNarration('reader-1', 'book-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.requestBookNarration('reader-1', 'book-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.getBookAudio('reader-1', 'book-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows a reader who owns the audiobook', async () => {
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue({ hasAudio: true });

    await expect(service.getBookNarration('reader-1', 'book-1')).resolves.toMatchObject({
      status: 'NONE',
      ready: false,
      audioUrl: null,
      chapters: [],
    });
  });

  it('allows a reader with an active AUDIO rental', async () => {
    (prisma.rental.findFirst as jest.Mock).mockResolvedValue({ id: 'rental-1' });

    await expect(service.getBookNarration('reader-1', 'book-1')).resolves.toMatchObject({ ready: false });
    expect(prisma.rental.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'reader-1', bookId: 'book-1', kind: 'AUDIO' }),
    }));
  });

  it('serves stored book audio only when a ready job exists', async () => {
    (prisma.libraryItem.findUnique as jest.Mock).mockResolvedValue({ hasAudio: true });
    (prisma.audioJob.findFirst as jest.Mock).mockResolvedValue({ status: 'READY', storageKey: 'audio/books/job-1.mp3', error: null, id: 'job-1' });
    (storage.readAudio as jest.Mock).mockResolvedValue(Buffer.from('mp3'));

    const audio = await service.getBookAudio('reader-1', 'book-1');

    expect(storage.readAudio).toHaveBeenCalledWith('audio/books/job-1.mp3');
    expect(audio.toString()).toBe('mp3');
  });

  it('generates and stores audio for a queued book job', async () => {
    (config.get as jest.Mock).mockImplementation((key: string) => (key === 'ELEVENLABS_API_KEY' ? 'test-key' : undefined));
    (prisma.audioJob.findFirst as jest.Mock).mockResolvedValue({
      id: 'job-1',
      articleId: null,
      bookId: 'book-1',
      voice: '',
      status: 'QUEUED',
    });
    (prisma.audioJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      title: 'Moby-Dick',
      author: 'Herman Melville',
      files: [{ format: 'EPUB', storageKey: 'books/moby.epub' }],
    });
    (storage.read as jest.Mock).mockResolvedValue(Buffer.from('epub-bytes'));
    (bookText.extract as jest.Mock).mockResolvedValue([{ label: 'Chapter 1', text: 'Call me Ishmael.' }]);
    (audiobooks.generate as jest.Mock).mockResolvedValue(Buffer.from('mp3-bytes'));
    (storage.putAudio as jest.Mock).mockResolvedValue(undefined);
    (prisma.audioJob.update as jest.Mock).mockResolvedValue({});

    const processed = await (service as unknown as { processNextJob: () => Promise<boolean> }).processNextJob();

    expect(processed).toBe(true);
    expect(storage.read).toHaveBeenCalledWith('books/moby.epub');
    expect(bookText.extract).toHaveBeenCalledWith('EPUB', Buffer.from('epub-bytes'));
    expect(audiobooks.generate).toHaveBeenCalledWith({
      text: 'Moby-Dick\n\nby Herman Melville\n\nCall me Ishmael.',
      voiceId: '21m00Tcm4TlvDq8ikWAM',
    });
    expect(storage.putAudio).toHaveBeenCalledWith('audio/books/job-1.mp3', Buffer.from('mp3-bytes'));
    expect(prisma.audioJob.update).toHaveBeenCalledWith({
      where: { id: 'job-1' },
      data: {
        status: 'READY',
        storageKey: 'audio/books/job-1.mp3',
        error: null,
        chapters: [{ label: 'Chapter 1', start: 0 }],
      },
    });
  });

  it('stores a chapter marker for each book section', async () => {
    (config.get as jest.Mock).mockImplementation((key: string) => (key === 'ELEVENLABS_API_KEY' ? 'test-key' : undefined));
    (prisma.audioJob.findFirst as jest.Mock).mockResolvedValue({
      id: 'job-2',
      articleId: null,
      bookId: 'book-1',
      voice: '',
      status: 'QUEUED',
    });
    (prisma.audioJob.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
    (prisma.book.findUnique as jest.Mock).mockResolvedValue({
      title: 'Moby-Dick',
      author: 'Herman Melville',
      files: [{ format: 'EPUB', storageKey: 'books/moby.epub' }],
    });
    (storage.read as jest.Mock).mockResolvedValue(Buffer.from('epub-bytes'));
    (bookText.extract as jest.Mock).mockResolvedValue([
      { label: 'Chapter 1', text: 'Call me Ishmael.' },
      { label: 'Chapter 2', text: 'The next morning.' },
    ]);
    (audiobooks.generate as jest.Mock)
      .mockResolvedValueOnce(Buffer.alloc(16_000))
      .mockResolvedValueOnce(Buffer.alloc(8_000));
    (storage.putAudio as jest.Mock).mockResolvedValue(undefined);
    (prisma.audioJob.update as jest.Mock).mockResolvedValue({});

    await (service as unknown as { processNextJob: () => Promise<boolean> }).processNextJob();

    expect(audiobooks.generate).toHaveBeenCalledTimes(2);
    expect(audiobooks.generate).toHaveBeenNthCalledWith(1, {
      text: 'Moby-Dick\n\nby Herman Melville\n\nCall me Ishmael.',
      voiceId: '21m00Tcm4TlvDq8ikWAM',
    });
    expect(audiobooks.generate).toHaveBeenNthCalledWith(2, {
      text: 'The next morning.',
      voiceId: '21m00Tcm4TlvDq8ikWAM',
    });
    const saved = Buffer.alloc(24_000);
    expect(storage.putAudio).toHaveBeenCalledWith('audio/books/job-2.mp3', saved);
    expect(prisma.audioJob.update).toHaveBeenCalledWith({
      where: { id: 'job-2' },
      data: {
        status: 'READY',
        storageKey: 'audio/books/job-2.mp3',
        error: null,
        chapters: [
          { label: 'Chapter 1', start: 0 },
          { label: 'Chapter 2', start: 1 },
        ],
      },
    });
  });
});

import { ConfigService } from '@nestjs/config';
import { AiService } from '../ai/ai.service';
import { PrismaService } from '../prisma/prisma.service';
import { DiscoveryService } from './discovery.service';

describe('DiscoveryService', () => {
  const books = [
    { id: 'b1', title: 'The Quiet Island', author: 'Mara Vale', genre: 'Literary', description: 'A quiet island mystery.', tagline: 'Homecoming.', createdAt: new Date('2026-12-01') },
    { id: 'b2', title: 'Orbit Station', author: 'Niko Reed', genre: 'Science Fiction', description: 'A signal from deep space.', tagline: 'Listen.', createdAt: new Date('2026-11-01') },
    { id: 'b3', title: 'Warm Kitchen', author: 'Sana Lee', genre: 'Literary', description: 'Slow food and memory.', tagline: 'Stay.', createdAt: new Date('2026-10-01') },
  ];
  let prisma: {
    book: { findMany: jest.Mock };
    libraryItem: { findMany: jest.Mock };
    rental: { findMany: jest.Mock };
    readingProgress: { findMany: jest.Mock };
    bookRating: { findMany: jest.Mock };
  };
  let ai: { isConfigured: jest.Mock; complete: jest.Mock };
  let config: ConfigService;
  let service: DiscoveryService;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    prisma = {
      book: { findMany: jest.fn().mockResolvedValue(books) },
      libraryItem: { findMany: jest.fn().mockResolvedValue([]) },
      rental: { findMany: jest.fn().mockResolvedValue([]) },
      readingProgress: { findMany: jest.fn().mockResolvedValue([]) },
      bookRating: { findMany: jest.fn().mockResolvedValue([]) },
    };
    ai = {
      isConfigured: jest.fn().mockReturnValue(true),
      complete: jest.fn(),
    };
    config = { get: jest.fn() } as unknown as ConfigService;
    service = new DiscoveryService(
      prisma as unknown as PrismaService,
      ai as unknown as AiService,
      config,
    );
    fetchSpy = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('uses AI story search and drops IDs outside the catalog', async () => {
    ai.complete.mockResolvedValue(JSON.stringify({
      matches: [
        { bookId: 'b2', reason: 'A signal from deep space fits your space request.' },
        { bookId: 'missing', reason: 'Should be removed.' },
        { bookId: 'b2', reason: 'Duplicate.' },
      ],
    }));

    const result = await service.storySearch('a lonely signal in space');

    expect(result).toEqual({
      mode: 'ai',
      items: [{ bookId: 'b2', reason: 'A signal from deep space fits your space request.' }],
    });
    expect(ai.complete).toHaveBeenCalledWith(
      expect.stringContaining('strict JSON'),
      expect.stringContaining('a lonely signal in space'),
      expect.objectContaining({ json: true }),
    );
  });

  it('falls back to local matching when the AI provider fails', async () => {
    ai.complete.mockRejectedValue(new Error('provider down'));

    const result = await service.storySearch('quiet island');

    expect(result.mode).toBe('local');
    expect(result.message).toContain('AI story search is unavailable');
    expect(result.items[0]).toMatchObject({ bookId: 'b1' });
    expect(result.items[0].reason).toContain('title');
  });

  it('keeps local search when OpenRouter is not configured', async () => {
    ai.isConfigured.mockReturnValue(false);

    const result = await service.storySearch('space');

    expect(ai.complete).not.toHaveBeenCalled();
    expect(result.mode).toBe('local');
    expect(result.items.map((item) => item.bookId)).toEqual(['b2']);
  });

  it('recommends unowned books from the reader genre and author signals', async () => {
    prisma.libraryItem.findMany.mockResolvedValue([
      { bookId: 'b1', book: { id: 'b1', genre: 'Literary', author: 'Mara Vale' } },
    ]);
    prisma.bookRating.findMany.mockResolvedValue([
      { bookId: 'b3', rating: 5 },
      { bookId: 'b3', rating: 5 },
    ]);

    const result = await service.recommendations('user-1');

    expect(result.mode).toBe('personalized');
    expect(result.items[0]).toEqual({ bookId: 'b3', reason: 'Because you read Literary books.' });
    expect(result.items.map((item) => item.bookId)).not.toContain('b1');
  });

  it('fills recommendations with catalog books for a new reader', async () => {
    const result = await service.recommendations('new-user');

    expect(result.mode).toBe('popular');
    expect(result.items).toHaveLength(3);
    expect(result.items[0].reason).toMatch(/New in|good place/);
  });

  it('returns a provider dictionary definition and caches it', async () => {
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{
        word: 'wander',
        phonetic: '/ˈwɒndə/',
        meanings: [{
          partOfSpeech: 'verb',
          definitions: [{ definition: 'Walk slowly around.', example: 'We wander home.', synonyms: ['roam'] }],
        }],
      }],
    });

    const first = await service.lookupWord('Wander');
    const second = await service.lookupWord('wander');

    expect(first).toEqual({
      word: 'wander',
      pronunciation: '/ˈwɒndə/',
      part: 'verb',
      meaning: 'Walk slowly around.',
      example: 'We wander home.',
      synonyms: ['roam'],
      source: 'provider',
    });
    expect(second).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.dictionaryapi.dev/api/v2/entries/en/wander',
      expect.any(Object),
    );
  });

  it('uses the demo dictionary fallback when the provider is unavailable', async () => {
    fetchSpy.mockRejectedValue(new Error('network error'));

    const result = await service.lookupWord('quiet');

    expect(result).toMatchObject({
      word: 'quiet',
      part: 'adjective',
      source: 'fallback',
    });
  });
});

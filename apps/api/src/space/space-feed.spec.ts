import { buildFeedSignals, rankFeedArticles, type RankableSpaceArticle } from './space-feed';

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0);
const HOUR = 60 * 60 * 1000;

function article(overrides: Partial<RankableSpaceArticle> & { id: string }): RankableSpaceArticle {
  return {
    authorId: 'author-a',
    category: 'Article',
    tags: [],
    createdAt: new Date(NOW - 6 * HOUR),
    likeCount: 0,
    commentCount: 0,
    mine: false,
    ...overrides,
  };
}

const SIGNALS = buildFeedSignals({
  likedArticles: [
    { id: 'liked-1', category: 'One-liner', tags: ['poetry', 'books'], authorId: 'author-b' },
  ],
  commentedArticles: [
    { id: 'commented-1', category: 'One-liner', tags: ['poetry'], authorId: 'author-b' },
  ],
  followedAuthorIds: ['author-followed'],
});

describe('Space feed ranking', () => {
  it('puts followed writers above newer posts from other writers', () => {
    const followed = article({ id: 'followed', authorId: 'author-followed', createdAt: new Date(NOW - 48 * HOUR) });
    const stranger = article({ id: 'stranger', authorId: 'author-c', createdAt: new Date(NOW - 1 * HOUR), likeCount: 5 });
    const ranked = rankFeedArticles([stranger, followed], SIGNALS, NOW);
    expect(ranked[0].id).toBe('followed');
  });

  it('boosts posts with topics and tags the reader liked', () => {
    const matching = article({ id: 'matching', category: 'One-liner', tags: ['poetry'], authorId: 'author-d' });
    const unrelated = article({ id: 'unrelated', category: 'Article', tags: ['business'], authorId: 'author-e', createdAt: new Date(NOW - 1 * HOUR) });
    const ranked = rankFeedArticles([unrelated, matching], SIGNALS, NOW);
    expect(ranked[0].id).toBe('matching');
  });

  it('boosts other posts from writers the reader liked or commented on', () => {
    const sameAuthor = article({ id: 'same-author', authorId: 'author-b', category: 'Article', tags: [] });
    const otherAuthor = article({ id: 'other-author', authorId: 'author-f', category: 'Article', tags: [], createdAt: new Date(NOW - 1 * HOUR) });
    const ranked = rankFeedArticles([otherAuthor, sameAuthor], SIGNALS, NOW);
    expect(ranked[0].id).toBe('same-author');
  });

  it('keeps a writer from filling the top slots when another good post exists', () => {
    const first = article({ id: 'a1', authorId: 'author-followed', createdAt: new Date(NOW - 1 * HOUR) });
    const second = article({ id: 'a2', authorId: 'author-followed', createdAt: new Date(NOW - 2 * HOUR) });
    const third = article({ id: 'a3', authorId: 'author-followed', createdAt: new Date(NOW - 3 * HOUR) });
    const other = article({ id: 'b1', authorId: 'author-c', createdAt: new Date(NOW - 12 * HOUR) });
    const ranked = rankFeedArticles([first, second, third, other], SIGNALS, NOW);
    expect(ranked.slice(0, 3).map((item) => item.authorId)).not.toEqual(['author-followed', 'author-followed', 'author-followed']);
    expect(ranked[2].id).toBe('b1');
  });

  it('ranks recent and engaging posts first when the reader has no signals', () => {
    const empty = buildFeedSignals({ likedArticles: [], commentedArticles: [], followedAuthorIds: [] });
    const fresh = article({ id: 'fresh', createdAt: new Date(NOW - 1 * HOUR), likeCount: 4, commentCount: 2 });
    const old = article({ id: 'old', createdAt: new Date(NOW - 72 * HOUR) });
    const ranked = rankFeedArticles([old, fresh], empty, NOW);
    expect(ranked[0].id).toBe('fresh');
  });
});

export type FeedInteractionArticle = {
  id: string;
  category: string;
  tags: string[];
  authorId: string;
};

export type FeedSignals = {
  followedAuthorIds: Set<string>;
  likedArticleIds: Set<string>;
  categoryWeights: Map<string, number>;
  tagWeights: Map<string, number>;
  authorWeights: Map<string, number>;
};

export type RankableSpaceArticle = {
  id: string;
  authorId: string;
  category: string;
  tags: string[];
  createdAt: Date | string;
  likeCount: number;
  commentCount: number;
  mine: boolean;
};

function normalize(value: string | null | undefined) {
  return (value ?? '').trim().toLowerCase();
}

function addWeight(map: Map<string, number>, key: string, weight: number) {
  if (!key) return;
  map.set(key, (map.get(key) ?? 0) + weight);
}

export function buildFeedSignals(input: {
  likedArticles: FeedInteractionArticle[];
  commentedArticles: FeedInteractionArticle[];
  followedAuthorIds: string[];
}): FeedSignals {
  const signals: FeedSignals = {
    followedAuthorIds: new Set(input.followedAuthorIds),
    likedArticleIds: new Set(input.likedArticles.map((article) => article.id)),
    categoryWeights: new Map(),
    tagWeights: new Map(),
    authorWeights: new Map(),
  };

  for (const article of input.likedArticles) {
    addWeight(signals.categoryWeights, normalize(article.category), 3);
    for (const tag of article.tags ?? []) addWeight(signals.tagWeights, normalize(tag), 2);
    addWeight(signals.authorWeights, article.authorId, 2);
  }
  for (const article of input.commentedArticles) {
    addWeight(signals.categoryWeights, normalize(article.category), 1.5);
    for (const tag of article.tags ?? []) addWeight(signals.tagWeights, normalize(tag), 1);
    addWeight(signals.authorWeights, article.authorId, 1);
  }

  return signals;
}

export function scoreFeedArticle(
  article: RankableSpaceArticle,
  signals: FeedSignals,
  now = Date.now(),
) {
  const created = new Date(article.createdAt).getTime();
  const ageHours = Number.isFinite(created) ? Math.max(0, (now - created) / 3600000) : 0;
  let score = 5 / (1 + ageHours / 24);
  score += Math.log1p(Math.max(0, article.likeCount) * 2 + Math.max(0, article.commentCount) * 3) * 1.8;

  if (signals.followedAuthorIds.has(article.authorId)) score += 14;

  const authorWeight = signals.authorWeights.get(article.authorId) ?? 0;
  score += Math.min(authorWeight, 8) * 1.5;

  const categoryWeight = signals.categoryWeights.get(normalize(article.category)) ?? 0;
  score += Math.min(categoryWeight, 12) * 1.2;

  let tagScore = 0;
  for (const tag of article.tags ?? []) {
    tagScore += signals.tagWeights.get(normalize(tag)) ?? 0;
  }
  score += Math.min(tagScore, 10) * 1.3;

  if (signals.likedArticleIds.has(article.id)) score += 1;
  if (article.mine) score -= 3;
  return score;
}

export function rankFeedArticles<T extends RankableSpaceArticle>(
  articles: T[],
  signals: FeedSignals,
  now = Date.now(),
): T[] {
  const remaining = articles
    .map((article) => ({
      article,
      score: scoreFeedArticle(article, signals, now),
      createdAt: new Date(article.createdAt).getTime() || 0,
    }))
    .sort((left, right) => (
      right.score - left.score
      || right.createdAt - left.createdAt
      || left.article.id.localeCompare(right.article.id)
    ));

  const ranked: typeof remaining = [];
  while (remaining.length) {
    let pickIndex = 0;
    if (ranked.length >= 2) {
      const lastAuthor = ranked[ranked.length - 1].article.authorId;
      const previousAuthor = ranked[ranked.length - 2].article.authorId;
      if (lastAuthor === previousAuthor) {
        const alternative = remaining.findIndex((item) => item.article.authorId !== lastAuthor);
        if (alternative >= 0) pickIndex = alternative;
      }
    }
    ranked.push(remaining.splice(pickIndex, 1)[0]);
  }
  return ranked.map((item) => item.article);
}

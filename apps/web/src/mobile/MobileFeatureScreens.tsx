import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import BookCover from '../components/BookCover';
import { Icon, type IconName } from '../components/Icon';
import type { DictionaryEntry } from '../components/DictionaryResult';
import type { Book } from '../data/books';
import { apiJson } from '../utils/apiClient';
import { disableNativePush, enableNativePush, nativePushStatus, nativePushSupported, type NativePushStatus } from '../utils/nativePush';
import { formatDualMoney } from '../utils/pricing';
import type { MobileReaderBook } from './MobileReader';
import { listOfflineBookIds } from './offlineBooks';

export type MFeatureKey =
  | 'shelf'
  | 'wishlist'
  | 'dictionary'
  | 'studio'
  | 'highlights'
  | 'quotes'
  | 'goals'
  | 'stats'
  | 'requests'
  | 'membership'
  | 'profile'
  | 'settings'
  | 'notifications'
  | 'admin';

export type FeatureBook = {
  id: string;
  title: string;
  author: string;
  genre: string;
  description?: string | null;
  tagline?: string | null;
  priceCents?: number;
  priceInrCents?: number;
  audiobookPriceCents?: number | null;
  audiobookPriceInrCents?: number | null;
  currency?: string;
  files: { id?: string; format: string }[];
};

type ScreenProps = { onBack: () => void };

const errorText = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

const COVER_STYLES: [string, string][] = [
  ['cover-rose', 'island'],
  ['cover-sage', 'sun'],
  ['cover-blue', 'moon'],
  ['cover-yellow', 'flower'],
  ['cover-violet', 'orbit'],
  ['cover-orange', 'harvest'],
  ['cover-green', 'leaves'],
  ['cover-pink', 'heart'],
];

export function toReaderBook(book: FeatureBook): MobileReaderBook {
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    files: book.files.map((file, index) => ({ id: file.id ?? `${index}-${file.format}`, format: file.format })),
  };
}

function coverBook(book: FeatureBook, index = 0): Book {
  const [cover, accent] = COVER_STYLES[index % COVER_STYLES.length];
  const prices = { USD: book.priceCents ?? 0, INR: book.priceInrCents ?? book.priceCents ?? 0 };
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    genre: book.genre || 'Book',
    description: book.description || book.tagline || '',
    tagline: book.tagline || '',
    rating: 0,
    ratingCount: 0,
    readTime: '',
    wordCount: 0,
    price: prices.USD / 100,
    priceInr: prices.INR / 100,
    currency: book.currency || 'USD',
    formats: book.files.map((file) => file.format),
    uploaded: true,
    cover,
    accent,
  };
}

function readable(book: FeatureBook) {
  return book.files.some((file) => file.format === 'EPUB' || file.format === 'PDF');
}

function PageHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <header className="m-page-bar">
      <button type="button" className="m-back" onClick={onBack} aria-label="Back to all features"><Icon name="arrow" size={22} /></button>
      <span>{title}</span>
      {right ?? <span className="m-bar-spacer" />}
    </header>
  );
}

function FeatureShell({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="m-feature-page">
      <PageHeader title={title} onBack={onBack} />
      <main className="m-section m-feature-body">{children}</main>
    </div>
  );
}

function FeatureIntro({ label, title, text }: { label: string; title: string; text: string }) {
  return (
    <div className="m-feature-intro">
      <span>{label}</span>
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

function EmptyState({ icon, title, text, action }: { icon: IconName; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="m-feature-empty">
      <span><Icon name={icon} size={24} /></span>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

function BookRow({ book, index, note, onRead, extra }: {
  book: FeatureBook;
  index: number;
  note?: string;
  onRead?: () => void;
  extra?: ReactNode;
}) {
  return (
    <article className="m-feature-card">
      <div className="m-feature-cover"><BookCover book={coverBook(book, index)} /></div>
      <div className="m-feature-copy">
        <strong>{book.title}</strong>
        <span>{book.author}</span>
        {note && <small>{note}</small>}
        {extra}
      </div>
      {onRead && readable(book) && <button type="button" className="m-feature-btn m-small" onClick={onRead}>Read</button>}
    </article>
  );
}

type LibraryItem = {
  bookId: string;
  hasEbook: boolean;
  hasAudio: boolean;
  purchasedAt: string;
  book?: FeatureBook | null;
};
type RentalItem = {
  id: string;
  bookId: string;
  kind: 'EBOOK' | 'AUDIO';
  expiresAt: string;
  active: boolean;
  book?: FeatureBook | null;
};
type SubscriptionApi = {
  subscription: { plan: 'MONTHLY' | 'YEARLY'; status: string; periodEnd: string; active: boolean } | null;
  plans: { id: 'MONTHLY' | 'YEARLY'; name: string; priceCents: number; priceInrCents: number; currency: string; days: number; aiTokens: number }[];
};

export function MobileShelfScreen({ onBack, onOpenBook, onBrowse }: ScreenProps & {
  onOpenBook: (book: MobileReaderBook) => void;
  onBrowse: () => void;
}) {
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [rentals, setRentals] = useState<RentalItem[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionApi['subscription']>(null);
  const [offlineIds, setOfflineIds] = useState<Set<string>>(new Set());
  const [offlineNotice, setOfflineNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      apiJson<LibraryItem[]>('/me/library'),
      apiJson<RentalItem[]>('/me/rentals'),
      apiJson<SubscriptionApi>('/me/subscription'),
    ]).then(([libraryData, rentalData, subscriptionData]) => {
      if (!active) return;
      setLibrary(libraryData);
      setRentals(rentalData);
      setSubscription(subscriptionData.subscription);
      setError('');
      setOfflineNotice('');
      try {
        window.localStorage.setItem('readsphere-offline-shelf', JSON.stringify({ library: libraryData, rentals: rentalData, subscription: subscriptionData.subscription }));
      } catch { /* ignore storage limits */ }
    }).catch((cause: unknown) => {
      if (!active) return;
      try {
        const cached = JSON.parse(window.localStorage.getItem('readsphere-offline-shelf') || 'null') as { library: LibraryItem[]; rentals: RentalItem[]; subscription: SubscriptionApi['subscription'] } | null;
        if (cached) {
          setLibrary(cached.library ?? []);
          setRentals(cached.rentals ?? []);
          setSubscription(cached.subscription ?? null);
          setOfflineNotice('Showing your saved shelf offline. Connect to refresh.');
          setError('');
          return;
        }
      } catch { /* ignore bad cache */ }
      setError(errorText(cause, 'Could not load your shelf.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    listOfflineBookIds().then((ids) => { if (active) setOfflineIds(new Set(ids)); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const entries = useMemo(() => {
    const byId = new Map<string, { book: FeatureBook; note: string }>();
    library.forEach((item) => {
      if (!item.book) return;
      const access = [item.hasEbook ? 'Ebook owned' : '', item.hasAudio ? 'Audiobook owned' : ''].filter(Boolean).join(' · ') || 'In your library';
      byId.set(item.bookId, { book: item.book, note: access });
    });
    rentals.filter((rental) => rental.active).forEach((rental) => {
      if (!rental.book) return;
      const note = `Rental · ends ${new Date(rental.expiresAt).toLocaleDateString()}`;
      byId.set(rental.bookId, { book: rental.book, note });
    });
    return [...byId.values()].map((entry) => (offlineIds.has(entry.book.id) ? { ...entry, note: `${entry.note} · Offline` } : entry));
  }, [library, rentals, offlineIds]);

  return (
    <FeatureShell title="My shelf" onBack={onBack}>
      <FeatureIntro label="YOUR LITTLE CORNER" title="My shelf" text="Books you own or rent, ready to read." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {offlineNotice && <p className="m-feature-hint" role="status">{offlineNotice}</p>}
      {subscription?.active && (
        <section className="m-feature-note">
          <strong>Membership active</strong>
          <span>{subscription.plan === 'YEARLY' ? 'Yearly' : 'Monthly'} plan · access until {new Date(subscription.periodEnd).toLocaleDateString()}.</span>
        </section>
      )}
      {loading ? <p className="m-muted m-center">Loading your shelf…</p> : entries.length === 0 ? (
        <EmptyState icon="shelf" title="Your shelf is empty" text="Buy, rent or open a free book to see it here." action={<button type="button" className="m-primary m-small" onClick={onBrowse}>Browse books</button>} />
      ) : (
        <div className="m-feature-list">
          {entries.map((entry, index) => (
            <BookRow key={entry.book.id} book={entry.book} index={index} note={entry.note} onRead={() => onOpenBook(toReaderBook(entry.book))} />
          ))}
        </div>
      )}
    </FeatureShell>
  );
}

export function MobileWishlistScreen({ onBack, books, savedIds, onToggleSaved, onOpenBook, onBrowse }: ScreenProps & {
  books: FeatureBook[];
  savedIds: string[];
  onToggleSaved: (bookId: string) => void;
  onOpenBook: (book: MobileReaderBook) => void;
  onBrowse: () => void;
}) {
  const saved = useMemo(() => savedIds.map((id) => books.find((book) => book.id === id)).filter((book): book is FeatureBook => Boolean(book)), [books, savedIds]);
  return (
    <FeatureShell title="Read-list" onBack={onBack}>
      <FeatureIntro label="KEEP THESE CLOSE" title="Your read-list" text="Books you saved to read later." />
      {saved.length === 0 ? (
        <EmptyState icon="heart" title="Your read-list is waiting" text="Add a book from the library and find it here again." action={<button type="button" className="m-primary m-small" onClick={onBrowse}>Browse books</button>} />
      ) : (
        <div className="m-feature-list">
          {saved.map((book, index) => (
            <BookRow
              key={book.id}
              book={book}
              index={index}
              onRead={() => onOpenBook(toReaderBook(book))}
              extra={<button type="button" className="m-feature-link" onClick={() => onToggleSaved(book.id)}>Remove from read-list</button>}
            />
          ))}
        </div>
      )}
    </FeatureShell>
  );
}

const DEMO_WORDS = ['quiet', 'island', 'promise', 'belonging'];

export function MobileDictionaryScreen({ onBack, onOpenExternal }: ScreenProps & { onOpenExternal: (url: string) => void }) {
  const [word, setWord] = useState('');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const lookup = async (raw: string) => {
    const term = raw.trim();
    if (!term) { setResult(null); setError(''); return; }
    setQuery(term); setLoading(true); setError('');
    try {
      setResult(await apiJson<DictionaryEntry>(`/dictionary/${encodeURIComponent(term)}`));
    } catch (cause) {
      setResult(null);
      setError(errorText(cause, 'Could not look up this word.'));
    } finally {
      setLoading(false);
    }
  };
  const searchUrl = result?.searchUrl || `https://www.google.com/search?q=${encodeURIComponent(`define ${result?.word || query}`)}`;
  return (
    <FeatureShell title="Dictionary" onBack={onBack}>
      <FeatureIntro label="A WORD, IN CONTEXT" title="Dictionary" text="Look up a word and see its meaning, example and sources." />
      <form className="m-feature-search" onSubmit={(event) => { event.preventDefault(); void lookup(word); }}>
        <Icon name="search" size={18} />
        <input value={word} onChange={(event) => setWord(event.target.value)} placeholder="Type a word to look up…" aria-label="Look up a word" />
        <button type="submit" disabled={loading || !word.trim()}>{loading ? 'Looking…' : 'Look up'}</button>
      </form>
      {!result && !loading && !error && (
        <div className="m-feature-chips">
          <span>TRY A WORD</span>
          {DEMO_WORDS.map((item) => <button type="button" key={item} onClick={() => { setWord(item); void lookup(item); }}>{item}</button>)}
        </div>
      )}
      {loading && <p className="m-muted m-center" role="status">Looking up “{query}”…</p>}
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {result && !loading && (
        <article className="m-feature-passage m-dictionary-card">
          <span className="m-feature-eyebrow">{result.source === 'fallback' ? 'EXAMPLE DEFINITION' : 'DICTIONARY · ENGLISH'}</span>
          <h2>{result.word} {result.pronunciation && <small>{result.pronunciation}</small>}</h2>
          {result.part && <span className="m-feature-pill">{result.part}</span>}
          <p>{result.meaning}</p>
          {result.example && <blockquote>“{result.example}”</blockquote>}
          <div className="m-feature-extra"><strong>Synonyms</strong><span>{result.synonyms.length ? result.synonyms.join(', ') : 'No synonyms listed.'}</span></div>
          <div className="m-feature-sources">
            <button type="button" onClick={() => onOpenExternal(searchUrl)}>Search on Google ↗</button>
            {(result.sources ?? []).slice(0, 4).map((source) => (
              <button type="button" key={source.url} onClick={() => onOpenExternal(source.url)}>{source.title || 'Source'} ↗</button>
            ))}
          </div>
        </article>
      )}
    </FeatureShell>
  );
}

type PassageItem = { id: string; kind: 'HIGHLIGHT' | 'QUOTE'; text: string; bookId: string; bookTitle: string; author?: string; chapter?: string; createdAt: string };

export function MobilePassagesScreen({ onBack, kind, onOpenBookById }: ScreenProps & {
  kind: 'HIGHLIGHT' | 'QUOTE';
  onOpenBookById: (bookId: string) => void;
}) {
  const [items, setItems] = useState<PassageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<PassageItem[]>(`/me/passages?kind=${kind}`)
      .then((data) => { if (active) { setItems(data); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load saved passages.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [kind]);
  const remove = async (id: string) => {
    try {
      await apiJson(`/me/passages/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setItems((current) => current.filter((item) => item.id !== id));
    } catch (cause) {
      setError(errorText(cause, 'Could not remove this passage.'));
    }
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Quote copied.');
    } catch {
      setNotice('Could not copy the quote on this device.');
    }
  };
  const isHighlight = kind === 'HIGHLIGHT';
  return (
    <FeatureShell title={isHighlight ? 'Highlights' : 'Saved quotes'} onBack={onBack}>
      <FeatureIntro
        label={isHighlight ? 'YOUR READING NOTES' : 'PASSAGES TO KEEP'}
        title={isHighlight ? 'Highlights' : 'Saved quotes'}
        text={isHighlight ? 'Passages you marked while reading.' : 'Words worth carrying with you.'}
      />
      {notice && <p className="m-feature-notice" role="status">{notice}</p>}
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {loading ? <p className="m-muted m-center">Loading…</p> : items.length === 0 ? (
        <EmptyState icon={isHighlight ? 'bookmark' : 'quote'} title={isHighlight ? 'No highlights yet' : 'No saved quotes yet'} text="Select a passage in the reader to save it here." />
      ) : (
        <div className="m-feature-list">
          {items.map((item) => (
            <article className="m-feature-passage" key={item.id}>
              <span className="m-feature-eyebrow">{item.bookTitle.toUpperCase()}{item.chapter ? ` · ${item.chapter.toUpperCase()}` : item.author ? ` · ${item.author.toUpperCase()}` : ''}</span>
              <blockquote>“{item.text}”</blockquote>
              <div className="m-feature-actions">
                {item.bookId && <button type="button" className="m-feature-link" onClick={() => onOpenBookById(item.bookId)}>Open in reader</button>}
                {!isHighlight && <button type="button" className="m-feature-link" onClick={() => void copy(item.text)}>Copy quote</button>}
                <button type="button" className="m-feature-link danger" onClick={() => void remove(item.id)}>Remove</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </FeatureShell>
  );
}

type GoalState = { target: number; unit: string; period: string; completed: number; streak: number; week: { date: string; label: string; read: boolean; today: boolean }[] };

export function MobileGoalsScreen({ onBack }: ScreenProps) {
  const [goal, setGoal] = useState<GoalState>({ target: 12, unit: 'books', period: 'year', completed: 0, streak: 0, week: [] });
  const [draft, setDraft] = useState({ target: 12, unit: 'books', period: 'year' });
  const [editing, setEditing] = useState(false);
  const [sessionAmount, setSessionAmount] = useState('1');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<GoalState>('/me/goals')
      .then((result) => { if (active) { setGoal(result); setDraft(result); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your goal.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const saveGoal = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('goal'); setError(''); setNotice('');
    try {
      const result = await apiJson<GoalState>('/me/goals', { method: 'PUT', body: JSON.stringify({ target: Number(draft.target), unit: draft.unit, period: draft.period }) });
      setGoal(result); setDraft(result); setEditing(false); setNotice('Goal saved.');
    } catch (cause) {
      setError(errorText(cause, 'Could not save your goal.'));
    } finally { setBusy(''); }
  };
  const logSession = async () => {
    setBusy('session'); setError(''); setNotice('');
    try {
      const result = await apiJson<GoalState>('/me/goals/sessions', { method: 'POST', body: JSON.stringify({ amount: Math.min(100, Math.max(1, Math.round(Number(sessionAmount) || 1))) }) });
      setGoal(result); setSessionAmount('1'); setNotice('Reading logged.');
    } catch (cause) {
      setError(errorText(cause, 'Could not log the session.'));
    } finally { setBusy(''); }
  };
  const percent = Math.min(100, Math.round((goal.completed / Math.max(1, goal.target)) * 100));
  const week = goal.week?.length ? goal.week : ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => ({ date: String(index), label, read: false, today: false }));
  return (
    <FeatureShell title="Reading goals" onBack={onBack}>
      <FeatureIntro label="A LITTLE, OFTEN" title="Reading goals" text="Make a gentle intention, then celebrate every page." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {notice && <p className="m-feature-notice" role="status">{notice}</p>}
      {loading ? <p className="m-muted m-center">Loading your goal…</p> : (
        <>
          <section className="m-feature-goal">
            <span className="m-feature-eyebrow">THIS {goal.period.toUpperCase()}'S INTENTION</span>
            <h2>{goal.target} {goal.unit} this {goal.period}</h2>
            <p>{goal.completed} {goal.unit} read so far · {goal.streak} day streak.</p>
            <div className="m-feature-progress"><span style={{ width: `${percent}%` }} /></div>
            <div className="m-feature-goal-foot"><span>{percent}% of your goal</span><button type="button" className="m-feature-link" onClick={() => { setDraft({ target: goal.target, unit: goal.unit, period: goal.period }); setEditing((open) => !open); }}>{editing ? 'Cancel' : 'Edit goal'}</button></div>
            <div className="m-feature-week">{week.map((day, index) => <span key={`${day.date}-${index}`} className={`${day.read ? 'read' : ''} ${day.today ? 'today' : ''}`}><i>{day.label}</i><b /></span>)}</div>
          </section>
          {editing ? (
            <form className="m-feature-form" onSubmit={(event) => void saveGoal(event)}>
              <label>My goal<input type="number" min={1} max={365} value={draft.target} onChange={(event) => setDraft({ ...draft, target: Number(event.target.value) })} /></label>
              <div className="m-feature-field-row">
                <label>Measure<select value={draft.unit} onChange={(event) => setDraft({ ...draft, unit: event.target.value })}><option value="books">books</option><option value="minutes">minutes</option><option value="pages">pages</option></select></label>
                <label>Period<select value={draft.period} onChange={(event) => setDraft({ ...draft, period: event.target.value })}><option value="year">year</option><option value="month">month</option><option value="day">day</option></select></label>
              </div>
              <button type="submit" className="m-primary" disabled={busy === 'goal'}>{busy === 'goal' ? 'Saving…' : 'Save goal'}</button>
            </form>
          ) : (
            <section className="m-feature-form">
              <label>Log reading ({goal.unit})<input type="number" min={1} max={100} value={sessionAmount} onChange={(event) => setSessionAmount(event.target.value)} /></label>
              <button type="button" className="m-primary" disabled={busy === 'session'} onClick={() => void logSession()}>{busy === 'session' ? 'Logging…' : 'Log reading session'}</button>
            </section>
          )}
        </>
      )}
    </FeatureShell>
  );
}

type MobileReadingStats = {
  totals: { minutes: number; pages: number; books: number };
  daily: { date: string; minutes: number; pages: number; books: number }[];
  activeDays: number;
  streak: number;
  week: { date: string; label: string; read: boolean; today: boolean }[];
  booksStarted: number;
  booksFinished: number;
};

export function MobileStatsScreen({ onBack }: ScreenProps) {
  const [stats, setStats] = useState<MobileReadingStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<MobileReadingStats>('/me/stats')
      .then((result) => { if (active) { setStats(result); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your reading stats.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const readDays = (stats?.daily ?? []).filter((day) => day.minutes || day.pages || day.books);
  return (
    <FeatureShell title="Reading stats" onBack={onBack}>
      <FeatureIntro label="YOUR READING" title="Reading stats" text="Your reading time, pages, books and streak from logged sessions." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {loading ? <p className="m-muted m-center">Loading your stats…</p> : stats && (
        <>
          <section className="m-feature-goal">
            <span className="m-feature-eyebrow">TOTALS</span>
            <h2>{stats.totals.minutes} minutes · {stats.totals.pages} pages</h2>
            <p>{stats.totals.books} {stats.totals.books === 1 ? 'book' : 'books'} logged · {stats.booksStarted > 0 ? `${stats.booksFinished} of ${stats.booksStarted} started books finished` : 'No started books tracked yet'} · {stats.streak} day streak · {stats.activeDays} active days.</p>
            <div className="m-feature-week">{stats.week.map((day, index) => <span key={`${day.date}-${index}`} className={`${day.read ? 'read' : ''} ${day.today ? 'today' : ''}`}><i>{day.label}</i><b /></span>)}</div>
          </section>
          <h2 className="m-list-label">Last 30 days</h2>
          {readDays.length === 0
            ? <p className="m-muted">No reading logged in the last 30 days.</p>
            : readDays.map((day) => <p className="m-muted" key={day.date}>{new Date(`${day.date}T00:00:00Z`).toLocaleDateString()} · {day.minutes} min · {day.pages} pages · {day.books} {day.books === 1 ? 'book' : 'books'}</p>)}
        </>
      )}
    </FeatureShell>
  );
}

type MobileAdminOverview = {
  users: number;
  books: number;
  activeMemberships: number;
  activeRentals: number;
  paidOrders: number;
  revenue: { currency: string; orders: number; amountCents: number }[];
  aiTokensUsed: number;
  openReports: number;
  studioPending: number;
  payoutsPending: number;
};

export function MobileAdminScreen({ onBack }: ScreenProps) {
  const [data, setData] = useState<MobileAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<MobileAdminOverview>('/admin/overview')
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load the admin dashboard.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const rows: [string, number][] = data ? [
    ['Readers', data.users],
    ['Books', data.books],
    ['Active memberships', data.activeMemberships],
    ['Active rentals', data.activeRentals],
    ['Paid orders', data.paidOrders],
    ['AI tokens used', data.aiTokensUsed],
    ['Open reports', data.openReports],
    ['Books in review', data.studioPending],
    ['Pending payouts', data.payoutsPending],
  ] : [];
  return (
    <FeatureShell title="Admin dashboard" onBack={onBack}>
      <FeatureIntro label="ADMIN" title="Admin dashboard" text="Sales, memberships, AI token use and open queues at a glance." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {loading ? <p className="m-muted m-center">Loading…</p> : data && (
        <>
          <div className="m-feature-list">
            {rows.map(([label, value]) => (
              <article className="m-feature-plan" key={label}>
                <span className="m-feature-eyebrow">{label.toUpperCase()}</span>
                <h2>{value}</h2>
              </article>
            ))}
          </div>
          <h2 className="m-list-label">Revenue</h2>
          {data.revenue.length === 0
            ? <p className="m-muted">No paid orders yet.</p>
            : data.revenue.map((row) => (
              <p className="m-muted" key={row.currency}>{row.currency === 'INR' ? `₹${(row.amountCents / 100).toLocaleString('en-IN')}` : `$${(row.amountCents / 100).toLocaleString('en-US')}`} · {row.orders} {row.orders === 1 ? 'order' : 'orders'} ({row.currency})</p>
            ))}
        </>
      )}
    </FeatureShell>
  );
}

type BookRequest = { id: string; title: string; author?: string | null; status?: string | null; createdAt: string };

export function MobileRequestsScreen({ onBack }: ScreenProps) {
  const [requests, setRequests] = useState<BookRequest[]>([]);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<BookRequest[]>('/me/requests')
      .then((data) => { if (active) { setRequests(data); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your book requests.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError('Add a book title.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const created = await apiJson<BookRequest>('/me/requests', { method: 'POST', body: JSON.stringify({ title: title.trim(), author: author.trim() }) });
      setRequests((current) => [created, ...current]);
      setTitle(''); setAuthor(''); setNotice('Request sent. We will look for this book.');
    } catch (cause) {
      setError(errorText(cause, 'Could not send your book request.'));
    } finally { setBusy(false); }
  };
  return (
    <FeatureShell title="Book requests" onBack={onBack}>
      <FeatureIntro label="ASK FOR A BOOK" title="Book requests" text="Tell us what you want to read. We will try to add it." />
      <form className="m-feature-form" onSubmit={(event) => void submit(event)}>
        <label>Book title<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={300} placeholder="Book title" required /></label>
        <label>Author<input value={author} onChange={(event) => setAuthor(event.target.value)} maxLength={200} placeholder="Author (optional)" /></label>
        <button type="submit" className="m-primary" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
      </form>
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {notice && <p className="m-feature-notice" role="status">{notice}</p>}
      {loading ? <p className="m-muted m-center">Loading requests…</p> : requests.length === 0 ? (
        <EmptyState icon="list" title="No requests yet" text="Ask for a book above and it will show up here." />
      ) : (
        <div className="m-feature-list">
          {requests.map((request) => (
            <article className="m-feature-simple-card" key={request.id}>
              <div><strong>{request.title}</strong>{request.author && <span>{request.author}</span>}</div>
              <small>{!request.status || request.status === 'PENDING' ? 'Waiting for review' : request.status.charAt(0) + request.status.slice(1).toLowerCase()}</small>
            </article>
          ))}
        </div>
      )}
    </FeatureShell>
  );
}

type MobileNotificationItem = {
  id: string;
  type: 'COMMENT' | 'FOLLOW' | 'REPORT' | 'REFUND' | 'PAYOUT';
  title: string;
  body: string;
  link: string;
  readAt: string | null;
  createdAt: string;
};

const NOTIFICATION_LABELS: Record<MobileNotificationItem['type'], string> = {
  COMMENT: 'Comment',
  FOLLOW: 'Follow',
  REPORT: 'Report',
  REFUND: 'Refund',
  PAYOUT: 'Payout',
};

export function MobileNotificationsScreen({ onBack, onOpenLink, onUnreadChange }: ScreenProps & {
  onOpenLink: (link: string) => void;
  onUnreadChange: (count: number) => void;
}) {
  const [items, setItems] = useState<MobileNotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const applyUnread = (count: number) => {
    setUnread(count);
    onUnreadChange(count);
  };

  useEffect(() => {
    let active = true;
    apiJson<{ items: MobileNotificationItem[]; unreadCount: number }>('/me/notifications')
      .then((data) => {
        if (!active) return;
        setItems(data.items);
        setUnread(data.unreadCount);
        onUnreadChange(data.unreadCount);
        setError('');
      })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load notifications.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openItem = async (item: MobileNotificationItem) => {
    if (!item.readAt) {
      setBusy(true);
      try {
        const result = await apiJson<{ unreadCount: number }>(`/me/notifications/${encodeURIComponent(item.id)}/read`, { method: 'POST' });
        const readAt = new Date().toISOString();
        setItems((current) => current.map((row) => (row.id === item.id ? { ...row, readAt } : row)));
        applyUnread(result.unreadCount);
      } catch (cause) {
        setError(errorText(cause, 'Could not mark this notification as read.'));
        setBusy(false);
        return;
      }
      setBusy(false);
    }
    if (item.link) onOpenLink(item.link);
  };

  const markAllRead = async () => {
    setBusy(true);
    setError('');
    try {
      await apiJson('/me/notifications/read-all', { method: 'POST' });
      const readAt = new Date().toISOString();
      setItems((current) => current.map((row) => (row.readAt ? row : { ...row, readAt })));
      applyUnread(0);
    } catch (cause) {
      setError(errorText(cause, 'Could not mark all notifications as read.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FeatureShell title="Notifications" onBack={onBack}>
      <FeatureIntro label="YOUR ACCOUNT" title="Notifications" text="Comments, new followers, report results, refunds and payouts appear here." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {unread > 0 && (
        <button type="button" className="m-primary m-small m-notifications-all" disabled={busy} onClick={() => void markAllRead()}>
          {busy ? 'Saving…' : `Mark all as read (${unread})`}
        </button>
      )}
      {loading ? <p className="m-muted m-center">Loading notifications…</p> : items.length === 0 ? (
        <EmptyState icon="bell" title="No notifications yet" text="Comments, follows and payment updates will show here." />
      ) : (
        <div className="m-feature-list">
          {items.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`m-notification-row ${item.readAt ? '' : 'unread'}`}
              disabled={busy}
              onClick={() => void openItem(item)}
            >
              <span className={`m-notification-badge ${item.type.toLowerCase()}`}>{NOTIFICATION_LABELS[item.type] ?? item.type}</span>
              <span className="m-notification-copy">
                <strong>{item.title}</strong>
                {item.body && <small>{item.body}</small>}
                <em>{new Date(item.createdAt).toLocaleString()}</em>
              </span>
              {!item.readAt && <i aria-label="Unread" />}
            </button>
          ))}
        </div>
      )}
    </FeatureShell>
  );
}

export function MobileMembershipScreen({ onBack, onOpenBook, onOpenWebPath }: ScreenProps & {
  onOpenBook: (book: MobileReaderBook) => void;
  onOpenWebPath: (path: string) => void;
}) {
  const [data, setData] = useState<SubscriptionApi | null>(null);
  const [rentals, setRentals] = useState<RentalItem[]>([]);
  const [aiQuota, setAiQuota] = useState<{ active: boolean; limit: number; used: number; remaining: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    Promise.all([apiJson<SubscriptionApi>('/me/subscription'), apiJson<RentalItem[]>('/me/rentals')])
      .then(([subscriptionData, rentalData]) => { if (active) { setData(subscriptionData); setRentals(rentalData); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load membership plans.')); })
      .finally(() => { if (active) setLoading(false); });
    apiJson<{ active: boolean; limit: number; used: number; remaining: number }>('/ai/usage')
      .then((result) => { if (active) setAiQuota(result); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const activeSubscription = data?.subscription?.active ? data.subscription : null;
  const activeRentals = rentals.filter((rental) => rental.active && rental.book);
  return (
    <FeatureShell title="Membership" onBack={onBack}>
      <FeatureIntro label="READ A LITTLE MORE" title="Rent & membership" text="Rent one book for a short time, or unlock every uploaded ebook with a membership." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {activeSubscription && (
        <section className="m-feature-note">
          <strong>Membership active</strong>
          <span>{activeSubscription.plan === 'YEARLY' ? 'Yearly' : 'Monthly'} plan · access until {new Date(activeSubscription.periodEnd).toLocaleDateString()}.{aiQuota?.active ? ` AI tokens: ${aiQuota.used} of ${aiQuota.limit} used (${aiQuota.remaining} left).` : ''}</span>
        </section>
      )}
      {loading ? <p className="m-muted m-center">Loading plans…</p> : (
        <>
          <div className="m-feature-list">
            {(data?.plans ?? []).map((plan) => (
              <article className="m-feature-plan" key={plan.id}>
                <span className="m-feature-eyebrow">MEMBERSHIP · {plan.days} DAYS</span>
                <h2>{plan.name}</h2>
                <p>Unlock every uploaded ebook while your membership is active. Includes {plan.aiTokens} AI tokens.</p>
                <strong>{formatDualMoney(plan.priceCents, plan.priceInrCents, plan.currency)}</strong>
                <button type="button" className="m-primary m-small" onClick={() => onOpenWebPath('/membership')}>{activeSubscription ? 'Extend on the web' : 'Choose plan on the web'}</button>
              </article>
            ))}
          </div>
          <p className="m-feature-hint">Checkout is on the ReadSphere website. After you pay, this app shows your active plan and rentals.</p>
          <h2 className="m-list-label">Your rentals</h2>
          {activeRentals.length === 0 ? <p className="m-muted">You have no active rentals.</p> : (
            <div className="m-feature-list">
              {activeRentals.map((rental, index) => rental.book && (
                <BookRow key={rental.id} book={rental.book} index={index} note={`${rental.kind === 'AUDIO' ? 'Audiobook' : 'Ebook'} rental · ends ${new Date(rental.expiresAt).toLocaleDateString()}`} onRead={() => onOpenBook(toReaderBook(rental.book!))} />
              ))}
            </div>
          )}
        </>
      )}
    </FeatureShell>
  );
}

type ProfileApi = {
  id: string;
  email: string;
  role: string;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean;
  hasPassword?: boolean;
  profile: { name: string | null; bio: string | null; avatarUrl: string | null } | null;
};

export function MobileProfileScreen({ onBack, onSaved }: ScreenProps & { onSaved: () => void }) {
  const [profile, setProfile] = useState({ name: '', bio: '', avatarUrl: '', email: '' });
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<ProfileApi>('/me/profile')
      .then((result) => {
        if (!active) return;
        setProfile({ name: result.profile?.name ?? '', bio: result.profile?.bio ?? '', avatarUrl: result.profile?.avatarUrl ?? '', email: result.email });
        setError('');
      })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your profile.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiJson<ProfileApi>('/me/profile', { method: 'PATCH', body: JSON.stringify({ name: profile.name, bio: profile.bio, avatarUrl: profile.avatarUrl }) });
      setProfile({ name: result.profile?.name ?? '', bio: result.profile?.bio ?? '', avatarUrl: result.profile?.avatarUrl ?? '', email: result.email });
      setEditing(false); setNotice('Profile saved.'); onSaved();
    } catch (cause) {
      setError(errorText(cause, 'Could not save your profile.'));
    } finally { setBusy(false); }
  };
  const initial = (profile.name.trim().charAt(0) || profile.email.charAt(0) || 'R').toUpperCase();
  return (
    <FeatureShell title="Profile" onBack={onBack}>
      <FeatureIntro label="YOUR ACCOUNT" title="Your profile" text="Name, bio and avatar shown to other readers." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {notice && <p className="m-feature-notice" role="status">{notice}</p>}
      {loading ? <p className="m-muted m-center">Loading profile…</p> : (
        <>
          <section className="m-feature-profile-card">
            {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : <span>{initial}</span>}
            <div>
              <strong>{profile.name || 'Reader'}</strong>
              <small>{profile.email}</small>
              <p>{profile.bio || 'Add a few words about what you love to read.'}</p>
            </div>
          </section>
          {editing ? (
            <form className="m-feature-form" onSubmit={(event) => void save(event)}>
              <label>Name<input value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} maxLength={120} placeholder="Your name" /></label>
              <label>Bio<textarea className="m-feature-textarea" value={profile.bio} onChange={(event) => setProfile({ ...profile, bio: event.target.value })} maxLength={1000} placeholder="A few words about you" /></label>
              <label>Avatar image URL<input value={profile.avatarUrl} onChange={(event) => setProfile({ ...profile, avatarUrl: event.target.value })} maxLength={1000} placeholder="https://…" /></label>
              <div className="m-feature-form-actions">
                <button type="submit" className="m-primary m-small" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
                <button type="button" className="m-feature-btn m-small" onClick={() => setEditing(false)}>Cancel</button>
              </div>
            </form>
          ) : <button type="button" className="m-primary" onClick={() => setEditing(true)}>Edit profile</button>}
        </>
      )}
    </FeatureShell>
  );
}

type ReminderSettings = { enabled: boolean; hour: number; utcOffset: number; lastSentAt: string | null; expiryReminders: boolean };
type PayoutSettings = {
  razorpay: { connected: boolean; accountId: string | null; connectAvailable: boolean };
  stripe: { connected: boolean; pending: boolean; accountId: string | null; connectAvailable: boolean };
};

export function MobileSettingsScreen({ onBack, onOpenExternal, darkMode, onDarkModeChange }: ScreenProps & {
  onOpenExternal: (url: string) => void;
  darkMode: boolean;
  onDarkModeChange: (enabled: boolean) => void;
}) {
  const [security, setSecurity] = useState<{ email: string; emailVerified: boolean; twoFactorEnabled: boolean; hasPassword: boolean } | null>(null);
  const [reminder, setReminder] = useState<ReminderSettings | null>(null);
  const [payouts, setPayouts] = useState<PayoutSettings | null>(null);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [deleteCode, setDeleteCode] = useState('');
  const [changeCurrent, setChangeCurrent] = useState('');
  const [changeNew, setChangeNew] = useState('');
  const [changeConfirm, setChangeConfirm] = useState('');
  const [exporting, setExporting] = useState(false);
  const appPushAvailable = nativePushSupported();
  const [appPush, setAppPush] = useState<NativePushStatus>(appPushAvailable ? 'off' : 'unsupported');

  useEffect(() => {
    if (!appPushAvailable) return;
    let active = true;
    void nativePushStatus().then((status) => { if (active) setAppPush(status); }).catch(() => undefined);
    return () => { active = false; };
  }, [appPushAvailable]);

  const load = useCallback(async () => {
    try {
      const [profile, reminderData, payoutData] = await Promise.all([
        apiJson<ProfileApi>('/me/profile'),
        apiJson<ReminderSettings>('/me/reminder').catch(() => null),
        apiJson<PayoutSettings>('/payments/payout/settings').catch(() => null),
      ]);
      setSecurity({ email: profile.email, emailVerified: Boolean(profile.emailVerified), twoFactorEnabled: Boolean(profile.twoFactorEnabled), hasPassword: Boolean(profile.hasPassword) });
      setReminder(reminderData);
      setPayouts(payoutData);
      setError('');
    } catch (cause) {
      setError(errorText(cause, 'Could not load settings.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key); setError(''); setNotice('');
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (cause) {
      setError(errorText(cause, 'Could not save this setting.'));
    } finally { setBusy(''); }
  };

  const resend = () => run('resend', async () => {
    const result = await apiJson<{ message?: string }>('/auth/verify-email/resend', { method: 'POST' });
    return result.message || 'We sent a new verification link.';
  });
  const startSetup = () => run('setup', async () => {
    setBackupCodes([]);
    setSetup(await apiJson<{ secret: string; otpauthUrl: string }>('/auth/2fa/setup', { method: 'POST' }));
    return '';
  });
  const enableTwoFactor = (event: FormEvent) => {
    event.preventDefault();
    void run('enable', async () => {
      const result = await apiJson<{ backupCodes?: string[] }>('/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) });
      setBackupCodes(result.backupCodes ?? []);
      setSetup(null); setCode('');
      setSecurity((current) => current ? { ...current, twoFactorEnabled: true } : current);
      return 'Two-factor authentication is on. Save your backup codes.';
    });
  };
  const disableTwoFactor = (event: FormEvent) => {
    event.preventDefault();
    void run('disable', async () => {
      await apiJson('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ code: disableCode }) });
      setDisableCode(''); setBackupCodes([]);
      setSecurity((current) => current ? { ...current, twoFactorEnabled: false } : current);
      return 'Two-factor authentication is off.';
    });
  };
  const saveReminder = (patch: Partial<Pick<ReminderSettings, 'enabled' | 'hour' | 'expiryReminders'>>) => {
    if (!reminder) return;
    const previous = reminder;
    const next = { enabled: reminder.enabled, hour: reminder.hour, utcOffset: new Date().getTimezoneOffset(), expiryReminders: reminder.expiryReminders, ...patch };
    setReminder({ ...reminder, ...next });
    void run('reminder', async () => {
      try {
        const saved = await apiJson<ReminderSettings>('/me/reminder', { method: 'PUT', body: JSON.stringify(next) });
        setReminder(saved);
        return saved.enabled ? 'Reminder saved.' : 'Reminders turned off.';
      } catch (cause) {
        setReminder(previous);
        throw cause;
      }
    });
  };
  const testReminder = () => run('test', async () => {
    const result = await apiJson<{ message: string }>('/me/reminder/test', { method: 'POST' });
    return result.message;
  });
  const toggleAppPush = () => run('app-push', async () => {
    if (appPush === 'enabled') {
      await disableNativePush();
      setAppPush('off');
      return 'Phone notifications are off.';
    }
    await enableNativePush();
    setAppPush('enabled');
    return 'Phone notifications are on.';
  });
  const changePassword = (event: FormEvent) => {
    event.preventDefault();
    if (changeNew !== changeConfirm) {
      setError('The new passwords do not match.');
      setNotice('');
      return;
    }
    void run('password', async () => {
      const result = await apiJson<{ message?: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          ...(security?.hasPassword ? { currentPassword: changeCurrent } : {}),
          newPassword: changeNew,
          refreshToken: window.sessionStorage.getItem('readsphere-refresh-token') ?? undefined,
        }),
      });
      setChangeCurrent(''); setChangeNew(''); setChangeConfirm('');
      return result.message || 'Your password was changed. Other devices were signed out.';
    });
  };
  const exportData = async () => {
    setExporting(true); setError(''); setNotice('');
    try {
      const data = await apiJson<Record<string, unknown>>('/me/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `readsphere-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('Your data file was downloaded.');
    } catch (cause) {
      setError(errorText(cause, 'Could not export your data.'));
    } finally {
      setExporting(false);
    }
  };
  const deleteAccount = (event: FormEvent) => {
    event.preventDefault();
    setBusy('delete-account'); setError(''); setNotice('');
    void (async () => {
      try {
        await apiJson<{ success: boolean }>('/auth/account', {
          method: 'DELETE',
          body: JSON.stringify({
            confirmEmail,
            ...(security?.hasPassword ? { password: currentPassword } : {}),
            ...(security?.twoFactorEnabled ? { code: deleteCode } : {}),
          }),
        });
        window.sessionStorage.removeItem('readsphere-access-token');
        window.sessionStorage.removeItem('readsphere-refresh-token');
        window.location.reload();
      } catch (cause) {
        setError(errorText(cause, 'Could not delete your account.'));
        setBusy('');
      }
    })();
  };
  const connectPayout = (provider: 'razorpay' | 'stripe') => run(`connect-${provider}`, async () => {
    const result = await apiJson<{ url: string }>(`/payments/payout/connect/${provider}/start`, { method: 'POST' });
    if (!result.url) throw new Error('The payment provider did not return a connection link.');
    onOpenExternal(result.url);
    return `Finish ${provider === 'stripe' ? 'Stripe' : 'Razorpay'} setup in your browser, then come back here.`;
  });
  const disconnectPayout = (provider: 'razorpay' | 'stripe') => {
    const label = provider === 'stripe' ? 'Stripe' : 'Razorpay';
    if (!window.confirm(`Disconnect ${label}?`)) return;
    void run(`disconnect-${provider}`, async () => {
      const result = await apiJson<PayoutSettings>(`/payments/payout/${provider}`, { method: 'DELETE' });
      setPayouts(result);
      return `${label} disconnected.`;
    });
  };

  return (
    <FeatureShell title="Settings" onBack={onBack}>
      <FeatureIntro label="MAKE IT YOURS" title="Settings" text="Appearance, reading reminders, payouts and account security." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {notice && <p className="m-feature-notice" role="status">{notice}</p>}
      {loading ? <p className="m-muted m-center">Loading settings…</p> : (
        <div className="m-feature-settings">
          <section className="m-feature-setting-card">
            <span className="m-feature-eyebrow">APPEARANCE</span>
            <div className="m-feature-toggle-row">
              <div><strong>Dark mode</strong><span>Use a dark colour scheme across the app.</span></div>
              <button type="button" role="switch" aria-checked={darkMode} aria-label="Dark mode" className={`m-feature-switch ${darkMode ? 'on' : ''}`} onClick={() => onDarkModeChange(!darkMode)}><i /></button>
            </div>
          </section>
          <section className="m-feature-setting-card">
            <span className="m-feature-eyebrow">READING REMINDERS</span>
            <div className="m-feature-toggle-row">
              <div><strong>Daily reading reminder</strong><span>Get one email a day when you have not read yet.</span></div>
              <button type="button" role="switch" aria-checked={Boolean(reminder?.enabled)} aria-label="Reading reminders" className={`m-feature-switch ${reminder?.enabled ? 'on' : ''}`} disabled={!reminder || busy === 'reminder'} onClick={() => saveReminder({ enabled: !(reminder?.enabled ?? false) })}><i /></button>
            </div>
            {reminder?.enabled && (
              <>
                <label className="m-feature-select">Send at
                  <select value={reminder.hour} disabled={busy === 'reminder'} onChange={(event) => saveReminder({ hour: Number(event.target.value) })}>
                    {[6, 8, 12, 18, 20].map((hour) => <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>)}
                  </select>
                </label>
                <button type="button" className="m-feature-btn m-small" disabled={busy === 'test'} onClick={() => void testReminder()}>{busy === 'test' ? 'Sending…' : 'Send test reminder'}</button>
              </>
            )}
            <div className="m-feature-toggle-row">
              <div><strong>Expiry reminders</strong><span>Email before a rental or membership ends, with a link to extend it.</span></div>
              <button type="button" role="switch" aria-checked={reminder?.expiryReminders !== false} aria-label="Expiry reminders" className={`m-feature-switch ${reminder?.expiryReminders !== false ? 'on' : ''}`} disabled={!reminder || busy === 'reminder'} onClick={() => saveReminder({ expiryReminders: reminder?.expiryReminders === false })}><i /></button>
            </div>
          </section>
          {appPushAvailable && (
            <section className="m-feature-setting-card">
              <span className="m-feature-eyebrow">PHONE NOTIFICATIONS</span>
              <div className="m-feature-toggle-row">
                <div><strong>App notifications</strong><span>Get your daily reading reminder on this phone.</span></div>
                <button type="button" role="switch" aria-checked={appPush === 'enabled'} aria-label="App notifications" className={`m-feature-switch ${appPush === 'enabled' ? 'on' : ''}`} disabled={busy === 'app-push' || appPush === 'denied'} onClick={() => void toggleAppPush()}><i /></button>
              </div>
              {appPush === 'denied' && <p className="m-feature-hint">Notifications are turned off for ReadSphere in your phone settings.</p>}
            </section>
          )}

          <section className="m-feature-setting-card">
            <span className="m-feature-eyebrow">ACCOUNT SECURITY</span>
            {security && <p>Signed in as <strong>{security.email}</strong>. {security.emailVerified ? 'Your email address is verified.' : 'Verify your email before you buy, rent or subscribe.'}</p>}
            {security && !security.emailVerified && <button type="button" className="m-feature-btn m-small" disabled={busy === 'resend'} onClick={() => void resend()}>{busy === 'resend' ? 'Sending…' : 'Resend verification email'}</button>}
            {security?.twoFactorEnabled ? (
              <form className="m-feature-form" onSubmit={(event) => void disableTwoFactor(event)}>
                <p>Two-factor authentication is on.</p>
                <label>Authenticator or backup code<input value={disableCode} onChange={(event) => setDisableCode(event.target.value)} placeholder="123456 or backup code" autoComplete="one-time-code" required /></label>
                <button type="submit" className="m-feature-btn m-small" disabled={busy === 'disable'}>{busy === 'disable' ? 'Checking…' : 'Turn off two-factor'}</button>
              </form>
            ) : security && !setup ? <button type="button" className="m-feature-btn m-small" disabled={busy === 'setup'} onClick={() => void startSetup()}>{busy === 'setup' ? 'Preparing…' : 'Set up two-factor authentication'}</button> : null}
            {setup && (
              <form className="m-feature-form" onSubmit={(event) => void enableTwoFactor(event)}>
                <p>Add this secret to your authenticator app, then enter the 6-digit code.</p>
                <code className="m-feature-secret">{setup.secret}</code>
                <label>Authentication code<input value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456" inputMode="numeric" autoComplete="one-time-code" required /></label>
                <div className="m-feature-form-actions">
                  <button type="submit" className="m-primary m-small" disabled={busy === 'enable'}>{busy === 'enable' ? 'Checking…' : 'Turn on two-factor'}</button>
                  <button type="button" className="m-feature-btn m-small" onClick={() => { setSetup(null); setCode(''); }}>Cancel</button>
                </div>
              </form>
            )}
            {backupCodes.length > 0 && (
              <div className="m-feature-backup-codes">
                <p>Backup codes. Each code works once. Save them now; they are shown only once.</p>
                <div>{backupCodes.map((backupCode) => <code key={backupCode}>{backupCode}</code>)}</div>
              </div>
            )}
            {security && (
              <form className="m-feature-form" onSubmit={(event) => void changePassword(event)}>
                <p>Change password</p>
                {security.hasPassword && <label>Current password<input required type="password" value={changeCurrent} onChange={(event) => setChangeCurrent(event.target.value)} autoComplete="current-password" /></label>}
                <label>New password<input required type="password" minLength={10} value={changeNew} onChange={(event) => setChangeNew(event.target.value)} autoComplete="new-password" placeholder="At least 10 characters" /></label>
                <label>Confirm new password<input required type="password" minLength={10} value={changeConfirm} onChange={(event) => setChangeConfirm(event.target.value)} autoComplete="new-password" /></label>
                <button type="submit" className="m-feature-btn m-small" disabled={busy === 'password'}>{busy === 'password' ? 'Saving…' : 'Change password'}</button>
              </form>
            )}
          </section>

          <section className="m-feature-setting-card">
            <span className="m-feature-eyebrow">PAYOUTS</span>
            {(['razorpay', 'stripe'] as const).map((provider) => {
              const info = payouts?.[provider];
              const label = provider === 'stripe' ? 'Stripe' : 'Razorpay';
              const connected = Boolean(info?.connected);
              const pending = provider === 'stripe' && Boolean(payouts?.stripe.pending);
              return (
                <div className="m-feature-payout-row" key={provider}>
                  <div><strong>{label}</strong><span>{connected ? (pending ? 'Setup pending' : 'Connected') : 'Not connected'}</span></div>
                  {connected ? (
                    <button type="button" className="m-feature-link danger" disabled={busy === `disconnect-${provider}`} onClick={() => disconnectPayout(provider)}>Disconnect</button>
                  ) : (
                    <button type="button" className="m-feature-btn m-small" disabled={!info?.connectAvailable || busy === `connect-${provider}`} onClick={() => void connectPayout(provider)}>{busy === `connect-${provider}` ? 'Opening…' : 'Connect'}</button>
                  )}
                </div>
              );
            })}
            <p className="m-feature-hint">Connect a payout account to sell books. Setup opens in your browser.</p>
          </section>

          <section className="m-feature-setting-card">
            <span className="m-feature-eyebrow">EXPORT DATA</span>
            <p><strong>Download a copy of your data</strong></p>
            <p>Get one JSON file with your profile, reading data, posts, notes, boards, messages, purchases and writing. Passwords, two-factor secrets and payout keys are never included.</p>
            <button type="button" className="m-feature-btn m-small" disabled={exporting} onClick={() => void exportData()}>{exporting ? 'Preparing…' : 'Download my data'}</button>
          </section>

          <section className="m-feature-setting-card">
            <span className="m-feature-eyebrow">DELETE ACCOUNT</span>
            <p>This removes your profile, library, rentals, posts, drafts, notes, boards, messages, push tokens and uploaded media records. Copies can stay in backups for a limited time. If you have published books in the Store, email support to delete your account so we can handle your books.</p>
            <form className="m-feature-form" onSubmit={(event) => void deleteAccount(event)}>
              <label>Type your email to confirm<input required type="email" value={confirmEmail} onChange={(event) => setConfirmEmail(event.target.value)} autoComplete="off" placeholder={security?.email ?? 'Your account email'} /></label>
              {security?.hasPassword && <label>Current password<input required type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" /></label>}
              {security?.twoFactorEnabled && <label>Authenticator or backup code<input required value={deleteCode} onChange={(event) => setDeleteCode(event.target.value)} placeholder="123456 or backup code" autoComplete="one-time-code" /></label>}
              <button type="submit" className="m-feature-link danger" disabled={busy === 'delete-account'}>{busy === 'delete-account' ? 'Deleting…' : 'Delete my account'}</button>
            </form>
          </section>
        </div>
      )}
    </FeatureShell>
  );
}

type StudioProject = {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  authors: string[];
  genre: string;
  description: string;
  tagline: string;
  isbn: string;
  priceCents: number;
  priceInrCents: number;
  audiobookPriceCents: number | null;
  audiobookPriceInrCents: number | null;
  status: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED';
  bookId: string | null;
  reviewNote: string;
  updatedAt: string;
};

const emptyStudioForm = {
  title: '', subtitle: '', body: '', authors: '', genre: '', description: '', tagline: '', isbn: '',
  price: '', priceInr: '', audiobookPrice: '', audiobookPriceInr: '',
};

type StudioForm = typeof emptyStudioForm;

const cents = (value: string) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : 0;
};
const priceText = (value: number | null | undefined) => (value && value > 0 ? String(value / 100) : '');

function studioForm(project: StudioProject): StudioForm {
  return {
    title: project.title,
    subtitle: project.subtitle ?? '',
    body: project.body,
    authors: (project.authors ?? []).join(', '),
    genre: project.genre ?? '',
    description: project.description ?? '',
    tagline: project.tagline ?? '',
    isbn: project.isbn ?? '',
    price: priceText(project.priceCents),
    priceInr: priceText(project.priceInrCents),
    audiobookPrice: priceText(project.audiobookPriceCents),
    audiobookPriceInr: priceText(project.audiobookPriceInrCents),
  };
}

export function MobileStudioScreen({ onBack, onOpenBook }: ScreenProps & { onOpenBook: (bookId: string) => void }) {
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [form, setForm] = useState<StudioForm>(emptyStudioForm);
  const [writing, setWriting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    apiJson<StudioProject[]>('/me/studio/projects')
      .then((data) => { if (active) { setProjects(data); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your writing projects.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const update = (key: keyof StudioForm, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const startNew = () => { setActiveId(null); setForm(emptyStudioForm); setWriting(true); setError(''); setNotice(''); };
  const openProject = (project: StudioProject) => { setActiveId(project.id); setForm(studioForm(project)); setWriting(true); setError(''); setNotice(''); };

  const payload = () => ({
    ...(activeId ? { id: activeId } : {}),
    title: form.title.trim() || 'Untitled book',
    subtitle: form.subtitle.trim(),
    body: form.body,
    authors: form.authors.split(',').map((author) => author.trim()).filter(Boolean),
    genre: form.genre.trim(),
    description: form.description.trim(),
    tagline: form.tagline.trim(),
    isbn: form.isbn.trim(),
    priceCents: cents(form.price),
    priceInrCents: cents(form.priceInr),
    audiobookPriceCents: form.audiobookPrice.trim() && cents(form.audiobookPrice) > 0 ? cents(form.audiobookPrice) : null,
    audiobookPriceInrCents: form.audiobookPriceInr.trim() && cents(form.audiobookPriceInr) > 0 ? cents(form.audiobookPriceInr) : null,
    currency: 'USD',
  });

  const saveDraft = async (submitAfter = false) => {
    setBusy(submitAfter ? 'submit' : 'save'); setError(''); setNotice('');
    try {
      const saved = await apiJson<StudioProject>('/me/studio/projects', { method: 'POST', body: JSON.stringify(payload()) });
      let result = saved;
      if (submitAfter) {
        result = await apiJson<StudioProject>(`/me/studio/projects/${encodeURIComponent(saved.id)}/submit`, { method: 'POST' });
        setNotice(`“${result.title}” is sent for review. An admin checks it before it goes live.`);
        setWriting(false);
      } else {
        setNotice('Draft saved.');
      }
      setActiveId(result.id);
      setForm(studioForm(result));
      setProjects((current) => [result, ...current.filter((project) => project.id !== result.id)]);
    } catch (cause) {
      setError(errorText(cause, 'Could not save this book.'));
    } finally { setBusy(''); }
  };

  const removeProject = async (project: StudioProject) => {
    if (!window.confirm(`Delete “${project.title}”? This cannot be undone.`)) return;
    try {
      await apiJson(`/me/studio/projects/${encodeURIComponent(project.id)}`, { method: 'DELETE' });
      setProjects((current) => current.filter((item) => item.id !== project.id));
    } catch (cause) {
      setError(errorText(cause, 'Could not delete this project.'));
    }
  };

  const closeEditor = () => {
    setWriting(false);
    setError('');
    setNotice('');
  };

  if (writing) {
    return (
      <div className="m-feature-page">
        <PageHeader
          title={activeId ? 'Edit book' : 'New book'}
          onBack={closeEditor}
          right={<button type="button" className="m-feature-link" onClick={() => void saveDraft(false)} disabled={Boolean(busy)}>{busy === 'save' ? 'Saving…' : 'Save'}</button>}
        />
        <main className="m-section m-feature-body">
          {error && <p className="m-inline-error" role="alert">{error}</p>}
          {notice && <p className="m-feature-notice" role="status">{notice}</p>}
          <form className="m-feature-form m-studio-form" onSubmit={(event) => { event.preventDefault(); void saveDraft(true); }}>
            <label>Book title<input value={form.title} onChange={(event) => update('title', event.target.value)} maxLength={300} placeholder="Book title" required /></label>
            <label>Subtitle<input value={form.subtitle} onChange={(event) => update('subtitle', event.target.value)} maxLength={500} placeholder="Optional subtitle" /></label>
            <label>Author<input value={form.authors} onChange={(event) => update('authors', event.target.value)} maxLength={200} placeholder="Author name" required /></label>
            <label>Manuscript<textarea className="m-feature-textarea m-studio-body" value={form.body} onChange={(event) => update('body', event.target.value)} placeholder="Chapter 1" required /></label>
            <div className="m-feature-field-row">
              <label>Genre<input value={form.genre} onChange={(event) => update('genre', event.target.value)} maxLength={100} placeholder="Fiction" /></label>
              <label>ISBN<input value={form.isbn} onChange={(event) => update('isbn', event.target.value)} maxLength={40} placeholder="Optional" /></label>
            </div>
            <label>Tagline<input value={form.tagline} onChange={(event) => update('tagline', event.target.value)} maxLength={250} placeholder="One short line" /></label>
            <label>Description<textarea className="m-feature-textarea" value={form.description} onChange={(event) => update('description', event.target.value)} maxLength={2000} placeholder="What is this book about?" /></label>
            <div className="m-feature-field-row">
              <label>Ebook price (USD)<input type="number" min={0} step="0.01" value={form.price} onChange={(event) => update('price', event.target.value)} placeholder="0.00" /></label>
              <label>Ebook price (INR)<input type="number" min={0} step="0.01" value={form.priceInr} onChange={(event) => update('priceInr', event.target.value)} placeholder="0.00" /></label>
            </div>
            <div className="m-feature-field-row">
              <label>Audiobook price (USD)<input type="number" min={0} step="0.01" value={form.audiobookPrice} onChange={(event) => update('audiobookPrice', event.target.value)} placeholder="Optional" /></label>
              <label>Audiobook price (INR)<input type="number" min={0} step="0.01" value={form.audiobookPriceInr} onChange={(event) => update('audiobookPriceInr', event.target.value)} placeholder="Optional" /></label>
            </div>
            <div className="m-feature-form-actions">
              <button type="button" className="m-feature-btn m-small" disabled={Boolean(busy)} onClick={() => void saveDraft(false)}>{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
              <button type="submit" className="m-primary m-small" disabled={Boolean(busy)}>{busy === 'submit' ? 'Submitting…' : 'Submit for review'}</button>
            </div>
          </form>
        </main>
      </div>
    );
  }

  return (
    <FeatureShell title="Book Studio" onBack={onBack}>
      <FeatureIntro label="EPUB BOOK STUDIO" title="Book Studio" text="Write a book, add the details and send it for review." />
      {error && <p className="m-inline-error" role="alert">{error}</p>}
      {notice && <p className="m-feature-notice" role="status">{notice}</p>}
      <button type="button" className="m-primary m-small m-studio-new" onClick={startNew}><Icon name="plus" size={16} /> Start a book</button>
      {loading ? <p className="m-muted m-center">Loading your projects…</p> : projects.length === 0 ? (
        <EmptyState icon="pen" title="There is a book in you" text="Start a draft. Fill in the details and send it for review when it is ready." />
      ) : (
        <div className="m-feature-list">
          {projects.map((project) => (
            <article className="m-feature-studio-card" key={project.id}>
              <span className="m-feature-eyebrow">EPUB · {project.status === 'PUBLISHED' ? 'IN STORE' : project.status === 'IN_REVIEW' ? 'IN REVIEW' : 'DRAFT'}</span>
              <h2>{project.title}</h2>
              <p>{project.body.split(/\s+/).filter(Boolean).length.toLocaleString()} words{project.authors.length ? ` · by ${project.authors.join(', ')}` : ''}</p>
              {project.reviewNote && <p className="m-feature-hint">Admin note: {project.reviewNote}</p>}
              <div className="m-feature-actions">
                <button type="button" className="m-feature-link" onClick={() => openProject(project)}>{project.status === 'PUBLISHED' ? 'Edit book' : 'Continue writing'}</button>
                {project.status !== 'PUBLISHED' && <button type="button" className="m-feature-link" onClick={() => openProject(project)}>Submit for review</button>}
                {project.bookId && <button type="button" className="m-feature-link" onClick={() => onOpenBook(project.bookId!)}>Read in store</button>}
                {project.status === 'DRAFT' && !project.bookId && <button type="button" className="m-feature-link danger" onClick={() => void removeProject(project)}>Delete</button>}
              </div>
            </article>
          ))}
        </div>
      )}
    </FeatureShell>
  );
}

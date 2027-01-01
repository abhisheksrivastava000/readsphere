import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import BookCover from '../components/BookCover';
import { Icon, type IconName } from '../components/Icon';
import type { Book } from '../data/books';
import { MarkdownBody } from '../pages/PreviewPages';
import { REPORT_REASONS } from '../utils/reportReasons';
import { WhiteboardPreview } from '../whiteboard/WhiteboardPreview';
import { StoriesRail } from '../components/StoriesRail';
import MobileReader, { type MobileReaderBook } from './MobileReader';
import MobileWhiteboard from './MobileWhiteboard';
import {
  MobileDictionaryScreen,
  MobileGoalsScreen,
  MobileStatsScreen,
  MobileAdminScreen,
  MobileMembershipScreen,
  MobilePassagesScreen,
  MobileProfileScreen,
  MobileNotificationsScreen,
  MobileRequestsScreen,
  MobileSettingsScreen,
  MobileShelfScreen,
  MobileStudioScreen,
  MobileWishlistScreen,
  toReaderBook,
  type FeatureBook,
  type MFeatureKey,
} from './MobileFeatureScreens';
import { apiJson, apiPath, authenticatedFetch, responseError } from '../utils/apiClient';
import { disableNativePush, syncNativePush } from '../utils/nativePush';
import { dualCents, formatDualMoney } from '../utils/pricing';
import './mobile.css';

type MArticle = {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  body: string;
  status: 'DRAFT' | 'PUBLISHED';
  createdAt: string;
  author: { id: string; name: string; following?: boolean };
  likeCount: number;
  commentCount: number;
  liked: boolean;
  mine: boolean;
  locked?: boolean;
  lockReason?: 'subscription' | 'purchase' | null;
  priceCents?: number;
  priceInrCents?: number;
  currency?: string;
};
type MWriter = { id: string; name: string; postCount: number; followerCount: number; following: boolean };
type MComment = { id: string; body: string; createdAt: string; author: { id: string; name: string }; mine: boolean };
type MBook = {
  id: string;
  title: string;
  author: string;
  genre: string;
  description: string | null;
  tagline: string | null;
  priceCents: number;
  priceInrCents: number;
  audiobookPriceCents: number | null;
  audiobookPriceInrCents: number | null;
  currency: string;
  files: { id: string; format: string }[];
};
type MConversation = {
  id: string;
  name: string;
  following: boolean;
  unreadCount: number;
  lastMessage: { body: string; createdAt: string; mine: boolean } | null;
};
type MMessage = { id: string; body: string; createdAt: string; mine: boolean };
type MPodcast = {
  id: string;
  title: string;
  description: string;
  ownerName: string;
  mine: boolean;
  episodeCount: number;
  createdAt: string;
  updatedAt: string;
};
type MPodcastEpisode = {
  id: string;
  title: string;
  description: string;
  kind: 'AUDIO' | 'VIDEO';
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  streamUrl: string;
};
type MPodcastDetail = MPodcast & { episodes: MPodcastEpisode[] };
type MNote = {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  authors: string[];
  bookId?: string | null;
  bookTitle?: string | null;
  updatedAt: string;
};
type MBoard = {
  id: string;
  title: string;
  elementCount: number;
  shared: boolean;
  isOwner?: boolean;
  createdAt: string;
  updatedAt: string;
};
type MProfile = {
  id: string;
  email: string;
  role: string;
  profile: { name: string | null; bio: string | null; avatarUrl: string | null } | null;
};
type MActivity = {
  posts: MArticle[];
  liked: MArticle[];
  comments: { id: string; kind: 'ARTICLE' | 'BOOK'; body: string; createdAt: string; article?: { id: string; title: string }; bookId?: string }[];
  followers: number;
  following: number;
};

type AccountSearchResult = {
  query: string;
  books: { id: string; title: string; author: string; genre: string; access: 'owned' | 'rental' }[];
  passages: { id: string; kind: 'HIGHLIGHT' | 'QUOTE'; bookId: string; bookTitle: string; chapter: string; text: string }[];
  notes: MNote[];
};

type NarrationStatus = { status?: string; ready: boolean; configured?: boolean; error?: string | null };
type MTab = 'home' | 'listen' | 'library' | 'chat' | 'activity' | 'search' | 'podcasts' | 'notepad' | 'more';
type MoreKey = MFeatureKey | 'store' | 'home' | 'notepad' | 'whiteboards';
type MoreEntry = { key: MoreKey; title: string; detail: string; icon: IconName };
const MORE_GROUPS: { label: string; pages: MoreEntry[] }[] = [
  {
    label: 'Read and listen',
    pages: [
      { key: 'store', title: 'Store and reader', detail: 'Browse books and read them in the native reader.', icon: 'store' },
      { key: 'shelf', title: 'My shelf', detail: 'Books you own or rent, ready to read.', icon: 'shelf' },
      { key: 'wishlist', title: 'Read-list', detail: 'Books you saved to read later.', icon: 'heart' },
      { key: 'dictionary', title: 'Dictionary', detail: 'Look up words and read the meaning.', icon: 'book' },
      { key: 'home', title: 'Community feed', detail: 'Read posts, write and chat.', icon: 'home' },
    ],
  },
  {
    label: 'Write and create',
    pages: [
      { key: 'studio', title: 'Book Studio', detail: 'Write a book and send it for review.', icon: 'pen' },
      { key: 'notepad', title: 'Notepad', detail: 'Notes, note reader and whiteboard scribbles.', icon: 'quote' },
      { key: 'whiteboards', title: 'Whiteboards', detail: 'Draw, save and share boards with your finger.', icon: 'board' },
      { key: 'highlights', title: 'Highlights', detail: 'Passages you marked while reading.', icon: 'quote' },
      { key: 'quotes', title: 'Saved quotes', detail: 'Quotes you kept from books.', icon: 'bookmark' },
      { key: 'goals', title: 'Reading goals', detail: 'Set a target and log reading sessions.', icon: 'target' },
      { key: 'stats', title: 'Reading stats', detail: 'See your reading time, pages and streaks.', icon: 'target' },
      { key: 'requests', title: 'Book requests', detail: 'Ask for a book you want to read.', icon: 'list' },
    ],
  },
  {
    label: 'Account',
    pages: [
      { key: 'membership', title: 'Membership', detail: 'See plans and your active rentals.', icon: 'sparkle' },
      { key: 'notifications', title: 'Notifications', detail: 'Comments, follows, report results, refunds and payouts.', icon: 'bell' },
      { key: 'profile', title: 'Profile', detail: 'Name, bio and avatar.', icon: 'user' },
      { key: 'settings', title: 'Settings', detail: 'Dark mode, reminders, payouts, 2FA and account security.', icon: 'settings' },
      { key: 'admin', title: 'Admin dashboard', detail: 'Sales, memberships, AI token use and open queues.', icon: 'list' },
    ],
  },
];
type ComposeFormat = 'One-liner' | 'Two-liner' | 'Paragraph' | 'Article';
type ActivityTab = 'posts' | 'liked' | 'comments';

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
const AVATAR_TINTS = ['#f4c7a1', '#b8d4c2', '#c9c3e6', '#f2b8b5', '#b9d6e8', '#e8d59d'];
const COMPOSE_FORMATS: { id: ComposeFormat; label: string; max: number }[] = [
  { id: 'One-liner', label: 'One-liner', max: 180 },
  { id: 'Two-liner', label: 'Two-liner', max: 320 },
  { id: 'Paragraph', label: 'Paragraph', max: 1400 },
  { id: 'Article', label: 'Article', max: 200000 },
];
const NAV_ITEMS: { id: MTab; label: string; icon: 'home' | 'library' | 'message' | 'headphones' }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'library', label: 'Library', icon: 'library' },
  { id: 'chat', label: 'Chat', icon: 'message' },
  { id: 'listen', label: 'Listen', icon: 'headphones' },
];
const BODY_IMAGE_PATTERN = /!\[([^\]]*)\]\(((?:https?:\/\/[^\s)]+|data:image\/(?:png|jpeg|gif|webp|avif);base64,[\da-z+/]+=*))\)/i;
const LINK_PATTERN = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]+)/g;

function errorText(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

type MobileAuthCallback = { accessToken?: string; refreshToken?: string; googleError?: string };

function parseMobileAuthCallback(url: string): MobileAuthCallback {
  try {
    const parsed = new URL(url);
    const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    return {
      accessToken: hash.get('accessToken') || parsed.searchParams.get('accessToken') || undefined,
      refreshToken: hash.get('refreshToken') || parsed.searchParams.get('refreshToken') || undefined,
      googleError: parsed.searchParams.get('google_error') || hash.get('google_error') || undefined,
    };
  } catch {
    return {};
  }
}

function googleAuthMessage(code: string) {
  if (code === 'access_denied') return 'Google sign-in was cancelled.';
  if (code === 'account_blocked') return 'This account is blocked. Please contact support.';
  if (code === 'not_configured') return 'Google sign-in is not set up yet. Use email to sign in.';
  return 'Could not sign in with Google. Please try again.';
}

function initial(name: string) {
  return (name.trim().charAt(0) || 'R').toUpperCase();
}

function avatarTint(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_TINTS[hash % AVATAR_TINTS.length];
}

function postDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  return date.toLocaleDateString(undefined, date.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

function extractBodyImage(body: string) {
  const match = BODY_IMAGE_PATTERN.exec(body);
  return match ? { alt: match[1] || 'Post image', url: match[2] } : null;
}

function displayText(body: string) {
  return body
    .replace(BODY_IMAGE_PATTERN, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/^:::[^\n]*$/gm, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function excerptText(body: string, max = 110) {
  const text = displayText(body);
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

function noteBoardIds(body: string) {
  const ids: string[] = [];
  const pattern = /^:::whiteboard\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*$/gim;
  let match = pattern.exec(body);
  while (match) {
    if (!ids.includes(match[1])) ids.push(match[1]);
    match = pattern.exec(body);
  }
  return ids;
}

function noteBodyText(body: string) {
  return body.replace(/^:::whiteboard\s+[0-9a-f-]{36}\s*\n:::\s*$/gim, ' ').replace(/\s+/g, ' ').trim();
}

function noteBodyWithoutBoards(body: string) {
  return body.replace(/^:::whiteboard\s+[0-9a-f-]{36}\s*\n:::\s*$/gim, '').trim();
}

function RichText({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  LINK_PATTERN.lastIndex = 0;
  while ((match = LINK_PATTERN.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const label = match[1] ?? match[3];
    const url = match[2] ?? match[3];
    nodes.push(<a key={`${match.index}-${url}`} className="m-link" href={url} target="_blank" rel="noreferrer">{label}</a>);
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}

function toMobileBook(book: MBook, index: number): Book {
  const [cover, accent] = COVER_STYLES[index % COVER_STYLES.length];
  const formats = book.files.map((file) => file.format);
  const prices = dualCents(book.priceCents, book.priceInrCents, book.currency);
  const audioPrices = book.audiobookPriceCents === null && book.audiobookPriceInrCents === null
    ? null
    : dualCents(book.audiobookPriceCents ?? 0, book.audiobookPriceInrCents, book.currency);
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    genre: book.genre,
    description: book.description || book.tagline || 'More details coming soon.',
    tagline: book.tagline || `Discover ${book.title}.`,
    rating: 0,
    ratingCount: 0,
    readTime: formats.length ? `${formats.join(' / ')} edition` : 'New title',
    wordCount: 0,
    price: prices.USD / 100,
    priceInr: prices.INR / 100,
    currency: 'USD',
    audiobookPrice: audioPrices === null ? null : audioPrices.USD / 100,
    audiobookPriceInr: audioPrices === null ? null : audioPrices.INR / 100,
    formats,
    uploaded: true,
    cover,
    accent,
  };
}

function PostCard({
  article,
  onLike,
  onOpen,
  onFollow,
  onDismiss,
  onMenu,
  onShare,
}: {
  article: MArticle;
  onLike: (article: MArticle) => void;
  onOpen: (article: MArticle) => void;
  onFollow: (authorId: string, name: string) => void;
  onDismiss: (id: string) => void;
  onMenu: (article: MArticle) => void;
  onShare: (article: MArticle) => void;
}) {
  const isArticle = article.category.toLowerCase() === 'article';
  const image = extractBodyImage(article.body);
  const bodyText = displayText(article.body);
  const limit = isArticle ? 200 : 260;
  const truncated = bodyText.length > limit;
  const shown = truncated ? `${bodyText.slice(0, limit).trimEnd()}…` : bodyText;
  return (
    <article className="m-post">
      {(article.liked || article.likeCount > 0) && (
        <div className="m-liked-line">
          <Icon name="heart" size={14} filled />
          {article.liked ? 'You liked' : `${article.likeCount} ${article.likeCount === 1 ? 'reader' : 'readers'} liked`}
        </div>
      )}
      <div className="m-author-row">
        <button type="button" className="m-post-avatar" style={{ background: avatarTint(article.author.name) }} onClick={() => onOpen(article)} aria-label={article.author.name}>
          {initial(article.author.name)}
        </button>
        <div className="m-author-copy">
          <strong>{article.author.name}</strong>
          <span>
            {postDate(article.createdAt)}
            {article.mine ? <em> · Your post</em> : article.author.following ? <em> · Following</em> : <><em> · </em><button type="button" className="m-follow-link" onClick={() => onFollow(article.author.id, article.author.name)}>Subscribe</button></>}
          </span>
        </div>
        <button type="button" className="m-icon-button m-more" aria-label="More options" onClick={() => onMenu(article)}>···</button>
        <button type="button" className="m-icon-button" aria-label="Hide post" onClick={() => onDismiss(article.id)}><Icon name="close" size={19} /></button>
      </div>
      {isArticle && article.title && <h2 className="m-post-title"><button type="button" onClick={() => onOpen(article)}>{article.title}</button></h2>}
      {isArticle && article.subtitle && <p className="m-post-subtitle">{article.subtitle}</p>}
      {shown && <p className="m-post-text"><RichText text={shown} /></p>}
      {truncated && <button type="button" className="m-see-more" onClick={() => onOpen(article)}>See more</button>}
      {image && <button type="button" className="m-post-image-button" onClick={() => onOpen(article)}><img className="m-post-image" src={image.url} alt={image.alt} /></button>}
      <div className="m-post-actions">
        <button type="button" className={`m-action ${article.liked ? 'liked' : ''}`} onClick={() => onLike(article)} aria-label={article.liked ? 'Unlike' : 'Like'} aria-pressed={article.liked}>
          <Icon name="heart" size={21} filled={article.liked} /><span>{article.likeCount}</span>
        </button>
        <button type="button" className="m-action" onClick={() => onOpen(article)} aria-label="Comments">
          <Icon name="message" size={21} /><span>{article.commentCount}</span>
        </button>
        <button type="button" className="m-action" onClick={() => onShare(article)} aria-label="Share">
          <Icon name="share" size={21} />
        </button>
      </div>
    </article>
  );
}

function MobileLogin({ onAuthed, googleError = '', darkMode = false }: { onAuthed: () => void; googleError?: string; darkMode?: boolean }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const shownError = error || googleError;
  const startGoogle = () => {
    setError('');
    const query = new URLSearchParams({ client: 'mobile' });
    if (Capacitor.isNativePlatform()) {
      if (!import.meta.env.VITE_API_URL) {
        setError('Google sign-in needs an API URL. Rebuild the app with VITE_API_URL.');
        return;
      }
      setNotice('Finish sign-in in your browser, then return to the app.');
      void Browser.open({ url: apiPath(`/auth/google?${query.toString()}`) }).catch((cause: unknown) => {
        setNotice('');
        setError(errorText(cause, 'Could not open Google sign-in.'));
      });
      return;
    }
    const current = `${window.location.pathname}${window.location.search}`;
    window.location.assign(apiPath(`/auth/google?${new URLSearchParams({ returnTo: current.startsWith('/') ? current : '/' }).toString()}`));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const response = await fetch(apiPath(`/auth/${mode}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as {
        accessToken?: string; refreshToken?: string; twoFactorRequired?: boolean;
        challengeToken?: string; message?: string;
      };
      if (result.twoFactorRequired && result.challengeToken) {
        setChallengeToken(result.challengeToken);
        setCode('');
        setNotice('Enter the 6-digit code from your authenticator app or a backup code.');
        return;
      }
      if (!result.accessToken || !result.refreshToken) throw new Error('The server returned an invalid sign-in response.');
      window.sessionStorage.setItem('readsphere-access-token', result.accessToken);
      window.sessionStorage.setItem('readsphere-refresh-token', result.refreshToken);
      onAuthed();
    } catch (cause) {
      setError(errorText(cause, 'Could not sign in.'));
    } finally {
      setBusy(false);
    }
  };
  const verifyCode = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch(apiPath('/auth/2fa/verify'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken, code }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const tokens = await response.json() as { accessToken?: string; refreshToken?: string };
      if (!tokens.accessToken || !tokens.refreshToken) throw new Error('The server returned an invalid sign-in response.');
      window.sessionStorage.setItem('readsphere-access-token', tokens.accessToken);
      window.sessionStorage.setItem('readsphere-refresh-token', tokens.refreshToken);
      onAuthed();
    } catch (cause) {
      setError(errorText(cause, 'Could not verify the code.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`m-root m-login-screen${darkMode ? ' m-dark' : ''}`}>
      <div className="m-login-card">
        <div className="m-login-brand"><span className="brand-mark"><Icon name="book" size={28} /></span><span className="brand-name">readsphere<span>.</span></span></div>
        <h1>{mode === 'login' ? 'Welcome back.' : 'Join ReadSphere.'}</h1>
        <p>{mode === 'login' ? 'Sign in to read, write and follow writers you love.' : 'Create an account to read, write and follow writers.'}</p>
        {!challengeToken && <>
          <button type="button" className="m-google-button" onClick={startGoogle} disabled={busy}>
            <span aria-hidden="true">G</span> {mode === 'login' ? 'Continue with Google' : 'Sign up with Google'}
          </button>
          <div className="m-login-divider"><span>OR CONTINUE WITH EMAIL</span></div>
        </>}
        {challengeToken ? <form className="m-login-form" onSubmit={(event) => void verifyCode(event)}>
          {notice && <p role="status">{notice}</p>}
          <label>Authentication code<input inputMode="text" required autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456 or backup code" /></label>
          {shownError && <p className="m-error" role="alert">{shownError}</p>}
          <button type="submit" className="m-primary" disabled={busy}>{busy ? 'Please wait…' : 'Verify and sign in'}</button>
        </form> : <form className="m-login-form" onSubmit={(event) => void submit(event)}>
          <label>Email<input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
          <label>Password<input type="password" required minLength={10} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" /></label>
          {notice && <p role="status">{notice}</p>}
          {shownError && <p className="m-error" role="alert">{shownError}</p>}
          <button type="submit" className="m-primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
        </form>}
        {!challengeToken && <button type="button" className="m-text-button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>
          {mode === 'login' ? 'New to ReadSphere? Create an account' : 'Already have an account? Sign in'}
        </button>}
        {challengeToken && <button type="button" className="m-text-button" onClick={() => { setChallengeToken(''); setCode(''); setError(''); setNotice(''); }}>Use a different account</button>}
      </div>
    </div>
  );
}

export function MobileApp() {
  const [authed, setAuthed] = useState(() => Boolean(window.sessionStorage.getItem('readsphere-access-token')));
  const [darkMode, setDarkMode] = useState(() => window.localStorage.getItem('readsphere-theme') === 'dark');
  const [tab, setTab] = useState<MTab>('home');
  const [articles, setArticles] = useState<MArticle[]>([]);
  const [writers, setWriters] = useState<MWriter[]>([]);
  const [books, setBooks] = useState<MBook[]>([]);
  const [conversations, setConversations] = useState<MConversation[]>([]);
  const [profile, setProfile] = useState<MProfile | null>(null);
  const [activity, setActivity] = useState<MActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityTab, setActivityTab] = useState<ActivityTab>('posts');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [hiddenPosts, setHiddenPosts] = useState<Set<string>>(new Set());
  const [selectedArticle, setSelectedArticle] = useState<MArticle | null>(null);
  const [comments, setComments] = useState<MComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [commentPosting, setCommentPosting] = useState(false);
  const [menuArticle, setMenuArticle] = useState<MArticle | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeFormat, setComposeFormat] = useState<ComposeFormat>('One-liner');
  const [composeTitle, setComposeTitle] = useState('');
  const [composeSubtitle, setComposeSubtitle] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [chatUser, setChatUser] = useState<{ id: string; name: string } | null>(null);
  const [messages, setMessages] = useState<MMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messageDraft, setMessageDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [accountSearch, setAccountSearch] = useState<AccountSearchResult | null>(null);
  const [accountSearchLoading, setAccountSearchLoading] = useState(false);
  const [accountSearchError, setAccountSearchError] = useState('');
  const [selectedBook, setSelectedBook] = useState<MBook | null>(null);
  const [bookPreview, setBookPreview] = useState<{ bookId: string; loading?: boolean; error?: string; label?: string; text?: string } | null>(null);
  const [reportTarget, setReportTarget] = useState<{ targetType: 'ARTICLE' | 'COMMENT' | 'BOOK'; targetId: string; name: string } | null>(null);
  const [reportReason, setReportReason] = useState('spam');
  const [reportDetail, setReportDetail] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');
  const [readerBook, setReaderBook] = useState<MobileReaderBook | null>(null);
  const [podcasts, setPodcasts] = useState<MPodcast[]>([]);
  const [podcastsLoading, setPodcastsLoading] = useState(false);
  const [podcastsError, setPodcastsError] = useState('');
  const [podcastsTick, setPodcastsTick] = useState(0);
  const [podcastId, setPodcastId] = useState<string | null>(null);
  const [podcastDetail, setPodcastDetail] = useState<MPodcastDetail | null>(null);
  const [podcastDetailLoading, setPodcastDetailLoading] = useState(false);
  const [podcastDetailError, setPodcastDetailError] = useState('');
  const [podcastCreateOpen, setPodcastCreateOpen] = useState(false);
  const [podcastTitle, setPodcastTitle] = useState('');
  const [podcastDescription, setPodcastDescription] = useState('');
  const [podcastCreating, setPodcastCreating] = useState(false);
  const [podcastFormError, setPodcastFormError] = useState('');
  const [deletingPodcast, setDeletingPodcast] = useState(false);
  const [deletingEpisodeId, setDeletingEpisodeId] = useState('');
  const [episodeTitle, setEpisodeTitle] = useState('');
  const [episodeDescription, setEpisodeDescription] = useState('');
  const [episodeFile, setEpisodeFile] = useState<File | null>(null);
  const [episodeUploading, setEpisodeUploading] = useState(false);
  const [episodeError, setEpisodeError] = useState('');
  const episodeFileRef = useRef<HTMLInputElement>(null);
  const [notepadNotes, setNotepadNotes] = useState<MNote[]>([]);
  const [notepadScribbles, setNotepadScribbles] = useState<MBoard[]>([]);
  const [notepadLoading, setNotepadLoading] = useState(false);
  const [notepadError, setNotepadError] = useState('');
  const [notepadTick, setNotepadTick] = useState(0);
  const [notepadCreating, setNotepadCreating] = useState(false);
  const [noteDetail, setNoteDetail] = useState<MNote | null>(null);
  const [whiteboardId, setWhiteboardId] = useState<string | null>(null);
  const [feature, setFeature] = useState<MFeatureKey | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);
  const [savedBookIds, setSavedBookIds] = useState<string[]>(() => {
    const raw = window.localStorage.getItem('readsphere-wishlist');
    return raw ? raw.split(',').filter(Boolean) : [];
  });
  const [googleAuthError, setGoogleAuthError] = useState('');
  const webBase = (import.meta.env.VITE_WEB_URL || '').replace(/\/+$/, '');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const [narrationArticleId, setNarrationArticleId] = useState<string | null>(null);
  const [narrationLoadingId, setNarrationLoadingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const narrationRequestRef = useRef(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2800);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    narrationRequestRef.current += 1;
    if (audioRef.current) audioRef.current.pause();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    if (!authed) return;
    let active = true;
    apiJson<{ shelf: string[]; wishlist: string[]; bookmark: string[] }>('/me/book-lists').then(async (remote) => {
      if (!active) return;
      const raw = window.localStorage.getItem('readsphere-wishlist');
      const local = raw ? raw.split(',').filter(Boolean) : [];
      const missing = local.filter((id) => !remote.wishlist.includes(id));
      const results = await Promise.all(missing.map((bookId) => apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'WISHLIST', bookId }) }).then(() => true).catch(() => false)));
      if (!active) return;
      setSavedBookIds((current) => [...new Set([...remote.wishlist, ...local, ...current])]);
      if (results.every(Boolean)) window.localStorage.removeItem('readsphere-wishlist');
    }).catch(() => undefined);
    return () => { active = false; };
  }, [authed]);

  const loadAll = useCallback(async () => {
    if (!window.sessionStorage.getItem('readsphere-access-token')) {
      setAuthed(false);
      return;
    }
    setLoading(true);
    try {
      const [articleList, writerList, bookList, profileData, conversationList] = await Promise.all([
        apiJson<MArticle[]>('/space/articles'),
        apiJson<MWriter[]>('/space/authors'),
        apiJson<MBook[]>('/books?take=100'),
        apiJson<MProfile>('/me/profile'),
        apiJson<MConversation[]>('/chat/conversations').catch(() => [] as MConversation[]),
      ]);
      setArticles(articleList);
      setWriters(writerList);
      setBooks(bookList);
      setProfile(profileData);
      setConversations(conversationList);
      setLoadError('');
    } catch (cause) {
      if (!window.sessionStorage.getItem('readsphere-access-token')) {
        setAuthed(false);
        return;
      }
      setLoadError(errorText(cause, 'Could not load your feed.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authed) void loadAll();
  }, [authed, loadAll]);

  useEffect(() => {
    if (!authed) return;
    void syncNativePush().catch(() => undefined);
  }, [authed]);

  useEffect(() => {
    window.localStorage.setItem('readsphere-theme', darkMode ? 'dark' : 'light');
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light';
  }, [darkMode]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || (!readerBook && !feature && !whiteboardId)) return;
    let active = true;
    let listener: PluginListenerHandle | undefined;
    void CapacitorApp.addListener('backButton', () => {
      if (readerBook) setReaderBook(null);
      else if (whiteboardId) closeBoard();
      else setFeature(null);
    }).then((handle) => {
      listener = handle;
      if (!active) void handle.remove();
    });
    return () => {
      active = false;
      if (listener) void listener.remove();
    };
  }, [readerBook, feature, whiteboardId]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let listener: PluginListenerHandle | undefined;
    const handleUrl = (url: string) => {
      const callback = parseMobileAuthCallback(url);
      void Browser.close().catch(() => undefined);
      if (callback.accessToken && callback.refreshToken) {
        window.sessionStorage.setItem('readsphere-access-token', callback.accessToken);
        window.sessionStorage.setItem('readsphere-refresh-token', callback.refreshToken);
        setGoogleAuthError('');
        setAuthed(true);
        return;
      }
      if (callback.googleError) {
        setGoogleAuthError(googleAuthMessage(callback.googleError));
        setAuthed(false);
      }
    };
    void CapacitorApp.addListener('appUrlOpen', (event) => handleUrl(event.url)).then((handle) => {
      listener = handle;
      if (!active) void handle.remove();
    });
    void CapacitorApp.getLaunchUrl().then((launch) => {
      if (active && launch?.url) handleUrl(launch.url);
    }).catch(() => undefined);
    return () => {
      active = false;
      if (listener) void listener.remove();
    };
  }, []);

  const openExternalUrl = (url: string) => {
    if (Capacitor.isNativePlatform()) {
      void Browser.open({ url }).catch(() => showToast('Could not open the page.'));
      return;
    }
    window.open(url, '_blank', 'noopener');
  };

  const openWebPath = (path: string) => {
    if (!webBase) {
      showToast('Open the ReadSphere website to continue.');
      return;
    }
    openExternalUrl(`${webBase}${path}`);
  };

  const openWebBook = (bookId: string) => openWebPath(`/book/${encodeURIComponent(bookId)}`);

  const openReaderById = async (bookId: string) => {
    try {
      const book = await apiJson<FeatureBook>(`/books/${encodeURIComponent(bookId)}`);
      setReaderBook(toReaderBook(book));
    } catch (cause) {
      showToast(errorText(cause, 'Could not open this book.'));
    }
  };

  useEffect(() => {
    if (!authed) {
      setUnreadNotifications(0);
      return;
    }
    let active = true;
    apiJson<{ unreadCount: number }>('/me/notifications')
      .then((result) => { if (active) setUnreadNotifications(result.unreadCount); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [authed, tab, feature]);

  const openNotificationLink = (link: string) => {
    if (link === '/space') { setFeature(null); selectTab('home'); return; }
    if (link.startsWith('/book/')) {
      const bookId = link.slice('/book/'.length);
      if (bookId) { setFeature(null); void openReaderById(bookId); return; }
    }
    if (link === '/studio') { setFeature('studio'); return; }
    if (link === '/profile') { setFeature('profile'); return; }
    if (link === '/support') { setFeature(null); openWebPath('/support'); return; }
    setFeature(null);
  };

  const openMoreEntry = (key: MoreKey) => {
    if (key === 'store') { closePodcast(); selectTab('library'); return; }
    if (key === 'home') { closePodcast(); selectTab('home'); return; }
    if (key === 'notepad' || key === 'whiteboards') { closePodcast(); setWhiteboardId(null); setNoteDetail(null); selectTab('notepad'); return; }
    setFeature(key);
  };

  const refreshConversations = useCallback(async () => {
    try {
      setConversations(await apiJson<MConversation[]>('/chat/conversations'));
    } catch {
      // The list keeps its last state if refresh fails.
    }
  }, []);

  useEffect(() => {
    if (!authed || tab !== 'activity') return;
    let active = true;
    setActivityLoading(true);
    apiJson<MActivity>('/space/me/activity')
      .then((data) => { if (active) setActivity(data); })
      .catch((cause: unknown) => { if (active) showToast(errorText(cause, 'Could not load activity.')); })
      .finally(() => { if (active) setActivityLoading(false); });
    return () => { active = false; };
  }, [authed, tab, showToast]);

  useEffect(() => {
    if (!authed || tab !== 'podcasts') return;
    let active = true;
    setPodcastsLoading(true);
    setPodcastsError('');
    apiJson<MPodcast[]>('/podcasts')
      .then((list) => { if (active) setPodcasts(list); })
      .catch((cause: unknown) => { if (active) setPodcastsError(errorText(cause, 'Could not load podcasts.')); })
      .finally(() => { if (active) setPodcastsLoading(false); });
    return () => { active = false; };
  }, [authed, tab, podcastsTick]);

  useEffect(() => {
    if (!authed || tab !== 'notepad') return;
    let active = true;
    setNotepadLoading(true);
    setNotepadError('');
    Promise.all([apiJson<MNote[]>('/me/notes'), apiJson<MBoard[]>('/me/whiteboards')])
      .then(([notes, boards]) => {
        if (!active) return;
        setNotepadNotes(notes);
        setNotepadScribbles(boards);
      })
      .catch((cause: unknown) => { if (active) setNotepadError(errorText(cause, 'Could not load your notepad.')); })
      .finally(() => { if (active) setNotepadLoading(false); });
    return () => { active = false; };
  }, [authed, tab, notepadTick]);

  const selectedId = selectedArticle?.id;
  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setCommentsLoading(true);
    apiJson<MComment[]>(`/space/articles/${encodeURIComponent(selectedId)}/comments`)
      .then((list) => { if (active) setComments(list); })
      .catch((cause: unknown) => { if (active) showToast(errorText(cause, 'Could not load comments.')); })
      .finally(() => { if (active) setCommentsLoading(false); });
    return () => { active = false; };
  }, [selectedId, showToast]);

  const chatUserId = chatUser?.id;
  useEffect(() => {
    if (!chatUserId) return;
    let active = true;
    const load = async (showLoading: boolean) => {
      if (showLoading) setMessagesLoading(true);
      try {
        const data = await apiJson<{ user: { id: string; name: string }; messages: MMessage[] }>(`/chat/messages/${encodeURIComponent(chatUserId)}`);
        if (active) setMessages(data.messages);
      } catch (cause) {
        if (active && showLoading) showToast(errorText(cause, 'Could not load messages.'));
      } finally {
        if (active && showLoading) setMessagesLoading(false);
      }
    };
    void load(true);
    const timer = window.setInterval(() => { void load(false); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [chatUserId, showToast]);

  useEffect(() => {
    if (chatUser) chatEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, chatUser]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab, selectedId, chatUserId]);

  const published = useMemo(() => articles.filter((article) => article.status === 'PUBLISHED' && !hiddenPosts.has(article.id)), [articles, hiddenPosts]);
  const feed = published;
  const totalUnread = conversations.reduce((total, item) => total + item.unreadCount, 0);
  const displayName = profile?.profile?.name?.trim() || profile?.email?.split('@')[0] || 'Reader';
  const isAdmin = profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN';
  const query = searchQuery.trim().toLowerCase();
  const writerResults = query ? writers.filter((writer) => writer.name.toLowerCase().includes(query)) : [];
  const postResults = query ? published.filter((article) => [article.title, article.subtitle, article.body, article.author.name].some((value) => value.toLowerCase().includes(query))) : [];
  const bookResults = query ? books.filter((book) => [book.title, book.author, book.genre, book.description, book.tagline].filter(Boolean).some((value) => String(value).toLowerCase().includes(query))) : books;
  useEffect(() => {
    if (!authed || !query) {
      setAccountSearch(null);
      setAccountSearchLoading(false);
      setAccountSearchError('');
      return;
    }
    let active = true;
    setAccountSearchLoading(true);
    setAccountSearchError('');
    const timer = window.setTimeout(() => {
      apiJson<AccountSearchResult>(`/me/search?q=${encodeURIComponent(query)}`)
        .then((result) => { if (active) setAccountSearch(result); })
        .catch((cause: unknown) => {
          if (active) setAccountSearchError(errorText(cause, 'Could not search your saved items.'));
        })
        .finally(() => { if (active) setAccountSearchLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [authed, query]);
  const composeMax = COMPOSE_FORMATS.find((item) => item.id === composeFormat)?.max ?? 180;
  const activityList = activityTab === 'posts' ? activity?.posts ?? [] : activity?.liked ?? [];

  const toggleFollow = async (authorId: string, name: string) => {
    try {
      const result = await apiJson<{ following: boolean; followerCount: number }>(`/space/authors/${encodeURIComponent(authorId)}/follow`, { method: 'POST' });
      setWriters((current) => current.map((writer) => writer.id === authorId ? { ...writer, following: result.following, followerCount: result.followerCount } : writer));
      setArticles((current) => current.map((article) => article.author.id === authorId ? { ...article, author: { ...article.author, following: result.following } } : article));
      setSelectedArticle((current) => current && current.author.id === authorId ? { ...current, author: { ...current.author, following: result.following } } : current);
      setMenuArticle((current) => current && current.author.id === authorId ? { ...current, author: { ...current.author, following: result.following } } : current);
      showToast(result.following ? `You now follow ${name}.` : `You stopped following ${name}.`);
    } catch (cause) {
      showToast(errorText(cause, 'Could not update the follow.'));
    }
  };

  const toggleLike = async (article: MArticle) => {
    try {
      const result = await apiJson<{ liked: boolean; likeCount: number }>(`/space/articles/${encodeURIComponent(article.id)}/like`, { method: 'POST' });
      const patch = (item: MArticle) => item.id === article.id ? { ...item, liked: result.liked, likeCount: result.likeCount } : item;
      setArticles((current) => current.map(patch));
      setSelectedArticle((current) => current && current.id === article.id ? { ...current, liked: result.liked, likeCount: result.likeCount } : current);
    } catch (cause) {
      showToast(errorText(cause, 'Could not update the like.'));
    }
  };

  const openArticle = (article: MArticle) => {
    setSelectedArticle(article);
    setComments([]);
    setCommentDraft('');
  };

  const openChat = (user: { id: string; name: string }) => {
    setChatUser(user);
    setMessages([]);
    setMessageDraft('');
  };

  const resetEpisodeForm = () => {
    setEpisodeTitle('');
    setEpisodeDescription('');
    setEpisodeFile(null);
    setEpisodeError('');
    if (episodeFileRef.current) episodeFileRef.current.value = '';
  };

  const closePodcast = () => {
    setPodcastId(null);
    setPodcastDetail(null);
    setPodcastDetailError('');
    setDeletingEpisodeId('');
    resetEpisodeForm();
  };

  const openPodcast = async (id: string) => {
    setPodcastId(id);
    setPodcastDetail(null);
    setPodcastDetailError('');
    resetEpisodeForm();
    setPodcastDetailLoading(true);
    try {
      setPodcastDetail(await apiJson<MPodcastDetail>(`/podcasts/${encodeURIComponent(id)}`));
    } catch (cause) {
      setPodcastDetailError(errorText(cause, 'Could not load this podcast.'));
    } finally {
      setPodcastDetailLoading(false);
    }
  };

  const openBoard = (id: string) => {
    setNoteDetail(null);
    setWhiteboardId(id);
  };

  const closeBoard = () => {
    setWhiteboardId(null);
    setNotepadTick((tick) => tick + 1);
  };

  const createScribble = async () => {
    setNotepadCreating(true);
    setNotepadError('');
    try {
      const created = await apiJson<MBoard>('/me/whiteboards', {
        method: 'POST',
        body: JSON.stringify({ title: 'Untitled board' }),
      });
      setNotepadScribbles((current) => [created, ...current]);
      openBoard(created.id);
    } catch (cause) {
      setNotepadError(errorText(cause, 'Could not create a scribble.'));
    } finally {
      setNotepadCreating(false);
    }
  };

  const deleteScribble = async (board: MBoard) => {
    const id = board.id;
    if (!window.confirm(`Delete “${board.title || 'Untitled board'}”? This cannot be undone.`)) return;
    try {
      await apiJson(`/me/whiteboards/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setNotepadScribbles((current) => current.filter((item) => item.id !== id));
      showToast('Scribble deleted.');
    } catch (cause) {
      showToast(errorText(cause, 'Could not delete this scribble.'));
    }
  };

  const createPodcast = async (event: FormEvent) => {
    event.preventDefault();
    if (!podcastTitle.trim()) {
      setPodcastFormError('Add a podcast title.');
      return;
    }
    setPodcastCreating(true);
    setPodcastFormError('');
    try {
      const created = await apiJson<MPodcastDetail>('/podcasts', {
        method: 'POST',
        body: JSON.stringify({ title: podcastTitle.trim(), description: podcastDescription.trim() }),
      });
      const summary: MPodcast = {
        id: created.id,
        title: created.title,
        description: created.description,
        ownerName: created.ownerName,
        mine: true,
        episodeCount: 0,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      };
      setPodcasts((current) => [summary, ...current]);
      setPodcastCreateOpen(false);
      setPodcastTitle('');
      setPodcastDescription('');
      setPodcastId(created.id);
      setPodcastDetail(created);
      setPodcastDetailError('');
      showToast('Podcast created. Upload the first episode.');
    } catch (cause) {
      setPodcastFormError(errorText(cause, 'Could not create the podcast.'));
    } finally {
      setPodcastCreating(false);
    }
  };

  const uploadEpisode = async (event: FormEvent) => {
    event.preventDefault();
    if (!podcastDetail) return;
    if (!episodeTitle.trim()) {
      setEpisodeError('Add an episode title.');
      return;
    }
    if (!episodeFile) {
      setEpisodeError('Choose an audio or video file (up to 25 MB).');
      return;
    }
    setEpisodeUploading(true);
    setEpisodeError('');
    try {
      const form = new FormData();
      form.append('title', episodeTitle.trim());
      form.append('description', episodeDescription.trim());
      form.append('file', episodeFile);
      const response = await authenticatedFetch(`/podcasts/${encodeURIComponent(podcastDetail.id)}/episodes`, {
        method: 'POST',
        body: form,
      });
      if (!response.ok) throw new Error(await responseError(response));
      const episode = await response.json() as MPodcastEpisode;
      setPodcastDetail((current) => current && current.id === podcastDetail.id
        ? { ...current, episodeCount: current.episodeCount + 1, episodes: [episode, ...current.episodes] }
        : current);
      setPodcasts((current) => current.map((item) => item.id === podcastDetail.id ? { ...item, episodeCount: item.episodeCount + 1 } : item));
      resetEpisodeForm();
      showToast(`Episode uploaded as ${episode.kind === 'AUDIO' ? 'audio' : 'video'}.`);
    } catch (cause) {
      setEpisodeError(errorText(cause, 'Could not upload the episode.'));
    } finally {
      setEpisodeUploading(false);
    }
  };

  const deletePodcast = async (podcast: MPodcastDetail) => {
    if (!window.confirm(`Delete "${podcast.title}" and all of its episodes? This cannot be undone.`)) return;
    setDeletingPodcast(true);
    try {
      await apiJson(`/podcasts/${encodeURIComponent(podcast.id)}`, { method: 'DELETE' });
      setPodcasts((current) => current.filter((item) => item.id !== podcast.id));
      closePodcast();
      showToast('Podcast deleted.');
    } catch (cause) {
      showToast(errorText(cause, 'Could not delete the podcast.'));
    } finally {
      setDeletingPodcast(false);
    }
  };

  const deleteEpisode = async (episode: MPodcastEpisode) => {
    if (!podcastDetail) return;
    if (!window.confirm(`Delete the episode "${episode.title}"? This cannot be undone.`)) return;
    setDeletingEpisodeId(episode.id);
    try {
      await apiJson(`/podcasts/${encodeURIComponent(podcastDetail.id)}/episodes/${encodeURIComponent(episode.id)}`, { method: 'DELETE' });
      setPodcastDetail((current) => current && current.id === podcastDetail.id
        ? { ...current, episodeCount: Math.max(0, current.episodeCount - 1), episodes: current.episodes.filter((item) => item.id !== episode.id) }
        : current);
      setPodcasts((current) => current.map((item) => item.id === podcastDetail.id ? { ...item, episodeCount: Math.max(0, item.episodeCount - 1) } : item));
      showToast('Episode deleted.');
    } catch (cause) {
      showToast(errorText(cause, 'Could not delete the episode.'));
    } finally {
      setDeletingEpisodeId('');
    }
  };

  const shareArticle = async (article: MArticle) => {
    const isArticle = article.category.toLowerCase() === 'article';
    const text = isArticle && article.title ? article.title : excerptText(article.body, 140);
    const origin = window.location.origin;
    const url = /^https?:/i.test(origin) ? `${origin}/space` : '';
    try {
      if (navigator.share) {
        await navigator.share({ title: article.title || 'ReadSphere', text: `${text} — ${article.author.name} on ReadSphere`, ...(url ? { url } : {}) });
        return;
      }
      await navigator.clipboard.writeText(`${text}${url ? `\n${url}` : ''}`);
      showToast('Copied to share.');
    } catch {
      // The share sheet was closed.
    }
  };

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedArticle || !commentDraft.trim()) return;
    setCommentPosting(true);
    try {
      const created = await apiJson<MComment>(`/space/articles/${encodeURIComponent(selectedArticle.id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentDraft.trim() }),
      });
      setComments((current) => [...current, created]);
      setCommentDraft('');
      const id = selectedArticle.id;
      setArticles((current) => current.map((article) => article.id === id ? { ...article, commentCount: article.commentCount + 1 } : article));
      setSelectedArticle((current) => current && current.id === id ? { ...current, commentCount: current.commentCount + 1 } : current);
    } catch (cause) {
      showToast(errorText(cause, 'Could not post your comment.'));
    } finally {
      setCommentPosting(false);
    }
  };

  const submitPost = async (event: FormEvent) => {
    event.preventDefault();
    if (!composeBody.trim() || posting) return;
    setPosting(true);
    try {
      const payload: Record<string, unknown> = { body: composeBody.trim(), category: composeFormat, status: 'PUBLISHED' };
      if (composeFormat === 'Article') {
        payload.title = composeTitle.trim();
        payload.subtitle = composeSubtitle.trim();
      }
      const created = await apiJson<MArticle>('/space/articles', { method: 'POST', body: JSON.stringify(payload) });
      setArticles((current) => [created, ...current.filter((article) => article.id !== created.id)]);
      setComposeOpen(false);
      setComposeFormat('One-liner');
      setComposeTitle('');
      setComposeSubtitle('');
      setComposeBody('');
      setTab('home');
      showToast('Your post is live.');
    } catch (cause) {
      showToast(errorText(cause, 'Could not publish your post.'));
    } finally {
      setPosting(false);
    }
  };

  const deleteArticle = async (article: MArticle) => {
    if (!window.confirm('Delete this post? Its comments will be removed too.')) return;
    try {
      await apiJson(`/space/articles/${encodeURIComponent(article.id)}`, { method: 'DELETE' });
      setArticles((current) => current.filter((item) => item.id !== article.id));
      setSelectedArticle((current) => current && current.id === article.id ? null : current);
      setMenuArticle(null);
      showToast('Post deleted.');
    } catch (cause) {
      showToast(errorText(cause, 'Could not delete the post.'));
    }
  };

  const deleteComment = async (comment: MComment) => {
    if (!selectedArticle) return;
    if (!window.confirm(comment.mine ? 'Delete your comment?' : 'Delete this comment?')) return;
    try {
      await apiJson(`/space/articles/${encodeURIComponent(selectedArticle.id)}/comments/${encodeURIComponent(comment.id)}`, { method: 'DELETE' });
      setComments((current) => current.filter((item) => item.id !== comment.id));
      const id = selectedArticle.id;
      setArticles((current) => current.map((article) => article.id === id ? { ...article, commentCount: Math.max(0, article.commentCount - 1) } : article));
      setSelectedArticle((current) => current && current.id === id ? { ...current, commentCount: Math.max(0, current.commentCount - 1) } : current);
      showToast('Comment deleted.');
    } catch (cause) {
      showToast(errorText(cause, 'Could not delete the comment.'));
    }
  };

  const deleteProfile = async (authorId: string, name: string) => {
    if (!window.confirm(`Delete ${name}'s profile and all of their posts, comments and activity? This cannot be undone.`)) return;
    try {
      await apiJson(`/admin/users/${encodeURIComponent(authorId)}`, { method: 'DELETE' });
      setArticles((current) => current.filter((item) => item.author.id !== authorId));
      setWriters((current) => current.filter((writer) => writer.id !== authorId));
      setConversations((current) => current.filter((item) => item.id !== authorId));
      setComments((current) => current.filter((comment) => comment.author.id !== authorId));
      setSelectedArticle((current) => current && current.author.id === authorId ? null : current);
      setMenuArticle((current) => current && current.author.id === authorId ? null : current);
      if (chatUser?.id === authorId) {
        setChatUser(null);
        setMessages([]);
      }
      showToast(`${name}'s profile was deleted.`);
    } catch (cause) {
      showToast(errorText(cause, 'Could not delete this profile.'));
    }
  };

  const stopListening = useCallback(() => {
    narrationRequestRef.current += 1;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setNarrationArticleId(null);
    setNarrationLoadingId(null);
  }, []);

  const toggleListen = async (article: MArticle) => {
    if (narrationArticleId === article.id) {
      stopListening();
      return;
    }
    stopListening();
    const requestId = narrationRequestRef.current;
    setNarrationLoadingId(article.id);
    try {
      const status = await apiJson<NarrationStatus>(`/narration/articles/${encodeURIComponent(article.id)}`);
      if (narrationRequestRef.current !== requestId) return;
      if (status.ready) {
        const response = await authenticatedFetch(`/narration/articles/${encodeURIComponent(article.id)}/audio`);
        if (!response.ok) throw new Error(await responseError(response));
        const blob = await response.blob();
        if (narrationRequestRef.current !== requestId) return;
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => { if (audioRef.current === audio) stopListening(); };
        audio.onerror = () => { if (audioRef.current === audio) { stopListening(); showToast('Could not play the audio.'); } };
        await audio.play();
        if (narrationRequestRef.current !== requestId) { audio.pause(); return; }
        setNarrationArticleId(article.id);
        return;
      }
      const plain = displayText(article.body).replace(/\s+/g, ' ').trim();
      const heading = article.category.toLowerCase() === 'article' ? [article.title, article.subtitle].filter(Boolean).join('. ') : '';
      const text = [heading, plain].filter(Boolean).join('. ');
      if (!text) { showToast('This post has no text to read.'); return; }
      if (!('speechSynthesis' in window)) throw new Error('This device has no voice for reading.');
      const utterance = new SpeechSynthesisUtterance(text);
      const finish = () => setNarrationArticleId((current) => current === article.id ? null : current);
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
      setNarrationArticleId(article.id);
    } catch (cause) {
      showToast(errorText(cause, 'Could not start the audio.'));
    } finally {
      setNarrationLoadingId((current) => current === article.id ? null : current);
    }
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    if (!chatUser || !messageDraft.trim() || sending) return;
    setSending(true);
    try {
      const created = await apiJson<MMessage>('/chat/messages', {
        method: 'POST',
        body: JSON.stringify({ recipientId: chatUser.id, body: messageDraft.trim() }),
      });
      setMessages((current) => [...current, created]);
      setMessageDraft('');
      void refreshConversations();
    } catch (cause) {
      showToast(errorText(cause, 'Could not send your message.'));
    } finally {
      setSending(false);
    }
  };

  const signOut = async () => {
    stopListening();
    void disableNativePush();
    const refreshToken = window.sessionStorage.getItem('readsphere-refresh-token');
    window.sessionStorage.removeItem('readsphere-access-token');
    window.sessionStorage.removeItem('readsphere-refresh-token');
    setProfileOpen(false);
    setSelectedArticle(null);
    setChatUser(null);
    closePodcast();
    setWhiteboardId(null);
    setFeature(null);
    setReaderBook(null);
    setNotepadNotes([]);
    setNotepadScribbles([]);
    setNoteDetail(null);
    setPodcasts([]);
    setArticles([]);
    setWriters([]);
    setBooks([]);
    setConversations([]);
    setProfile(null);
    setActivity(null);
    setAuthed(false);
    if (refreshToken) {
      try {
        await fetch(apiPath('/auth/logout'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
      } catch {
        // The local session is already cleared.
      }
    }
  };

  const submitMobileReport = async (event: FormEvent) => {
    event.preventDefault();
    if (!reportTarget) return;
    setReportBusy(true);
    setReportError('');
    try {
      await apiJson('/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: reportTarget.targetType,
          targetId: reportTarget.targetId,
          reason: reportReason,
          detail: reportDetail.trim(),
        }),
      });
      setReportTarget(null);
      setReportDetail('');
      setReportReason('spam');
      showToast('Report sent to the moderators.');
    } catch (cause) {
      setReportError(errorText(cause, 'Could not send the report.'));
    } finally {
      setReportBusy(false);
    }
  };

  const loadBookPreview = async (book: MBook) => {
    setBookPreview({ bookId: book.id, loading: true });
    try {
      const result = await apiJson<{ label?: string; text: string }>(`/books/${encodeURIComponent(book.id)}/preview`);
      setBookPreview({ bookId: book.id, label: result.label ?? '', text: result.text });
    } catch (cause) {
      setBookPreview({ bookId: book.id, error: errorText(cause, 'Could not load the preview.') });
    }
  };

  const toggleSavedBook = async (id: string) => {
    const saved = savedBookIds.includes(id);
    setSavedBookIds((current) => saved ? current.filter((item) => item !== id) : [...current, id]);
    try {
      if (saved) await apiJson(`/me/book-lists/WISHLIST/${encodeURIComponent(id)}`, { method: 'DELETE' });
      else await apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'WISHLIST', bookId: id }) });
      showToast(saved ? 'Removed from your read-list.' : 'Added to your read-list.');
    } catch (cause) {
      setSavedBookIds((current) => saved ? [...new Set([...current, id])] : current.filter((item) => item !== id));
      showToast(errorText(cause, 'Could not update your read-list.'));
    }
  };

  const selectTab = (next: MTab) => {
    if (next !== 'listen') stopListening();
    setTab(next);
    if (next === 'chat') void refreshConversations();
  };

  const renderWriterRow = (writer: MWriter) => (
    <div className="m-person m-person-row" key={writer.id}>
      <button type="button" className="m-person-main" onClick={() => openChat({ id: writer.id, name: writer.name })}>
        <span className="m-post-avatar" style={{ background: avatarTint(writer.name) }}>{initial(writer.name)}</span>
        <span className="m-person-copy">
          <strong>{writer.name}</strong>
          <small>{writer.postCount} {writer.postCount === 1 ? 'post' : 'posts'} · {writer.followerCount} {writer.followerCount === 1 ? 'follower' : 'followers'}</small>
        </span>
      </button>
      <button type="button" className={`m-pill-button ${writer.following ? 'following' : ''}`} onClick={() => void toggleFollow(writer.id, writer.name)}>
        {writer.following ? 'Following' : 'Follow'}
      </button>
      {isAdmin && writer.id !== profile?.id && <button type="button" className="m-admin-delete" onClick={() => void deleteProfile(writer.id, writer.name)}>Delete profile</button>}
    </div>
  );

  const renderBookCard = (book: MBook) => {
    const index = books.findIndex((item) => item.id === book.id);
    const mapped = toMobileBook(book, Math.max(0, index));
    return (
      <button type="button" className="m-book-card" key={book.id} onClick={() => setSelectedBook(book)}>
        <BookCover book={mapped} />
        <strong>{book.title}</strong>
        <span>{book.author}</span>
        <small>{book.files.length ? book.files.map((file) => file.format).join(' · ') : 'Book'}</small>
      </button>
    );
  };

  if (!authed) return <MobileLogin onAuthed={() => setAuthed(true)} googleError={googleAuthError} darkMode={darkMode} />;

  const renderFeature = () => {
    if (!feature) return null;
    const onBack = () => setFeature(null);
    switch (feature) {
      case 'shelf':
        return <MobileShelfScreen onBack={onBack} onOpenBook={setReaderBook} onBrowse={() => { setFeature(null); selectTab('library'); }} />;
      case 'wishlist':
        return <MobileWishlistScreen onBack={onBack} books={books} savedIds={savedBookIds} onToggleSaved={toggleSavedBook} onOpenBook={setReaderBook} onBrowse={() => { setFeature(null); selectTab('library'); }} />;
      case 'dictionary':
        return <MobileDictionaryScreen onBack={onBack} onOpenExternal={openExternalUrl} />;
      case 'highlights':
        return <MobilePassagesScreen onBack={onBack} kind="HIGHLIGHT" onOpenBookById={(id) => void openReaderById(id)} />;
      case 'quotes':
        return <MobilePassagesScreen onBack={onBack} kind="QUOTE" onOpenBookById={(id) => void openReaderById(id)} />;
      case 'goals':
        return <MobileGoalsScreen onBack={onBack} />;
      case 'stats':
        return <MobileStatsScreen onBack={onBack} />;
      case 'admin':
        return <MobileAdminScreen onBack={onBack} />;
      case 'requests':
        return <MobileRequestsScreen onBack={onBack} />;
      case 'membership':
        return <MobileMembershipScreen onBack={onBack} onOpenBook={setReaderBook} onOpenWebPath={openWebPath} />;
      case 'profile':
        return <MobileProfileScreen onBack={onBack} onSaved={() => void loadAll()} />;
      case 'settings':
        return <MobileSettingsScreen onBack={onBack} onOpenExternal={openExternalUrl} darkMode={darkMode} onDarkModeChange={setDarkMode} />;
      case 'notifications':
        return <MobileNotificationsScreen onBack={onBack} onOpenLink={openNotificationLink} onUnreadChange={setUnreadNotifications} />;
      case 'studio':
        return <MobileStudioScreen onBack={onBack} onOpenBook={(id) => void openReaderById(id)} />;
      default:
        return null;
    }
  };

  const isDetail = Boolean(selectedArticle);
  const isPodcast = Boolean(podcastId) && !isDetail;
  const isThread = Boolean(chatUser) && !isDetail;
  const embeddedBoardIds = new Set(notepadNotes.flatMap((note) => noteBoardIds(note.body)));
  const visibleScribbles = notepadScribbles.filter((board) => !embeddedBoardIds.has(board.id));

  return (
    <div className={`m-root${darkMode ? ' m-dark' : ''}`}>
      {readerBook ? (
        <MobileReader
          book={readerBook}
          darkMode={darkMode}
          onClose={() => setReaderBook(null)}
          onOpenWeb={() => { const current = readerBook; setReaderBook(null); setSelectedBook(null); if (current) openWebBook(current.id); }}
        />
      ) : whiteboardId ? (
        <MobileWhiteboard boardId={whiteboardId} onClose={closeBoard} webBase={webBase} />
      ) : feature ? (
        renderFeature()
      ) : isDetail && selectedArticle ? (
        <div className="m-page">
          <header className="m-page-bar">
            <button type="button" className="m-back" onClick={() => setSelectedArticle(null)} aria-label="Back"><Icon name="arrow" size={22} /></button>
            <span>Post</span>
            <button type="button" className="m-icon-button m-more" onClick={() => setMenuArticle(selectedArticle)} aria-label="More options">···</button>
          </header>
          <main className="m-detail">
            <div className="m-author-row">
              <span className="m-post-avatar" style={{ background: avatarTint(selectedArticle.author.name) }}>{initial(selectedArticle.author.name)}</span>
              <div className="m-author-copy">
                <strong>{selectedArticle.author.name}</strong>
                <span>
                  {postDate(selectedArticle.createdAt)}
                  {selectedArticle.mine ? <em> · Your post</em> : selectedArticle.author.following ? <em> · Following</em> : <><em> · </em><button type="button" className="m-follow-link" onClick={() => void toggleFollow(selectedArticle.author.id, selectedArticle.author.name)}>Subscribe</button></>}
                </span>
              </div>
            </div>
            {selectedArticle.category.toLowerCase() === 'article' && selectedArticle.title && <h1 className="m-detail-title">{selectedArticle.title}</h1>}
            {selectedArticle.category.toLowerCase() === 'article' && selectedArticle.subtitle && <p className="m-detail-subtitle">{selectedArticle.subtitle}</p>}
            <div className="m-detail-body">{selectedArticle.body ? <MarkdownBody body={selectedArticle.body} /> : selectedArticle.locked && <p className="m-muted">There is no free preview for this article.</p>}</div>
            {selectedArticle.locked && <section className="m-paywall" aria-label="Paid content">
              <span className="m-paywall-badge">{selectedArticle.lockReason === 'subscription' ? '◫ Paid members only' : '▢ Firewall · Paid article'}</span>
              <h3>{selectedArticle.lockReason === 'subscription' ? 'This full article is for paid members.' : 'This article is locked.'}</h3>
              {selectedArticle.lockReason === 'subscription'
                ? <p>Join ReadSphere membership to read every members-only article.</p>
                : <><strong className="m-paywall-price">{formatDualMoney(selectedArticle.priceCents || 0, selectedArticle.priceInrCents, selectedArticle.currency)}</strong><p>Pay once in USD or INR to unlock the full article. You keep access after payment.</p></>}
              <small>{selectedArticle.lockReason === 'subscription' ? 'Open ReadSphere on the web to manage your membership.' : 'Open ReadSphere on the web to buy this article.'}</small>
            </section>}
            <div className="m-post-actions m-detail-actions">
              <button type="button" className={`m-action ${selectedArticle.liked ? 'liked' : ''}`} onClick={() => void toggleLike(selectedArticle)} aria-label={selectedArticle.liked ? 'Unlike' : 'Like'} aria-pressed={selectedArticle.liked}>
                <Icon name="heart" size={21} filled={selectedArticle.liked} /><span>{selectedArticle.likeCount}</span>
              </button>
              <button type="button" className="m-action" onClick={() => document.querySelector('.m-comment-form input') instanceof HTMLElement && document.querySelector<HTMLInputElement>('.m-comment-form input')?.focus()} aria-label="Comments">
                <Icon name="message" size={21} /><span>{selectedArticle.commentCount}</span>
              </button>
              <button type="button" className="m-action" onClick={() => void shareArticle(selectedArticle)} aria-label="Share">
                <Icon name="share" size={21} />
              </button>
            </div>
            {!selectedArticle.mine && (
              <div className="m-report-row">
                <button type="button" className="m-report-link" onClick={() => { setReportError(''); setReportTarget({ targetType: 'ARTICLE', targetId: selectedArticle.id, name: 'post' }); }}>Report post</button>
              </div>
            )}
            <section className="m-comments">
              <h3>{comments.length} {comments.length === 1 ? 'comment' : 'comments'}</h3>
              {commentsLoading ? <p className="m-muted">Loading comments…</p> : comments.length === 0 ? <p className="m-muted">No comments yet. Start the conversation.</p> : comments.map((comment) => (
                <div className="m-comment" key={comment.id}>
                  <span className="m-post-avatar m-small-avatar" style={{ background: avatarTint(comment.author.name) }}>{initial(comment.author.name)}</span>
                  <div>
                    <strong>{comment.author.name}</strong><span className="m-comment-time">{postDate(comment.createdAt)}</span>
                    <p>{comment.body}</p>
                    {(comment.mine || isAdmin) && <button type="button" className="m-comment-delete" onClick={() => void deleteComment(comment)}>Delete comment</button>}
                    {!comment.mine && <button type="button" className="m-comment-delete" onClick={() => { setReportError(''); setReportTarget({ targetType: 'COMMENT', targetId: comment.id, name: 'comment' }); }}>Report</button>}
                  </div>
                </div>
              ))}
              <form className="m-comment-form" onSubmit={(event) => void submitComment(event)}>
                <input value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} placeholder="Write a comment…" aria-label="Write a comment" />
                <button type="submit" className="m-primary m-small" disabled={!commentDraft.trim() || commentPosting}>{commentPosting ? 'Posting…' : 'Post'}</button>
              </form>
            </section>
          </main>
        </div>
      ) : isPodcast && podcastId ? (
        <div className="m-page">
          <header className="m-page-bar">
            <button type="button" className="m-back" onClick={closePodcast} aria-label="Back to podcasts"><Icon name="arrow" size={22} /></button>
            <span>Podcast</span>
            <span className="m-bar-spacer" />
          </header>
          <main className="m-section m-podcast-detail">
            {podcastDetailLoading && <p className="m-muted m-center">Loading podcast…</p>}
            {podcastDetailError && <div className="m-inline-error" role="alert">{podcastDetailError} <button type="button" onClick={() => void openPodcast(podcastId)}>Retry</button></div>}
            {podcastDetail && <>
              <div className="m-podcast-head">
                <span className="m-podcast-meta">{podcastDetail.ownerName} · {podcastDetail.episodeCount} {podcastDetail.episodeCount === 1 ? 'episode' : 'episodes'}</span>
                <h1>{podcastDetail.title}</h1>
                {podcastDetail.description && <p>{podcastDetail.description}</p>}
                {podcastDetail.mine && (
                  <button type="button" className="m-podcast-delete" disabled={deletingPodcast} onClick={() => void deletePodcast(podcastDetail)}>
                    {deletingPodcast ? 'Deleting…' : 'Delete podcast'}
                  </button>
                )}
              </div>
              {podcastDetail.mine && (
                <form className="m-podcast-upload" onSubmit={(event) => void uploadEpisode(event)}>
                  <span className="m-podcast-meta">UPLOAD AN EPISODE</span>
                  <input className="m-input" value={episodeTitle} onChange={(event) => setEpisodeTitle(event.target.value)} placeholder="Episode title" aria-label="Episode title" maxLength={160} />
                  <textarea className="m-textarea" value={episodeDescription} onChange={(event) => setEpisodeDescription(event.target.value)} placeholder="Short description (optional)" aria-label="Episode description" maxLength={2000} rows={3} />
                  <label className="m-podcast-file">Audio or video file
                    <input ref={episodeFileRef} type="file" accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/m4a,audio/ogg,audio/wav,audio/x-wav,audio/webm,video/mp4,video/webm,video/quicktime,video/ogg" onChange={(event) => setEpisodeFile(event.target.files?.[0] ?? null)} />
                    <small>MP3, M4A, OGG, WAV, WebM, MP4 or MOV · up to 25 MB{episodeFile ? ` · ${episodeFile.name}` : ''}</small>
                  </label>
                  {episodeError && <p className="m-error" role="alert">{episodeError}</p>}
                  <button type="submit" className="m-primary m-small" disabled={episodeUploading || !episodeTitle.trim() || !episodeFile}>{episodeUploading ? 'Uploading…' : 'Upload episode'}</button>
                </form>
              )}
              {podcastDetail.episodes.length === 0 ? (
                <div className="m-empty"><span className="m-empty-icon"><Icon name="headphones" size={22} /></span><h2>No episodes yet</h2><p>New episodes from this show will show up here.</p></div>
              ) : (
                <div className="m-podcast-episodes">
                  {podcastDetail.episodes.map((episode) => (
                    <article className="m-podcast-episode" key={episode.id}>
                      <div className="m-podcast-episode-head">
                        <span className="m-podcast-meta">{episode.kind === 'VIDEO' ? 'VIDEO EPISODE' : 'AUDIO EPISODE'} · {postDate(episode.createdAt)}</span>
                        {podcastDetail.mine && (
                          <button type="button" className="m-podcast-delete m-podcast-delete-small" disabled={deletingEpisodeId === episode.id} onClick={() => void deleteEpisode(episode)}>
                            {deletingEpisodeId === episode.id ? 'Deleting…' : 'Delete'}
                          </button>
                        )}
                      </div>
                      <h2>{episode.title}</h2>
                      {episode.description && <p>{episode.description}</p>}
                      {episode.kind === 'VIDEO'
                        ? <video className="m-podcast-video" controls playsInline preload="metadata" src={episode.streamUrl} />
                        : <audio className="m-podcast-audio" controls preload="metadata" src={episode.streamUrl} />}
                    </article>
                  ))}
                </div>
              )}
            </>}
          </main>
        </div>
      ) : isThread && chatUser ? (
        <div className="m-page m-chat-page">
          <header className="m-page-bar">
            <button type="button" className="m-back" onClick={() => setChatUser(null)} aria-label="Back to chats"><Icon name="arrow" size={22} /></button>
            <span className="m-chat-title">
              <span className="m-post-avatar m-mini-avatar" style={{ background: avatarTint(chatUser.name) }}>{initial(chatUser.name)}</span>
              {chatUser.name}
            </span>
            <span className="m-bar-spacer" />
          </header>
          <div className="m-thread">
            {messagesLoading ? <p className="m-muted m-center">Loading messages…</p> : messages.length === 0 ? <p className="m-muted m-center">Say hello to {chatUser.name}.</p> : messages.map((message) => (
              <div className={`m-bubble-row ${message.mine ? 'mine' : ''}`} key={message.id}>
                <span className="m-bubble">{message.body}</span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          <form className="m-thread-form" onSubmit={(event) => void sendMessage(event)}>
            <input value={messageDraft} onChange={(event) => setMessageDraft(event.target.value)} placeholder={`Message ${chatUser.name}…`} aria-label="Message" />
            <button type="submit" disabled={!messageDraft.trim() || sending} aria-label="Send"><Icon name="arrow" size={20} /></button>
          </form>
        </div>
      ) : (
        <div className="m-app">
          <header className="m-topbar">
            <button type="button" className="m-logo-button" onClick={() => selectTab('home')} aria-label="ReadSphere home">
              <span className="brand-mark"><Icon name="book" size={22} /></span>
              <span className="brand-name">readsphere<span>.</span></span>
            </button>
            <div className="m-top-actions">
              <button type="button" className={`m-top-icon ${tab === 'search' ? 'active' : ''}`} onClick={() => selectTab('search')} aria-label="Search">
                <Icon name="search" size={21} />
              </button>
              <button type="button" className={`m-top-icon ${feature === 'notifications' ? 'active' : ''}`} onClick={() => { closePodcast(); setFeature('notifications'); }} aria-label="Notifications">
                <Icon name="bell" size={21} />
                {unreadNotifications > 0 && <span className="m-top-dot" />}
              </button>
              <button type="button" className="m-top-icon" onClick={() => { closePodcast(); setFeature('settings'); }} aria-label="Open settings">
                <Icon name="settings" size={20} />
              </button>
              <button type="button" className="m-avatar-button" onClick={() => setProfileOpen(true)} aria-label="Open profile">
                {profile?.profile?.avatarUrl
                  ? <img className="m-header-avatar" src={profile.profile.avatarUrl} alt="" />
                  : <span className="m-header-avatar" style={{ background: avatarTint(displayName) }}>{initial(displayName)}</span>}
              </button>
            </div>
          </header>

          {tab === 'home' && (
            <div className="m-home">
              <StoriesRail onNotify={showToast} variant="mobile" />
              {loadError && <div className="m-inline-error" role="alert">{loadError} <button type="button" onClick={() => void loadAll()}>Retry</button></div>}
              {loading ? (
                <div className="m-skeleton" aria-label="Loading posts"><i /><i /><i /><i /><i /></div>
              ) : feed.length === 0 ? (
                <div className="m-empty">
                  <span className="m-empty-icon"><Icon name="pen" size={22} /></span>
                  <h2>It’s quiet here for now</h2>
                  <p>Write the first note and start the conversation.</p>
                  <button type="button" className="m-primary m-small" onClick={() => setComposeOpen(true)}>Write a note</button>
                </div>
              ) : (
                <div className="m-feed">
                  {feed.map((article) => (
                    <PostCard
                      key={article.id}
                      article={article}
                      onLike={(item) => void toggleLike(item)}
                      onOpen={openArticle}
                      onFollow={(authorId, name) => void toggleFollow(authorId, name)}
                      onDismiss={(id) => setHiddenPosts((current) => new Set(current).add(id))}
                      onMenu={setMenuArticle}
                      onShare={(item) => void shareArticle(item)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'library' && (
            <div className="m-section">
              <div className="m-section-head">
                <h1>Library</h1>
                <p>Books to read, keep and come back to.</p>
              </div>
              {books.length === 0 ? (
                <div className="m-empty"><span className="m-empty-icon"><Icon name="book" size={22} /></span><h2>No books yet</h2><p>Books added to the library will show up here.</p></div>
              ) : <div className="m-book-grid">{books.map(renderBookCard)}</div>}
            </div>
          )}

          {tab === 'listen' && (
            <div className="m-section">
              <div className="m-section-head">
                <h1>Listen</h1>
                <p>Hear posts out loud, like a small podcast.</p>
              </div>
              {published.length === 0 ? (
                <div className="m-empty"><span className="m-empty-icon"><Icon name="headphones" size={22} /></span><h2>Nothing to listen to yet</h2><p>Posts from your feed will show up here.</p></div>
              ) : (
                <div className="m-listen-list">
                  {published.map((article, index) => {
                    const playing = narrationArticleId === article.id;
                    const loadingAudio = narrationLoadingId === article.id;
                    return (
                      <article className={`m-listen-card ${playing ? 'playing' : ''}`} key={article.id}>
                        <button type="button" className="m-play-button" onClick={() => void toggleListen(article)} aria-label={playing ? `Stop listening to ${article.author.name}` : `Listen to ${article.author.name}`} aria-pressed={playing}>
                          <Icon name={loadingAudio ? 'clock' : playing ? 'minus' : 'headphones'} size={22} />
                        </button>
                        <button type="button" className="m-listen-copy" onClick={() => openArticle(article)}>
                          <span className="m-listen-meta">{article.author.name} · {postDate(article.createdAt)}</span>
                          <strong>{article.category.toLowerCase() === 'article' && article.title ? article.title : excerptText(article.body)}</strong>
                        </button>
                        <span className="m-listen-index">{loadingAudio ? '…' : String(index + 1).padStart(2, '0')}</span>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'podcasts' && (
            <div className="m-section">
              <div className="m-section-head">
                <h1>Podcasts</h1>
                <p>Audio shows and video episodes from readers and writers.</p>
                <button type="button" className="m-primary m-small m-podcast-new" onClick={() => { setPodcastFormError(''); setPodcastCreateOpen(true); }}><Icon name="plus" size={16} /> Start a podcast</button>
              </div>
              {podcastsError && <div className="m-inline-error" role="alert">{podcastsError} <button type="button" onClick={() => setPodcastsTick((tick) => tick + 1)}>Retry</button></div>}
              {podcastsLoading ? (
                <p className="m-muted m-center">Loading podcasts…</p>
              ) : podcasts.length === 0 ? (
                <div className="m-empty"><span className="m-empty-icon"><Icon name="headphones" size={22} /></span><h2>No podcasts yet</h2><p>Shows published on ReadSphere will show up here.</p></div>
              ) : (
                <div className="m-podcast-list">
                  {podcasts.map((podcast) => (
                    <button type="button" className="m-podcast-card" key={podcast.id} onClick={() => void openPodcast(podcast.id)}>
                      <span className="m-podcast-mark"><Icon name="headphones" size={22} /></span>
                      <span className="m-podcast-copy">
                        <span className="m-podcast-meta">{podcast.ownerName} · {podcast.episodeCount} {podcast.episodeCount === 1 ? 'episode' : 'episodes'}</span>
                        <strong>{podcast.title}</strong>
                        {podcast.description && <small>{podcast.description}</small>}
                      </span>
                      <Icon name="arrow" size={18} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'chat' && (
            <div className="m-section">
              <div className="m-section-head">
                <h1>Chat</h1>
                <p>Private messages with readers and writers.</p>
              </div>
              {conversations.length > 0 && (
                <>
                  <h2 className="m-list-label">Conversations</h2>
                  <div className="m-people-list">
                    {conversations.map((conversation) => (
                      <button type="button" className="m-person" key={conversation.id} onClick={() => openChat({ id: conversation.id, name: conversation.name })}>
                        <span className="m-post-avatar" style={{ background: avatarTint(conversation.name) }}>{initial(conversation.name)}</span>
                        <span className="m-person-copy">
                          <strong>{conversation.name}</strong>
                          <small>{conversation.lastMessage ? `${conversation.lastMessage.mine ? 'You: ' : ''}${conversation.lastMessage.body}` : 'No messages yet'}</small>
                        </span>
                        {conversation.unreadCount > 0 && <span className="m-unread">{conversation.unreadCount}</span>}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <h2 className="m-list-label">Writers</h2>
              {writers.length === 0 ? <p className="m-muted">No other readers yet.</p> : <div className="m-people-list">{writers.map(renderWriterRow)}</div>}
            </div>
          )}

          {tab === 'activity' && (
            <div className="m-section">
              <div className="m-section-head">
                <h1>Activity</h1>
                <p>Your posts, likes, comments and followers.</p>
              </div>
              {activity && (
                <div className="m-stats-row">
                  <div><strong>{activity.followers}</strong><span>Followers</span></div>
                  <div><strong>{activity.following}</strong><span>Following</span></div>
                  <div><strong>{activity.posts.filter((post) => post.status === 'PUBLISHED').length}</strong><span>Posts</span></div>
                </div>
              )}
              <div className="m-segment">
                {(['posts', 'liked', 'comments'] as ActivityTab[]).map((item) => (
                  <button type="button" key={item} className={activityTab === item ? 'active' : ''} onClick={() => setActivityTab(item)}>
                    {item === 'posts' ? 'Posts' : item === 'liked' ? 'Likes' : 'Comments'}
                  </button>
                ))}
              </div>
              {activityLoading && !activity ? <p className="m-muted">Loading activity…</p> : activity ? (
                activityTab === 'comments' ? (
                  activity.comments.length === 0 ? <p className="m-muted m-center">No comments yet. Join a conversation on a post.</p> : (
                    <div className="m-activity-list">
                      {activity.comments.map((comment) => (
                        <div className="m-activity-item" key={`${comment.kind}-${comment.id}`}>
                          <span className="m-activity-kind">{comment.kind === 'ARTICLE' ? 'Comment' : 'Book comment'}</span>
                          <strong>{comment.article?.title || 'Book'}</strong>
                          <p>{comment.body}</p>
                          <small>{postDate(comment.createdAt)}</small>
                        </div>
                      ))}
                    </div>
                  )
                ) : activityList.length === 0 ? (
                  <p className="m-muted m-center">{activityTab === 'posts' ? 'Your posts will show up here.' : 'Posts you like will show up here.'}</p>
                ) : (
                  <div className="m-mini-posts">
                    {activityList.map((article) => (
                      <button type="button" className="m-mini-post" key={article.id} onClick={() => openArticle(article)}>
                        <span className="m-mini-post-meta">{article.author.name} · {postDate(article.createdAt)}</span>
                        <strong>{article.category.toLowerCase() === 'article' && article.title ? article.title : excerptText(article.body)}</strong>
                        <span className="m-mini-post-counts"><Icon name="heart" size={13} /> {article.likeCount} · <Icon name="message" size={13} /> {article.commentCount}</span>
                      </button>
                    ))}
                  </div>
                )
              ) : null}
            </div>
          )}

          {tab === 'search' && (
            <div className="m-section m-search-section">
              <h1>Search</h1>
              <div className="m-search-box">
                <Icon name="search" size={19} />
                <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search books, writers, posts" aria-label="Search" />
                {searchQuery && <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search"><Icon name="close" size={16} /></button>}
              </div>
              {query ? (
                <>
                  {writerResults.length > 0 && (
                    <section>
                      <h2 className="m-list-label">Writers</h2>
                      <div className="m-people-list">{writerResults.map(renderWriterRow)}</div>
                    </section>
                  )}
                  {postResults.length > 0 && (
                    <section>
                      <h2 className="m-list-label">Posts</h2>
                      <div className="m-mini-posts">
                        {postResults.slice(0, 12).map((article) => (
                          <button type="button" className="m-mini-post" key={article.id} onClick={() => openArticle(article)}>
                            <span className="m-mini-post-meta">{article.author.name} · {postDate(article.createdAt)}</span>
                            <strong>{article.category.toLowerCase() === 'article' && article.title ? article.title : excerptText(article.body)}</strong>
                            <span className="m-mini-post-counts"><Icon name="heart" size={13} /> {article.likeCount} · <Icon name="message" size={13} /> {article.commentCount}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {bookResults.length > 0 && (
                    <section>
                      <h2 className="m-list-label">Books</h2>
                      <div className="m-book-grid">{bookResults.map(renderBookCard)}</div>
                    </section>
                  )}
                  {accountSearchLoading && <p className="m-muted">Searching your library…</p>}
                  {accountSearchError && <p className="m-inline-error" role="alert">{accountSearchError}</p>}
                  {accountSearch && accountSearch.books.length > 0 && (
                    <section>
                      <h2 className="m-list-label">In your library</h2>
                      <div className="m-account-list">
                        {accountSearch.books.map((book) => (
                          <button type="button" className="m-account-row" key={book.id} onClick={() => void openReaderById(book.id)}>
                            <span className="m-account-copy">
                              <strong>{book.title}</strong>
                              <small>{book.author} · {book.genre} · {book.access === 'rental' ? 'Active rental' : 'Owned'}</small>
                            </span>
                            <Icon name="arrow" size={17} />
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {accountSearch && accountSearch.passages.length > 0 && (
                    <section>
                      <h2 className="m-list-label">Highlights &amp; quotes</h2>
                      <div className="m-account-list">
                        {accountSearch.passages.map((item) => (
                          <button type="button" className="m-account-row" key={item.id} onClick={() => void openReaderById(item.bookId)}>
                            <span className="m-account-copy">
                              <em>{item.kind === 'QUOTE' ? 'Quote' : 'Highlight'} · {item.bookTitle}</em>
                              <strong className="m-account-quote">“{item.text}”</strong>
                            </span>
                            <Icon name="arrow" size={17} />
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {accountSearch && accountSearch.notes.length > 0 && (
                    <section>
                      <h2 className="m-list-label">Notes</h2>
                      <div className="m-account-list">
                        {accountSearch.notes.map((note) => (
                          <button type="button" className="m-account-row" key={note.id} onClick={() => { closePodcast(); setFeature(null); setTab('notepad'); setNoteDetail(note); }}>
                            <span className="m-account-copy">
                              {note.bookTitle && <em>{note.bookTitle}</em>}
                              <strong>{note.title || 'Untitled note'}</strong>
                              {note.subtitle && <small>{note.subtitle}</small>}
                            </span>
                            <Icon name="arrow" size={17} />
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                  {writerResults.length === 0 && postResults.length === 0 && bookResults.length === 0 && !accountSearchLoading && (accountSearch?.books.length ?? 0) === 0 && (accountSearch?.passages.length ?? 0) === 0 && (accountSearch?.notes.length ?? 0) === 0 && (
                    <div className="m-empty"><span className="m-empty-icon"><Icon name="search" size={22} /></span><h2>No results</h2><p>Try a different word or name.</p></div>
                  )}
                </>
              ) : (
                <>
                  <h2 className="m-list-label">Books to explore</h2>
                  {books.length === 0 ? <p className="m-muted">No books yet.</p> : <div className="m-book-grid">{books.map(renderBookCard)}</div>}
                  <h2 className="m-list-label">Writers to follow</h2>
                  {writers.length === 0 ? <p className="m-muted">No writers yet.</p> : <div className="m-people-list">{writers.map(renderWriterRow)}</div>}
                </>
              )}
            </div>
          )}

          {tab === 'notepad' && (
            <div className="m-section m-notepad">
              <div className="m-section-head">
                <h1>Notepad</h1>
                <p>Your notes and scribbles, in one place.</p>
              </div>
              <button type="button" className="m-primary m-notepad-new" disabled={notepadCreating} onClick={() => void createScribble()}>
                <Icon name="plus" size={18} /> {notepadCreating ? 'Opening…' : 'New scribble'}
              </button>
              {notepadError && <div className="m-inline-error" role="alert">{notepadError} <button type="button" onClick={() => setNotepadTick((tick) => tick + 1)}>Try again</button></div>}
              {notepadLoading && notepadNotes.length === 0 && notepadScribbles.length === 0 && <p className="m-muted m-center">Loading your notepad…</p>}
              {!notepadLoading && !notepadError && notepadNotes.length === 0 && visibleScribbles.length === 0 && (
                <div className="m-empty"><span className="m-empty-icon"><Icon name="board" size={22} /></span><h2>A blank canvas is waiting</h2><p>Start a scribble. Draw with your finger, add shapes and write text.</p></div>
              )}
              {visibleScribbles.length > 0 && (
                <>
                  <h2 className="m-list-label">Scribbles</h2>
                  <div className="m-scribble-list">
                    {visibleScribbles.map((board) => (
                      <article className="m-scribble-card" key={board.id}>
                        <button type="button" className="m-scribble-open" onClick={() => openBoard(board.id)} aria-label={`Open ${board.title || 'Untitled board'}`}>
                          <WhiteboardPreview boardId={board.id} height={130} />
                        </button>
                        <div className="m-scribble-copy">
                          <div>
                            <strong>{board.title || 'Untitled board'}</strong>
                            <span>{board.isOwner === false ? 'Shared with you · ' : ''}{board.elementCount} {board.elementCount === 1 ? 'element' : 'elements'} · {postDate(board.updatedAt)}</span>
                          </div>
                          <div className="m-scribble-actions">
                            <button type="button" className="m-primary m-small" onClick={() => openBoard(board.id)}>Open</button>
                            {board.isOwner !== false && <button type="button" className="m-link-button m-danger-link" onClick={() => void deleteScribble(board)}>Delete</button>}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
              {notepadNotes.length > 0 && (
                <>
                  <h2 className="m-list-label">Notes</h2>
                  <div className="m-note-list">
                    {notepadNotes.map((note) => {
                      const boards = noteBoardIds(note.body);
                      const text = noteBodyText(note.body);
                      return (
                        <button type="button" className="m-note-card" key={note.id} onClick={() => setNoteDetail(note)}>
                          <strong>{note.title || 'Untitled note'}</strong>
                          {note.subtitle && <span>{note.subtitle}</span>}
                          <p>{text ? (text.length > 120 ? `${text.slice(0, 120).trimEnd()}…` : text) : boards.length ? 'A whiteboard inside a note.' : 'An empty note.'}</p>
                          <small>{postDate(note.updatedAt)}{boards.length > 0 ? ` · ${boards.length} ${boards.length === 1 ? 'whiteboard' : 'whiteboards'}` : ''}</small>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'more' && (
            <div className="m-section m-more-page">
              <div className="m-section-head">
                <h1>All features</h1>
                <p>Every ReadSphere tool, in one place.</p>
              </div>
              {MORE_GROUPS.map((group) => (
                <section className="m-more-group" key={group.label}>
                  <h2 className="m-list-label">{group.label}</h2>
                  <div className="m-more-list">
                    {group.pages.filter((page) => page.key !== 'admin' || isAdmin).map((page) => (
                      <button type="button" className="m-more-row" key={page.key} onClick={() => openMoreEntry(page.key)}>
                        <span className="m-more-icon"><Icon name={page.icon} size={19} /></span>
                        <span className="m-more-copy"><strong>{page.title}</strong><small>{page.detail}</small></span>
                        <Icon name="arrow" size={17} />
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          <nav className="m-tabbar" aria-label="Main navigation">
            <div className="m-tab-pill">
              {NAV_ITEMS.slice(0, 2).map((item) => (
                <button type="button" key={item.id} className={`m-tab-button ${tab === item.id ? 'active' : ''}`} onClick={() => selectTab(item.id)} aria-label={item.label} aria-current={tab === item.id ? 'page' : undefined}>
                  <Icon name={item.icon} size={23} />
                </button>
              ))}
              <button type="button" className="m-tab-button m-tab-write" onClick={() => setComposeOpen(true)} aria-label="Write a post">
                <span className="m-tab-write-circle"><Icon name="plus" size={25} /></span>
              </button>
              {NAV_ITEMS.slice(2).map((item) => (
                <button type="button" key={item.id} className={`m-tab-button ${tab === item.id ? 'active' : ''}`} onClick={() => selectTab(item.id)} aria-label={item.label} aria-current={tab === item.id ? 'page' : undefined}>
                  <Icon name={item.icon} size={23} />
                  {item.id === 'chat' && totalUnread > 0 && <span className="m-nav-dot" />}
                </button>
              ))}
            </div>
          </nav>
        </div>
      )}

      {composeOpen && (
        <div className="m-sheet-backdrop" onClick={() => { if (!posting) setComposeOpen(false); }}>
          <form className="m-sheet" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void submitPost(event)}>
            <div className="m-sheet-head">
              <span>New post</span>
              <button type="button" className="m-icon-button" onClick={() => setComposeOpen(false)} aria-label="Close"><Icon name="close" size={20} /></button>
            </div>
            <div className="m-compose-formats">
              {COMPOSE_FORMATS.map((format) => (
                <button type="button" key={format.id} className={composeFormat === format.id ? 'active' : ''} onClick={() => setComposeFormat(format.id)}>{format.label}</button>
              ))}
            </div>
            {composeFormat === 'Article' && (
              <>
                <input className="m-input" value={composeTitle} onChange={(event) => setComposeTitle(event.target.value)} placeholder="Title" aria-label="Title" />
                <input className="m-input" value={composeSubtitle} onChange={(event) => setComposeSubtitle(event.target.value)} placeholder="Subtitle (optional)" aria-label="Subtitle" />
              </>
            )}
            <textarea className="m-textarea" value={composeBody} onChange={(event) => setComposeBody(event.target.value)} rows={composeFormat === 'Article' ? 8 : 4} placeholder={composeFormat === 'Article' ? 'Write your story…' : 'Share a thought…'} aria-label="Post text" />
            <div className="m-sheet-foot">
              <span className="m-count">{composeFormat !== 'Article' ? `${composeBody.length}/${composeMax}` : ''}</span>
              <button type="submit" className="m-primary m-small" disabled={posting || !composeBody.trim() || (composeFormat !== 'Article' && composeBody.length > composeMax)}>
                {posting ? 'Posting…' : 'Post'}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedBook && (() => {
        const index = books.findIndex((book) => book.id === selectedBook.id);
        const mapped = toMobileBook(selectedBook, Math.max(0, index));
        const saved = savedBookIds.includes(selectedBook.id);
        const readable = selectedBook.files.some((file) => file.format === 'EPUB' || file.format === 'PDF');
        return (
          <div className="m-sheet-backdrop" onClick={() => setSelectedBook(null)}>
            <div className="m-sheet m-book-sheet" onClick={(event) => event.stopPropagation()}>
              <div className="m-sheet-head">
                <span>Book</span>
                <button type="button" className="m-icon-button" onClick={() => setSelectedBook(null)} aria-label="Close"><Icon name="close" size={20} /></button>
              </div>
              <div className="m-book-sheet-top">
                <div className="m-book-cover-lg"><BookCover book={mapped} /></div>
                <div>
                  <span className="m-book-genre">{selectedBook.genre}</span>
                  <h2>{selectedBook.title}</h2>
                  <p className="m-book-author">{selectedBook.author}</p>
                  <p className="m-book-price">{selectedBook.priceCents === 0 && selectedBook.priceInrCents === 0 ? 'Free' : formatDualMoney(selectedBook.priceCents, selectedBook.priceInrCents, selectedBook.currency)}</p>
                </div>
              </div>
              <p className="m-book-desc">{selectedBook.description || selectedBook.tagline || 'More details coming soon.'}</p>
              {readable && (
                <button type="button" className="m-web-buy m-book-preview-button" onClick={() => void loadBookPreview(selectedBook)} disabled={bookPreview?.bookId === selectedBook.id && bookPreview.loading}>
                  {bookPreview?.bookId === selectedBook.id && bookPreview.loading ? 'Loading preview…' : 'Read free preview'}
                </button>
              )}
              {bookPreview?.bookId === selectedBook.id && !bookPreview.loading && (
                <div className="m-book-preview">
                  {bookPreview.error ? <p className="m-error" role="alert">{bookPreview.error}</p> : (
                    <>
                      <span className="m-book-genre">FREE PREVIEW{bookPreview.label ? ` · ${bookPreview.label}` : ''}</span>
                      <div className="m-book-preview-text">{bookPreview.text?.split('\n').filter((line) => line.trim()).map((line, index) => <p key={index}>{line}</p>)}</div>
                      <p className="m-muted">First pages of the book. Buy or rent to read the full book.</p>
                    </>
                  )}
                </div>
              )}
              <p className="m-checkout-policy">{readable ? 'Owned, rented and free books open in the reader. Buying and renting are web-only.' : 'This book has no readable file yet. Buying and renting are web-only.'}</p>
              {readable && (
                <button type="button" className="m-primary m-read-book" onClick={() => { setReaderBook(selectedBook); setSelectedBook(null); }}>
                  Read book
                </button>
              )}
              <button type="button" className={`m-primary m-save ${saved ? 'saved' : ''}`} onClick={() => toggleSavedBook(selectedBook.id)}>
                {saved ? 'Saved to read-list' : 'Add to read-list'}
              </button>
              <button type="button" className="m-web-buy" onClick={() => { setReportError(''); setReportTarget({ targetType: 'BOOK', targetId: selectedBook.id, name: 'book' }); }}>Report this book</button>
              <button type="button" className="m-web-buy" onClick={() => openWebBook(selectedBook.id)}>Buy or rent on the web</button>
            </div>
          </div>
        );
      })()}

      {reportTarget && (
        <div className="m-sheet-backdrop" onClick={() => { if (!reportBusy) setReportTarget(null); }}>
          <form className="m-sheet" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void submitMobileReport(event)}>
            <div className="m-sheet-head">
              <strong>Report this {reportTarget.name}</strong>
              <button type="button" className="m-icon-button" onClick={() => setReportTarget(null)} aria-label="Close" disabled={reportBusy}><Icon name="close" size={20} /></button>
            </div>
            <label className="m-report-label">
              Reason
              <select className="m-input" value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
                {REPORT_REASONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
            <label className="m-report-label">
              Details (optional)
              <textarea className="m-textarea" value={reportDetail} onChange={(event) => setReportDetail(event.target.value)} maxLength={1000} rows={3} placeholder="Add context for the moderators" />
            </label>
            {reportError && <p className="m-error" role="alert">{reportError}</p>}
            <div className="m-sheet-foot">
              <button type="button" className="m-comment-delete" onClick={() => setReportTarget(null)} disabled={reportBusy}>Cancel</button>
              <button type="submit" className="m-primary m-small" disabled={reportBusy}>{reportBusy ? 'Sending…' : 'Send report'}</button>
            </div>
          </form>
        </div>
      )}

      {profileOpen && (
        <div className="m-sheet-backdrop" onClick={() => setProfileOpen(false)}>
          <div className="m-sheet m-profile-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="m-profile-top">
              {profile?.profile?.avatarUrl
                ? <img className="m-header-avatar" src={profile.profile.avatarUrl} alt="" />
                : <span className="m-header-avatar" style={{ background: avatarTint(displayName) }}>{initial(displayName)}</span>}
              <div>
                <strong>{displayName}</strong>
                <span>{profile?.email}</span>
              </div>
              <button type="button" className="m-icon-button" onClick={() => setProfileOpen(false)} aria-label="Close"><Icon name="close" size={20} /></button>
            </div>
            {profile?.profile?.bio && <p className="m-profile-bio">{profile.profile.bio}</p>}
            <div className="m-profile-actions">
              <button type="button" onClick={() => { setProfileOpen(false); setFeature(null); closePodcast(); selectTab('more'); }}><Icon name="list" size={18} /> All features</button>
              <button type="button" onClick={() => { setProfileOpen(false); setFeature('profile'); }}><Icon name="user" size={18} /> Edit profile</button>
              <button type="button" onClick={() => { setProfileOpen(false); setFeature('settings'); }}><Icon name="settings" size={18} /> Settings</button>
              <button type="button" onClick={() => { setProfileOpen(false); selectTab('activity'); }}><Icon name="pen" size={18} /> My posts and activity</button>
              <button type="button" onClick={() => { setProfileOpen(false); selectTab('library'); }}><Icon name="book" size={18} /> Library</button>
              <button type="button" onClick={() => { setProfileOpen(false); setFeature('wishlist'); }}><Icon name="heart" size={18} /> Read-list</button>
              <button type="button" onClick={() => { setProfileOpen(false); closePodcast(); selectTab('podcasts'); }}><Icon name="headphones" size={18} /> Podcasts</button>
              <button type="button" onClick={() => { setProfileOpen(false); setWhiteboardId(null); setNoteDetail(null); closePodcast(); selectTab('notepad'); }}><Icon name="pen" size={18} /> Notepad &amp; scribbles</button>
              <button type="button" className="danger" onClick={() => void signOut()}><Icon name="arrow" size={18} /> Sign out</button>
            </div>
          </div>
        </div>
      )}

      {menuArticle && (
        <div className="m-sheet-backdrop" onClick={() => setMenuArticle(null)}>
          <div className="m-sheet m-menu-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="m-sheet-head">
              <strong>{menuArticle.author.name}</strong>
              <button type="button" className="m-icon-button" onClick={() => setMenuArticle(null)} aria-label="Close"><Icon name="close" size={20} /></button>
            </div>
            {!menuArticle.mine && (
              <button type="button" className="m-menu-row" onClick={() => { const target = menuArticle; void toggleFollow(target.author.id, target.author.name); setMenuArticle(null); }}>
                <Icon name={menuArticle.author.following ? 'check' : 'plus'} size={18} />
                {menuArticle.author.following ? 'Following' : 'Subscribe'}
              </button>
            )}
            {!menuArticle.mine && (
              <button type="button" className="m-menu-row" onClick={() => { const target = menuArticle; setMenuArticle(null); if (selectedArticle?.id === target.id) setSelectedArticle(null); setTab('chat'); openChat({ id: target.author.id, name: target.author.name }); }}>
                <Icon name="message" size={18} /> Message {menuArticle.author.name}
              </button>
            )}
            <button type="button" className="m-menu-row" onClick={() => { void shareArticle(menuArticle); setMenuArticle(null); }}>
              <Icon name="share" size={18} /> Share post
            </button>
            {(menuArticle.mine || isAdmin) && (
              <button type="button" className="m-menu-row danger" onClick={() => void deleteArticle(menuArticle)}>
                <Icon name="close" size={18} /> Delete post
              </button>
            )}
            {isAdmin && menuArticle.author.id !== profile?.id && (
              <button type="button" className="m-menu-row danger" onClick={() => { const target = menuArticle; setMenuArticle(null); void deleteProfile(target.author.id, target.author.name); }}>
                <Icon name="close" size={18} /> Delete profile
              </button>
            )}
            <button type="button" className="m-menu-row m-menu-cancel" onClick={() => setMenuArticle(null)}>Cancel</button>
          </div>
        </div>
      )}

      {podcastCreateOpen && (
        <div className="m-sheet-backdrop" onClick={() => { if (!podcastCreating) setPodcastCreateOpen(false); }}>
          <form className="m-sheet" onClick={(event) => event.stopPropagation()} onSubmit={(event) => void createPodcast(event)}>
            <div className="m-sheet-head">
              <span>New podcast</span>
              <button type="button" className="m-icon-button" onClick={() => setPodcastCreateOpen(false)} aria-label="Close"><Icon name="close" size={20} /></button>
            </div>
            <input className="m-input" value={podcastTitle} onChange={(event) => setPodcastTitle(event.target.value)} placeholder="Podcast title" aria-label="Podcast title" maxLength={120} />
            <textarea className="m-textarea" value={podcastDescription} onChange={(event) => setPodcastDescription(event.target.value)} placeholder="What is your show about? (optional)" aria-label="Podcast description" maxLength={2000} rows={4} />
            {podcastFormError && <p className="m-error" role="alert">{podcastFormError}</p>}
            <div className="m-sheet-foot">
              <span />
              <button type="submit" className="m-primary m-small" disabled={podcastCreating || !podcastTitle.trim()}>{podcastCreating ? 'Creating…' : 'Create podcast'}</button>
            </div>
          </form>
        </div>
      )}

      {noteDetail && (
        <div className="m-sheet-backdrop" onClick={() => setNoteDetail(null)}>
          <div className="m-sheet m-note-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="m-sheet-head">
              <span>Note</span>
              <button type="button" className="m-icon-button" onClick={() => setNoteDetail(null)} aria-label="Close"><Icon name="close" size={20} /></button>
            </div>
            <div className="m-note-detail">
              <h2>{noteDetail.title || 'Untitled note'}</h2>
              {noteDetail.subtitle && <p className="m-note-subtitle">{noteDetail.subtitle}</p>}
              <small className="m-note-date">{postDate(noteDetail.updatedAt)}</small>
              {noteBodyWithoutBoards(noteDetail.body) && (
                <div className="m-detail-body"><MarkdownBody body={noteBodyWithoutBoards(noteDetail.body)} /></div>
              )}
              {noteBoardIds(noteDetail.body).map((boardId) => (
                <button type="button" className="m-note-board" key={boardId} onClick={() => openBoard(boardId)}>
                  <WhiteboardPreview boardId={boardId} height={120} />
                  <span className="m-note-board-open"><Icon name="pen" size={15} /> Open whiteboard</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {toast && <div className="m-toast" role="status">{toast}</div>}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Book as EpubBook, Rendition } from 'epubjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useNavigate,
  useLocation,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import BookCover from './components/BookCover';
import { Icon, type IconName } from './components/Icon';
import { ReportButton } from './components/ReportButton';
import { MobileApp } from './mobile/MobileApp';
import { apiJson, authenticatedFetch, responseError, type AuthTokens } from './utils/apiClient';
import { useBookNarrationPlayer } from './utils/bookNarration';
import { NarrationPlayer } from './components/NarrationPlayer';
import { dualCents, formatDualMoney, formatMoney } from './utils/pricing';
import { assignExternal } from './utils/externalRedirect';
import {
  flattenEpubToc,
  getPdfSelectionInStage,
  getReaderSelection,
  isEpubCfi,
  type EpubTocItem,
  type PdfParagraphSelection,
} from './utils/readerSelection';
import type { Book } from './data/books';
import './checkout.css';
import {
  BookStudioPage,
  DictionaryPage,
  GoalsPage,
  HighlightsPage,
  LoginPage,
  NotepadPage,
  ProfilePage,
  RequestsPage,
  ResetPasswordPage,
  VerifyEmailPage,
  SavedPage,
  SettingsPage,
  SubscriptionPage,
} from './pages/PreviewPages';
import { PublicDraftPage, SpacePage } from './pages/SpacePage';
import { PrivacyPage, SupportPage, TermsPage } from './pages/LegalPages';
import { AdminPayoutsPage } from './pages/AdminPayoutsPage';
import { AdminReportsPage } from './pages/AdminReportsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { StatsPage } from './pages/StatsPage';
import { AdminRefundsPage } from './pages/AdminRefundsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PodcastsPage } from './pages/PodcastsPage';
import { SharedWhiteboardPage, WhiteboardEditorPage, WhiteboardsPage } from './pages/WhiteboardPage';
import { DictionaryResult, googleDefinitionUrl, type DictionaryEntry } from './components/DictionaryResult';
import { ReaderSearch } from './components/ReaderSearch';

type CatalogBook = {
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
  files: { format: string }[];
};

type PaymentOptions = {
  razorpay: boolean;
  stripe: boolean;
  stripeUpi: boolean;
  razorpayKeyId: string | null;
};

type CheckoutRequest = {
  kind: 'EBOOK' | 'RENT_EBOOK' | 'RENT_AUDIO' | 'AUDIOBOOK' | 'SUBSCRIPTION' | 'ARTICLE' | 'AI_TOKENS';
  book?: Book;
  articleId?: string;
  days?: number;
  plan?: 'MONTHLY' | 'YEARLY';
  tokenPack?: 'TOKENS_50' | 'TOKENS_250';
  title: string;
  prices: { USD: number; INR: number };
};

type ActiveRental = {
  id: string;
  bookId: string;
  kind: 'EBOOK' | 'AUDIO';
  days: number;
  priceCents: number;
  currency: string;
  startsAt: string;
  expiresAt: string;
  active: boolean;
  book: CatalogBook | null;
};

type LibraryEntitlement = {
  bookId: string;
  hasEbook: boolean;
  hasAudio: boolean;
  purchasedAt: string;
  book?: CatalogBook;
};

type SubscriptionInfo = {
  subscription: {
    id: string;
    plan: 'MONTHLY' | 'YEARLY';
    status: string;
    periodEnd: string;
    priceCents: number;
    currency: string;
    active: boolean;
  } | null;
  plans: { id: 'MONTHLY' | 'YEARLY'; name: string; priceCents: number; priceInrCents: number; currency: string; days: number }[];
};

type Entitlements = {
  items: Record<string, { hasEbook: boolean; hasAudio: boolean }>;
  rentals: ActiveRental[];
  subscription: SubscriptionInfo['subscription'];
};

type DiscoveryItem = { bookId: string; reason: string };
type DiscoveryResult = { mode: 'ai' | 'local' | 'personalized' | 'popular'; items: DiscoveryItem[]; message?: string };
type BookChatCitation = { label: string; excerpt: string };
type BookChatMessage = { id: string; role: 'USER' | 'ASSISTANT'; body: string; citations: BookChatCitation[]; createdAt: string };
type BookChatHistory = { messages: BookChatMessage[]; progress: { position: string; percent: number } | null };
type AiQuota = { active: boolean; plan: string | null; limit: number; used: number; remaining: number; periodEnd: string | null };

function aiQuotaMessage(quota: AiQuota) {
  if (quota.remaining > 0) return `AI tokens left: ${quota.remaining} of ${quota.limit} this membership period.`;
  if (quota.active) return 'You have used all your subscription tokens for this membership period. Extend or renew your membership to use AI again.';
  return 'AI features need an active membership.';
}

const coverStyles = [
  ['cover-rose', 'island'],
  ['cover-sage', 'sun'],
  ['cover-blue', 'moon'],
  ['cover-yellow', 'flower'],
  ['cover-violet', 'orbit'],
  ['cover-orange', 'harvest'],
  ['cover-green', 'leaves'],
  ['cover-pink', 'heart'],
];

const MOODS: { id: string; label: string; hint: string; keywords: string[] }[] = [
  { id: 'cosy', label: 'Cosy & comforting', hint: 'Warm, gentle reads', keywords: ['warm', 'comfort', 'gentle', 'home', 'kitchen', 'garden', 'friend', 'everyday', 'slow', 'ritual', 'recipe', 'joy', 'tender'] },
  { id: 'thrilling', label: 'Thrilling & tense', hint: 'Secrets and suspense', keywords: ['mystery', 'secret', 'impossible', 'danger', 'suspense', 'crime', 'murder', 'thriller', 'detective', 'distopian', 'dystopian'] },
  { id: 'mind-expanding', label: 'Mind-expanding', hint: 'Big ideas and other worlds', keywords: ['science', 'space', 'universe', 'future', 'artificial', 'philosophy', 'idea', 'technology', 'engineer', 'planet', 'ship', 'orbit'] },
  { id: 'reflective', label: 'Reflective & quiet', hint: 'Slow, thoughtful reads', keywords: ['memory', 'quiet', 'belonging', 'essay', 'thoughtful', 'reflect', 'grief', 'family', 'observant', 'intentional', 'mind', 'attention'] },
  { id: 'adventurous', label: 'Adventurous', hint: 'Journeys and discoveries', keywords: ['adventure', 'journey', 'quest', 'map', 'discover', 'city', 'island', 'explore', 'voyage', 'magic', 'seed', 'find'] },
  { id: 'hopeful', label: 'Hopeful', hint: 'Stories that lift you', keywords: ['hope', 'bright', 'begin', 'courage', 'grow', 'light', 'kind', 'care', 'start', 'bloom', 'possibility', 'progress'] },
];

function matchesMood(book: Book, moodId: string) {
  const mood = MOODS.find((item) => item.id === moodId);
  if (!mood) return false;
  const text = `${book.title} ${book.genre} ${book.tagline} ${book.description}`.toLowerCase();
  return mood.keywords.some((keyword) => text.includes(keyword));
}

function toCatalogBook(book: CatalogBook, index: number): Book {
  const [cover, accent] = coverStyles[index % coverStyles.length];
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

function bookPrices(book: Book, price = book.price, priceInr: number | null | undefined = book.priceInr): { USD: number; INR: number } {
  return dualCents(Math.round(price * 100), priceInr != null ? Math.round(priceInr * 100) : undefined, book.currency);
}

function formatBookPrice(book: Book, price = book.price, priceInr: number | null | undefined = book.priceInr) {
  const prices = bookPrices(book, price, priceInr);
  return formatDualMoney(prices.USD, prices.INR);
}

function readIds(key: string) {
  const stored = window.localStorage.getItem(key);
  return stored ? stored.split(',').filter(Boolean) : [];
}

function AppContent() {
  const [uploadedBooks, setUploadedBooks] = useState<Book[]>([]);
  const [libraryBooks, setLibraryBooks] = useState<Book[]>([]);
  const [catalogTick, setCatalogTick] = useState(0);
  const [catalogError, setCatalogError] = useState('');
  const catalogBooks = useMemo(() => {
    const publishedIds = new Set(uploadedBooks.map((book) => book.id));
    return [...uploadedBooks, ...libraryBooks.filter((book) => !publishedIds.has(book.id))];
  }, [uploadedBooks, libraryBooks]);
  const [shelfIds, setShelfIds] = useState<string[]>(() => readIds('readsphere-shelf'));
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => readIds('readsphere-wishlist'));
  const [darkMode, setDarkMode] = useState(() => window.localStorage.getItem('readsphere-theme') === 'dark');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [checkoutRequest, setCheckoutRequest] = useState<CheckoutRequest | null>(null);
  const [spaceRefreshTick, setSpaceRefreshTick] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [entitlements, setEntitlements] = useState<Entitlements>({ items: {}, rentals: [], subscription: null });
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountMenuPosition, setAccountMenuPosition] = useState({ left: 0, bottom: 0 });
  const [authenticated, setAuthenticated] = useState(Boolean(window.sessionStorage.getItem('readsphere-access-token')));
  const [viewer, setViewer] = useState<{ id: string; role: string } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const accountMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const accountItems: { label: string; path: string; icon: IconName }[] = [
    { label: 'Notifications', path: '/notifications', icon: 'bell' },
    { label: 'Profile', path: '/profile', icon: 'user' },
    { label: 'Dictionary', path: '/dictionary', icon: 'search' },
    { label: 'Highlights', path: '/highlights', icon: 'bookmark' },
    { label: 'Saved quotes', path: '/saved', icon: 'quote' },
    { label: 'Reading goals', path: '/goals', icon: 'target' },
    { label: 'Reading stats', path: '/stats', icon: 'target' },
    { label: 'Personal notepad', path: '/notepad', icon: 'pen' },
    { label: 'Book Studio', path: '/studio', icon: 'book' },
    { label: 'Whiteboards', path: '/whiteboards', icon: 'board' },
    { label: 'Podcasts', path: '/podcasts', icon: 'headphones' },
    { label: 'Book requests', path: '/requests', icon: 'list' },
    { label: 'Rentals & membership', path: '/membership', icon: 'headphones' },
    { label: 'Settings & security', path: '/settings', icon: 'settings' },
    ...(viewer?.role === 'ADMIN' || viewer?.role === 'SUPER_ADMIN' ? [
      { label: 'Admin dashboard', path: '/admin', icon: 'list' as IconName },
      { label: 'Admin reports', path: '/admin/reports', icon: 'list' as IconName },
      { label: 'Admin refunds', path: '/admin/refunds', icon: 'list' as IconName },
      { label: 'Admin payouts', path: '/admin/payouts', icon: 'list' as IconName },
    ] : []),
  ];

  useEffect(() => {
    if (!accountMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)
        || accountMenuTriggerRef.current?.contains(target)
        || accountMenuRef.current?.contains(target)) return;
      setAccountMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!moreOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && moreMenuRef.current?.contains(target)) return;
      setMoreOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [moreOpen]);

  useEffect(() => {
    window.localStorage.setItem('readsphere-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    apiJson<{ shelf: string[]; wishlist: string[]; bookmark: string[] }>('/me/book-lists').then(async (remote) => {
      if (!active) return;
      const localShelf = readIds('readsphere-shelf');
      const localWishlist = readIds('readsphere-wishlist');
      const posts = [
        ...localShelf.filter((id) => !remote.shelf.includes(id)).map((bookId) => ({ kind: 'SHELF', bookId })),
        ...localWishlist.filter((id) => !remote.wishlist.includes(id)).map((bookId) => ({ kind: 'WISHLIST', bookId })),
      ];
      const results = await Promise.all(posts.map((entry) => apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify(entry) }).then(() => true).catch(() => false)));
      if (!active) return;
      setShelfIds((current) => [...new Set([...remote.shelf, ...localShelf, ...current])]);
      setWishlistIds((current) => [...new Set([...remote.wishlist, ...localWishlist, ...current])]);
      if (results.every(Boolean)) {
        window.localStorage.removeItem('readsphere-shelf');
        window.localStorage.removeItem('readsphere-wishlist');
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [authenticated]);

  const loadEntitlements = useCallback(async () => {
    if (!window.sessionStorage.getItem('readsphere-access-token')) return;
    try {
      const [library, rentals, subscriptionInfo] = await Promise.all([
        apiJson<LibraryEntitlement[]>('/me/library'),
        apiJson<ActiveRental[]>('/me/rentals'),
        apiJson<SubscriptionInfo>('/me/subscription'),
      ]);
      setEntitlements({
        items: Object.fromEntries(library.map((item) => [item.bookId, { hasEbook: item.hasEbook, hasAudio: item.hasAudio }])),
        rentals: rentals.filter((rental) => rental.active),
        subscription: subscriptionInfo.subscription?.active ? subscriptionInfo.subscription : null,
      });
      setShelfIds((current) => [...new Set([...current, ...library.map((item) => item.bookId)])]);
      setLibraryBooks(library.flatMap((item, index) => (item.book ? [toCatalogBook(item.book, index)] : [])));
    } catch (error: unknown) {
      setToast(error instanceof Error ? `Could not load your library access: ${error.message}` : 'Could not load your library access.');
    }
  }, []);

  useEffect(() => {
    void loadEntitlements();
  }, [location.pathname, loadEntitlements]);

  useEffect(() => {
    if (!authenticated) {
      setUnreadNotifications(0);
      return;
    }
    let active = true;
    apiJson<{ unreadCount: number }>('/me/notifications')
      .then((result) => { if (active) setUnreadNotifications(result.unreadCount); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [authenticated, location.pathname]);

  useEffect(() => {
    if (!authenticated) {
      setViewer(null);
      return;
    }
    let active = true;
    apiJson<{ id: string; role: string }>('/me/profile')
      .then((profile) => { if (active) setViewer({ id: profile.id, role: profile.role }); })
      .catch(() => { if (active) setViewer(null); });
    return () => { active = false; };
  }, [authenticated]);

  useEffect(() => {
    let active = true;
    const loadCatalog = async () => {
      try {
        const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/books?take=100`);
        if (!response.ok) throw new Error('The live book catalog is unavailable.');
        const data = await response.json() as CatalogBook[];
        if (!active) return;
        setUploadedBooks(data.map(toCatalogBook));
        setCatalogError('');
      } catch {
        if (active) setCatalogError('Live catalog unavailable. Try again in a moment.');
      }
    };
    void loadCatalog();
    window.addEventListener('focus', loadCatalog);
    return () => {
      active = false;
      window.removeEventListener('focus', loadCatalog);
    };
  }, [catalogTick]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const notify = (message: string) => setToast(message);
  const signOut = async () => {
    const refreshToken = window.sessionStorage.getItem('readsphere-refresh-token');
    window.sessionStorage.removeItem('readsphere-access-token');
    window.sessionStorage.removeItem('readsphere-refresh-token');
    setAuthenticated(false);
    setMoreOpen(false);
    setAccountMenuOpen(false);
    setCheckoutRequest(null);
    navigate('/login', { replace: true });

    if (!refreshToken) return;
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) notify('You are signed out, but the server could not revoke this session.');
    } catch {
      notify('You are signed out, but the server could not revoke this session.');
    }
  };
  const toggleAccountMenu = () => {
    if (accountMenuOpen) {
      setAccountMenuOpen(false);
      return;
    }
    const trigger = accountMenuTriggerRef.current;
    if (trigger) {
      const bounds = trigger.getBoundingClientRect();
      setAccountMenuPosition({
        left: Math.max(12, Math.min(bounds.left, window.innerWidth - 230)),
        bottom: Math.max(12, window.innerHeight - bounds.top + 8),
      });
    }
    setAccountMenuOpen(true);
    setMoreOpen(false);
  };
  const toggleWishlist = async (id: string) => {
    const saved = wishlistIds.includes(id);
    setWishlistIds((current) => saved ? current.filter((item) => item !== id) : [...current, id]);
    try {
      if (saved) await apiJson(`/me/book-lists/WISHLIST/${encodeURIComponent(id)}`, { method: 'DELETE' });
      else await apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'WISHLIST', bookId: id }) });
      notify(saved ? 'Removed from your read-list' : 'Added to your read-list');
    } catch (cause) {
      setWishlistIds((current) => saved ? [...new Set([...current, id])] : current.filter((item) => item !== id));
      notify(cause instanceof Error ? cause.message : 'Could not update your read-list.');
    }
  };
  const addSampleToShelf = async (id: string) => {
    if (shelfIds.includes(id)) return;
    setShelfIds((current) => current.includes(id) ? current : [...current, id]);
    try {
      await apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'SHELF', bookId: id }) });
      notify('Sample added to your demo shelf');
    } catch (cause) {
      setShelfIds((current) => current.filter((item) => item !== id));
      notify(cause instanceof Error ? cause.message : 'Could not add the sample to your shelf.');
    }
  };
  const removeFromShelf = async (id: string) => {
    setShelfIds((current) => current.filter((item) => item !== id));
    try {
      await apiJson(`/me/book-lists/SHELF/${encodeURIComponent(id)}`, { method: 'DELETE' });
      notify('Book removed from your shelf');
    } catch (cause) {
      setShelfIds((current) => current.includes(id) ? current : [...current, id]);
      notify(cause instanceof Error ? cause.message : 'Could not remove the book from your shelf.');
    }
  };
  const completeCheckout = (bookId: string | null, kind = 'EBOOK', articleId: string | null = null) => {
    if (bookId) setShelfIds((current) => current.includes(bookId) ? current : [...current, bookId]);
    setCheckoutRequest(null);
    void loadEntitlements();
    if (kind === 'ARTICLE' || articleId) setSpaceRefreshTick((tick) => tick + 1);
    notify(
      kind === 'AI_TOKENS'
        ? 'Payment confirmed. AI tokens added to your membership.'
        : kind === 'SUBSCRIPTION'
        ? 'Payment confirmed. Your membership is active.'
        : kind === 'ARTICLE'
          ? 'Payment confirmed. The article is now unlocked.'
          : kind === 'RENT_EBOOK' || kind === 'RENT_AUDIO'
            ? 'Payment confirmed. Your rental is active until it expires.'
            : kind === 'AUDIOBOOK'
              ? 'Payment confirmed. The audiobook is now in your library.'
              : 'Payment confirmed. The ebook is now in your library.',
    );
  };
  const downloadBook = async (id: string) => {
    const response = await authenticatedFetch(`/books/${encodeURIComponent(id)}/download`);
    if (!response.ok) throw new Error(await responseError(response));
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const disposition = response.headers.get('Content-Disposition');
    const filename = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    link.download = filename
      ? decodeURIComponent(filename)
      : `${catalogBooks.find((book) => book.id === id)?.title || 'book'}.epub`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };
  const openSample = (id: string) => {
    const book = catalogBooks.find((item) => item.id === id);
    if (book?.uploaded) {
      const owned = entitlements.items[id];
      const rented = entitlements.rentals.some((rental) => rental.bookId === id);
      const canRead = Boolean(owned?.hasEbook || owned?.hasAudio || (book.price === 0 && book.formats?.length)) || rented || Boolean(entitlements.subscription);
      if (canRead) {
        navigate(`/reader/${id}`);
      } else {
        notify('Buy, rent or subscribe to read this ebook.');
      }
      return;
    }
    addSampleToShelf(id);
    navigate(`/reader/${id}`);
  };
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(`/search?q=${encodeURIComponent(search.trim())}`);
  };

  const isAdmin = viewer?.role === 'ADMIN' || viewer?.role === 'SUPER_ADMIN';

  if (location.pathname.startsWith('/embed/whiteboard/')) {
    const embedDark = window.localStorage.getItem('readsphere-theme') === 'dark';
    return (
      <div className={`app-frame embed-frame ${embedDark ? 'theme-dark' : ''}`}>
        <Routes>
          <Route path="/embed/whiteboard/:id" element={<WhiteboardEditorPage onNotify={() => undefined} embedded />} />
          <Route path="*" element={<div className="board-state-card"><p>Whiteboard not found.</p></div>} />
        </Routes>
      </div>
    );
  }

  if (!authenticated && ['/support', '/privacy', '/terms'].includes(location.pathname)) {
    return (
      <div className="legal-frame">
        <Routes>
          <Route path="/support" element={<SupportPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
        </Routes>
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="login-shell">
        <Routes>
          <Route path="/login" element={<LoginPage onAuthenticated={() => setAuthenticated(true)} onNotify={notify} />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/space/draft/:token" element={<PublicDraftPage />} />
          <Route path="/board/shared/:token" element={<SharedWhiteboardPage />} />
          <Route path="*" element={<Navigate to="/login" replace state={{ from: location }} />} />
        </Routes>
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    );
  }

  return (
    <div className={`app-frame ${darkMode ? 'theme-dark' : ''}`}>
      <aside className="sidebar">
        <Link className="brand" to="/" aria-label="ReadSphere home">
          <span className="brand-mark"><Icon name="book" size={22} /></span>
          <span className="brand-name">readsphere<span>.</span></span>
        </Link>
        <div className="sidebar-label">YOUR LIBRARY</div>
        <nav className="side-nav" aria-label="Main navigation">
          <NavLink end to="/" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="store" />Store</NavLink>
          <NavLink to="/shelf" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="shelf" />My shelf<span className="nav-count">{new Set([...shelfIds, ...entitlements.rentals.map((rental) => rental.bookId)]).size}</span></NavLink>
          <NavLink to="/wishlist" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="heart" />Read-list<span className="nav-count">{wishlistIds.length}</span></NavLink>
          <NavLink to="/space" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="space" />Space<span className="soon-dot" /></NavLink>
          <NavLink to="/notifications" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="bell" />Notifications{unreadNotifications > 0 && <span className="nav-count">{unreadNotifications}</span>}</NavLink>
          <NavLink to="/whiteboards" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="board" />Whiteboards</NavLink>
          <NavLink to="/podcasts" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="headphones" />Podcasts</NavLink>
          {isAdmin && <NavLink to="/admin" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="list" />Admin dashboard</NavLink>}
        </nav>
        <div className="sidebar-note">
          <div className="note-icon"><Icon name="sparkle" size={17} /></div>
          <p>Make a little room<br />for a good story.</p>
          <span>One page at a time.</span>
        </div>
        <div className="sidebar-profile">
          <div className="avatar">R</div>
          <div><strong>Reader</strong><span>Signed in</span></div>
          <div className="overflow-wrap sidebar-account-menu">
            <button ref={accountMenuTriggerRef} className={`icon-button profile-menu ${accountMenuOpen ? 'active' : ''}`} aria-label="More account options" aria-expanded={accountMenuOpen} onClick={toggleAccountMenu}>···</button>
            {accountMenuOpen && createPortal(<div ref={accountMenuRef} className="overflow-menu profile-overflow-menu" aria-label="Account options" style={accountMenuPosition}>
              {accountItems.map((item) => <Link key={item.path} to={item.path} onClick={() => setAccountMenuOpen(false)}><Icon name={item.icon} size={16} />{item.label}</Link>)}
              <button type="button" onClick={() => void signOut()}><Icon name="user" size={16} />Sign out</button>
            </div>, document.body)}
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <form className="search-box" onSubmit={submitSearch} role="search">
            <Icon name="search" size={18} />
            <input ref={searchInput} aria-label="Search books" placeholder="Search books, authors, genres..." value={search} onChange={(event) => setSearch(event.target.value)} />
            <kbd>⌘ K</kbd>
          </form>
          <div className="topbar-actions">
            <div className="overflow-wrap" ref={moreMenuRef}>
              <button className={`more-button ${moreOpen ? 'active' : ''}`} aria-label="More features" aria-expanded={moreOpen} onClick={() => { setMoreOpen((open) => !open); setAccountMenuOpen(false); }}><Icon name="menu" size={18} /><span>More</span></button>
              {moreOpen && <div className="overflow-menu" aria-label="More features menu">
                {accountItems.map((item) => <Link key={item.path} to={item.path} onClick={() => setMoreOpen(false)}><Icon name={item.icon} size={16} />{item.label}</Link>)}
                <button type="button" onClick={() => void signOut()}><Icon name="user" size={16} />Sign out</button>
              </div>}
            </div>
            <Link to="/profile" className="avatar top-avatar" aria-label="Profile">R</Link>
          </div>
        </header>

        <main className="page-content">
          <Routes>
            <Route path="/" element={<StorePage catalog={catalogBooks} uploadedBooks={uploadedBooks} catalogError={catalogError} onOpenSample={openSample} wishlistIds={wishlistIds} shelfIds={shelfIds} onToggleWishlist={toggleWishlist} />} />
            <Route path="/search" element={<SearchPage catalog={uploadedBooks} wishlistIds={wishlistIds} onToggleWishlist={toggleWishlist} />} />
            <Route path="/book/:id" element={<BookDetailPage catalog={catalogBooks} shelfIds={shelfIds} wishlistIds={wishlistIds} entitlements={entitlements} isAdmin={isAdmin} onOpenSample={openSample} onToggleWishlist={toggleWishlist} onAddSample={addSampleToShelf} onNotify={notify} onCheckout={setCheckoutRequest} onDownload={(id) => void downloadBook(id).catch((error: unknown) => notify(error instanceof Error ? error.message : 'Download failed.'))} />} />
            <Route path="/reader/:id" element={<ReaderPage catalog={catalogBooks} onSave={notify} />} />
            <Route path="/shelf" element={<ShelfPage catalog={catalogBooks} ids={shelfIds} wishlistIds={wishlistIds} entitlements={entitlements} onToggleWishlist={toggleWishlist} onOpenSample={openSample} onRemoveFromShelf={removeFromShelf} onDownload={(id) => void downloadBook(id).catch((error: unknown) => notify(error instanceof Error ? error.message : 'Download failed.'))} />} />
            <Route path="/wishlist" element={<WishlistPage catalog={catalogBooks} ids={wishlistIds} onToggleWishlist={toggleWishlist} onOpenSample={openSample} />} />
            <Route path="/highlights" element={<HighlightsPage />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/goals" element={<GoalsPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/notepad" element={<NotepadPage />} />
            <Route path="/studio" element={<BookStudioPage onNotify={notify} />} />
            <Route path="/whiteboards" element={<WhiteboardsPage onNotify={notify} />} />
            <Route path="/podcasts" element={<PodcastsPage />} />
            <Route path="/whiteboard/:id" element={<WhiteboardEditorPage onNotify={notify} />} />
            <Route path="/board/shared/:token" element={<SharedWhiteboardPage />} />
            <Route path="/requests" element={<RequestsPage />} />
            <Route path="/membership" element={<SubscriptionPage onCheckout={setCheckoutRequest} />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/dictionary" element={<DictionaryPage />} />
            <Route path="/notifications" element={<NotificationsPage onUnreadChange={setUnreadNotifications} />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage darkMode={darkMode} onDarkModeChange={setDarkMode} />} />
            <Route path="/admin" element={<AdminDashboardPage isAdmin={isAdmin} />} />
            <Route path="/admin/payouts" element={<AdminPayoutsPage isAdmin={isAdmin} />} />
            <Route path="/admin/reports" element={<AdminReportsPage isAdmin={isAdmin} />} />
            <Route path="/admin/refunds" element={<AdminRefundsPage isAdmin={isAdmin} />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/space" element={<SpacePage onNotify={notify} onCheckout={setCheckoutRequest} refreshTick={spaceRefreshTick} isAdmin={isAdmin} viewerId={viewer?.id} />} />
            <Route path="/space/draft/:token" element={<PublicDraftPage />} />
            <Route path="/checkout/success" element={<CheckoutSuccessPage onCompleted={completeCheckout} />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <NavLink end to="/"><Icon name="store" size={21} /><span>Store</span></NavLink>
        <NavLink to="/shelf"><Icon name="shelf" size={21} /><span>Shelf</span></NavLink>
        <NavLink to="/wishlist"><Icon name="heart" size={21} /><span>Saved</span></NavLink>
        <NavLink to="/space"><Icon name="space" size={21} /><span>Space</span></NavLink>
        <NavLink to="/whiteboards"><Icon name="board" size={21} /><span>Boards</span></NavLink>
      </nav>
      {checkoutRequest && <CheckoutModal request={checkoutRequest} onClose={() => setCheckoutRequest(null)} onCompleted={completeCheckout} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function SectionHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return <div className="section-heading"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2></div>{action}</div>;
}

function BookCard({ book, saved, onToggleWishlist, reason }: { book: Book; saved: boolean; onToggleWishlist: (id: string) => void; reason?: string }) {
  return (
    <article className="book-card">
      <div className="book-card-cover-wrap">
        <Link to={`/book/${book.id}`} className="book-cover-link" aria-label={`View ${book.title}`}>
          <BookCover book={book} />
        </Link>
        <button className={`save-button ${saved ? 'saved' : ''}`} aria-label={saved ? `Remove ${book.title} from read-list` : `Add ${book.title} to read-list`} aria-pressed={saved} onClick={() => onToggleWishlist(book.id)}><Icon name="heart" size={17} /></button>
      </div>
      <div className="book-card-copy">
        <span className="book-genre">{book.genre}</span>
        <Link className="book-card-title" to={`/book/${book.id}`}>{book.title}</Link>
        <span className="book-author">{book.author}</span>
        {reason && <span className="recommendation-reason">{reason}</span>}
        <div className="book-meta"><span className="rating">{book.rating ? <><span aria-hidden="true">★</span> {book.rating.toFixed(1)}</> : 'New'}</span><span>{book.readTime}</span></div>
        <span className="catalog-price">{formatBookPrice(book)}{book.audiobookPrice != null && <small> · Audio {formatBookPrice(book, book.audiobookPrice, book.audiobookPriceInr)}</small>}</span>
      </div>
    </article>
  );
}

function BookRow({ title, eyebrow, items, wishlistIds, onToggleWishlist, action, reasons }: {
  title: string; eyebrow?: string; items: Book[]; wishlistIds: string[]; onToggleWishlist: (id: string) => void; action?: ReactNode; reasons?: Record<string, string>;
}) {
  return (
    <section className="book-row-section">
      <SectionHeading eyebrow={eyebrow} title={title} action={action} />
      <div className="book-grid">
        {items.map((book) => <BookCard key={book.id} book={book} saved={wishlistIds.includes(book.id)} onToggleWishlist={onToggleWishlist} reason={reasons?.[book.id]} />)}
      </div>
    </section>
  );
}

function StorePage({ catalog, uploadedBooks, catalogError, onOpenSample, wishlistIds, shelfIds, onToggleWishlist }: { catalog: Book[]; uploadedBooks: Book[]; catalogError: string; onOpenSample: (id: string) => void; wishlistIds: string[]; shelfIds: string[]; onToggleWishlist: (id: string) => void }) {
  const featured = catalog.find((book) => book.featured) ?? catalog[0];
  const recentBook = catalog.find((book) => shelfIds.includes(book.id));
  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null);
  useEffect(() => {
    let active = true;
    apiJson<DiscoveryResult>('/search/recommendations')
      .then((result) => { if (active) setDiscovery(result); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const serverRecommendations = (discovery?.items ?? [])
    .map((item) => ({ book: catalog.find((book) => book.id === item.bookId), reason: item.reason }))
    .filter((entry): entry is { book: Book; reason: string } => Boolean(entry.book));
  const localRecommendations = recentBook
    ? catalog.filter((book) => book.id !== recentBook.id && (book.genre === recentBook.genre || book.author === recentBook.author)).slice(0, 4)
    : catalog.filter((book) => book.rating >= 4.8).slice(0, 4);
  const recommendations = serverRecommendations.length
    ? serverRecommendations.map((entry) => entry.book)
    : localRecommendations;
  const recommendationReasons = Object.fromEntries(serverRecommendations.map((entry) => [entry.book.id, entry.reason]));
  const personalized = discovery?.mode === 'personalized' || Boolean(recentBook);
  const moodTiles = MOODS
    .map((mood) => ({ ...mood, count: uploadedBooks.filter((book) => matchesMood(book, mood.id)).length }))
    .filter((mood) => mood.count > 0);
  if (!featured) return (
    <div className="store-page">
      {catalogError && <div className="catalog-status" role="status">{catalogError}</div>}
      <div className="empty-state"><span className="empty-icon"><Icon name="book" size={24} /></span><h2>No books in the store yet</h2><p>Books uploaded by an admin will appear here.</p></div>
    </div>
  );
  return (
    <div className="store-page">
      <div className="demo-banner"><span className="demo-pulse" /> Preview edition <span className="banner-divider">·</span> Browse books uploaded to the library; uploaded ebooks support secure checkout.</div>
      {catalogError && <div className="catalog-status" role="status">{catalogError}</div>}
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow hero-eyebrow"><Icon name="sparkle" size={14} /> THE SUNDAY EDITION</span>
          <h1>Find a story<br />that <em>stays</em> with you.</h1>
          <p>Thoughtful reads for curious minds. Take your time, find your next favorite, and make reading feel like yours again.</p>
          <div className="hero-actions">
            <Link to="/search" className="button button-dark">Explore the collection <span>↗</span></Link>
            <button className="button button-quiet" onClick={() => onOpenSample(featured.id)}>Read a free sample</button>
          </div>
          <div className="hero-proof"><div className="reader-stack"><span>M</span><span>A</span><span>J</span><span>+</span></div><span>A slower, more thoughtful way to read</span></div>
        </div>
        <div className="hero-art">
          <div className="hero-sun" />
          <div className="hero-plant plant-left"><i /><i /><i /></div>
          <div className="hero-plant plant-right"><i /><i /><i /></div>
          <div className="hero-book"><BookCover book={featured} size="large" /></div>
          <div className="hero-caption"><span className="caption-line" /> A reader favorite <span className="caption-star">✳</span></div>
          <div className="hero-rating"><span>★</span><strong>{featured.rating.toFixed(1)}</strong><small>community rating</small></div>
        </div>
      </section>

      <div className="stats-strip">
        <div><strong>Made for readers</strong><span>A calm corner of the internet</span></div>
        <div><strong>Read at your pace</strong><span>Pick up where you left off</span></div>
        <div><strong>Stories with care</strong><span>Independent, original titles</span></div>
      </div>

      {uploadedBooks.length > 0 && <BookRow eyebrow="JUST ADDED" title="New in the library" items={uploadedBooks} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} action={<Link className="text-link" to="/search">Browse all titles <span>↗</span></Link>} />}
      <BookRow eyebrow="PICKED FOR YOU" title="A good place to begin" items={catalog.slice(0, 4)} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} action={<Link className="text-link" to="/search">See all books <span>↗</span></Link>} />
      <BookRow eyebrow={personalized ? (recentBook ? `BECAUSE YOU READ ${recentBook.title.toUpperCase()}` : 'PICKED FOR YOU') : 'READER FAVORITES'} title={personalized ? 'A few more in that spirit' : 'Readers are loving these'} items={recommendations.length ? recommendations : catalog.filter((book) => book.id !== recentBook?.id).slice(0, 4)} reasons={recommendationReasons} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} />

      {moodTiles.length > 0 && <section className="genre-section">
        <SectionHeading eyebrow="FOLLOW YOUR CURIOSITY" title="Browse by mood" />
        <div className="genre-grid">
          {moodTiles.slice(0, 6).map((mood, index) => (
            <Link key={mood.id} to={`/search?mood=${encodeURIComponent(mood.id)}`} className={`genre-tile genre-${index + 1}`}>
              <span className="genre-number">0{index + 1}</span><span>{mood.label}<small className="genre-count">{mood.count} {mood.count === 1 ? 'book' : 'books'}</small></span><span className="genre-arrow">↗</span>
            </Link>
          ))}
        </div>
      </section>}

      <BookRow eyebrow="A LITTLE SOMETHING DIFFERENT" title="Stories for the in-between" items={catalog.filter((book) => !book.featured).slice(4)} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} />
      <footer className="page-footer"><span>readsphere<span className="brand-period">.</span></span><span>Read something that matters to you.</span><span>Preview edition · 2026</span></footer>
    </div>
  );
}

type AccountSearchPassage = {
  id: string;
  kind: 'HIGHLIGHT' | 'QUOTE';
  bookId: string;
  bookTitle: string;
  chapter: string;
  text: string;
};

type AccountSearchNote = {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  bookTitle: string | null;
  bookId: string | null;
};

type AccountSearchResult = {
  query: string;
  books: { id: string; title: string; author: string; genre: string; access: 'owned' | 'rental' }[];
  passages: AccountSearchPassage[];
  notes: AccountSearchNote[];
};

function SearchPage({ catalog, wishlistIds, onToggleWishlist }: { catalog: Book[]; wishlistIds: string[]; onToggleWishlist: (id: string) => void }) {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const trimmedQuery = query.trim();
  const genre = params.get('genre') ?? '';
  const mood = MOODS.find((item) => item.id === params.get('mood')) ?? null;
  const [mode, setMode] = useState<'title' | 'author' | 'genre' | 'story' | 'library'>('title');
  const [sort, setSort] = useState('recommended');
  const [storyResult, setStoryResult] = useState<DiscoveryResult | null>(null);
  const [storyLoading, setStoryLoading] = useState(false);
  const [storyError, setStoryError] = useState('');

  useEffect(() => {
    if (mode !== 'story') return;
    let active = true;
    apiJson<AiQuota>('/ai/usage').then((result) => { if (active) setAiQuota(result); }).catch(() => undefined);
    return () => { active = false; };
  }, [mode, storyResult, storyError]);
  const [accountResult, setAccountResult] = useState<AccountSearchResult | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [aiQuota, setAiQuota] = useState<AiQuota | null>(null);
  const genreOptions = useMemo(() => [...new Set(catalog.map((book) => book.genre).filter(Boolean))], [catalog]);

  useEffect(() => {
    if (mode !== 'library' || !trimmedQuery) {
      setAccountResult(null);
      setAccountLoading(false);
      setAccountError('');
      return;
    }
    let active = true;
    setAccountLoading(true);
    setAccountError('');
    const timer = window.setTimeout(() => {
      apiJson<AccountSearchResult>(`/me/search?q=${encodeURIComponent(trimmedQuery)}`)
        .then((result) => { if (active) setAccountResult(result); })
        .catch((cause: unknown) => {
          if (active) setAccountError(cause instanceof Error ? cause.message : 'Could not search your library.');
        })
        .finally(() => { if (active) setAccountLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [mode, trimmedQuery]);

  useEffect(() => {
    if (mode !== 'story' || !trimmedQuery) {
      setStoryResult(null);
      setStoryLoading(false);
      setStoryError('');
      return;
    }
    let active = true;
    setStoryLoading(true);
    setStoryError('');
    setStoryResult(null);
    const timer = window.setTimeout(() => {
      apiJson<DiscoveryResult>('/search/story', { method: 'POST', body: JSON.stringify({ query: trimmedQuery }) })
        .then((result) => { if (active) setStoryResult(result); })
        .catch((cause: unknown) => {
          if (active) setStoryError(cause instanceof Error ? cause.message : 'AI story search is unavailable.');
        })
        .finally(() => { if (active) setStoryLoading(false); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [mode, trimmedQuery]);

  const baseFiltered = useMemo(() => {
    return catalog.filter((book) => {
      const haystack = mode === 'author' ? book.author : mode === 'genre' ? book.genre : mode === 'story' ? `${book.description} ${book.tagline} ${book.genre}` : book.title;
      const matchesQuery = !query || haystack.toLowerCase().includes(query.toLowerCase());
      const matchesGenre = !genre || book.genre === genre;
      const matchesMoodFilter = !mood || matchesMood(book, mood.id);
      return matchesQuery && matchesGenre && matchesMoodFilter;
    });
  }, [catalog, query, genre, mood, mode]);

  const storyEntries = useMemo(() => {
    if (mode !== 'story' || !trimmedQuery || !storyResult) return null;
    return storyResult.items
      .map((item) => ({ book: catalog.find((book) => book.id === item.bookId), reason: item.reason }))
      .filter((entry): entry is { book: Book; reason: string } => {
        const book = entry.book;
        return book !== undefined
          && (!genre || book.genre === genre)
          && (!mood || matchesMood(book, mood.id));
      });
  }, [catalog, genre, mode, mood, storyResult, trimmedQuery]);

  const results = useMemo(() => {
    const filtered = mode === 'story' && /active membership|subscription tokens/i.test(storyError)
      ? []
      : storyEntries ? storyEntries.map((entry) => entry.book) : baseFiltered;
    if (sort === 'rating') return [...filtered].sort((a, b) => b.rating - a.rating);
    if (sort === 'title') return [...filtered].sort((a, b) => a.title.localeCompare(b.title));
    return filtered;
  }, [baseFiltered, mode, sort, storyEntries, storyError]);

  const reasonFor = (id: string) => storyEntries?.find((entry) => entry.book.id === id)?.reason;
  const aiBlocked = mode === 'story' && /active membership|subscription tokens/i.test(storyError);
  let storyNote = '';
  if (mode === 'story') {
    if (!trimmedQuery) storyNote = 'AI story search needs an active membership and uses one AI token from your plan for each search.';
    else if (storyLoading) storyNote = 'Reading the catalog for story matches…';
    else if (storyError) storyNote = aiBlocked ? storyError : `${storyError} Showing local catalog matches.`;
    else if (storyResult?.message) storyNote = storyResult.message;
    else if (storyResult?.mode === 'ai') storyNote = storyResult.items.length
      ? 'AI story search matched these books to your request.'
      : 'AI story search found no matching books. Try a different idea.';
    else if (storyResult?.mode === 'local') storyNote = storyResult.items.length
      ? 'Story search used local catalog matching.'
      : 'No local catalog matches found. Try a different idea.';
  }
  if (mode === 'story' && aiQuota && !aiBlocked) storyNote = `${storyNote} ${aiQuotaMessage(aiQuota)}`;

  return (
    <div className="listing-page">
      <div className="page-intro"><span className="eyebrow">THE BOOKSHELF</span><h1>{mood ? mood.label : genre || (query ? 'Search results' : 'Explore the collection')}</h1><p>{mood ? `${mood.hint}. Books that fit this mood.` : 'Good books for wherever your mind wants to wander.'}</p></div>
      <div className="search-modes" role="tablist" aria-label="Search type">{([{ id: 'title', label: 'Title' }, { id: 'author', label: 'Author' }, { id: 'genre', label: 'Genre' }, { id: 'story', label: 'AI story search' }, { id: 'library', label: 'My library' }] as const).map((item) => <button key={item.id} role="tab" aria-selected={mode === item.id} className={mode === item.id ? 'active' : ''} onClick={() => setMode(item.id)}>{item.label}</button>)}</div>
      {mode === 'story' && <div className="ai-preview-note"><Icon name="sparkle" size={16} /> {storyNote}</div>}
      {mode === 'library' && <AccountSearchResults query={trimmedQuery} loading={accountLoading} error={accountError} result={accountResult} />}
      {mode !== 'library' && <div className="filter-bar">
        <div className="filter-chips">
          <button className={`filter-chip ${!genre && !mood ? 'selected' : ''}`} onClick={() => setParams(query ? { q: query } : {})}>All books</button>
          {mood && <button className="filter-chip selected" onClick={() => setParams(query ? { q: query } : {})}>{mood.label} ✕</button>}
          {genreOptions.map((item) => <button key={item} className={`filter-chip ${genre === item ? 'selected' : ''}`} onClick={() => setParams({ ...(query ? { q: query } : {}), genre: item })}>{item}</button>)}
        </div>
        <label className="sort-control">Sort by <select value={sort} onChange={(event) => setSort(event.target.value)}><option value="recommended">Recommended</option><option value="rating">Top rated</option><option value="title">Title A–Z</option></select></label>
      </div>}
      {mode !== 'library' && (results.length ? <div className="book-grid search-grid">{results.map((book) => <BookCard key={book.id} book={book} saved={wishlistIds.includes(book.id)} onToggleWishlist={onToggleWishlist} reason={reasonFor(book.id)} />)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name={aiBlocked ? 'sparkle' : 'search'} size={24} /></span><h2>{aiBlocked ? 'AI story search is locked' : 'No books found'}</h2>{aiBlocked ? <p>{storyError}</p> : <p>{mode === 'story' ? 'Try a different story idea, or clear the filters.' : 'Try a different title, author, or genre.'}</p>}{aiBlocked ? <Link className="button button-outline" to="/membership">View memberships</Link> : <button className="button button-outline" onClick={() => setParams({})}>Clear filters</button>}</div>)}
    </div>
  );
}

function AccountSearchResults({ query, loading, error, result }: { query: string; loading: boolean; error: string; result: AccountSearchResult | null }) {
  if (!query) {
    return <p className="account-search-status">Type a word or phrase to search your library books, saved highlights, quotes and notes.</p>;
  }
  if (loading) return <p className="account-search-status">Searching your library…</p>;
  if (error) return <p className="account-search-error" role="alert">{error}</p>;
  if (!result) return null;
  const total = result.books.length + result.passages.length + result.notes.length;
  if (total === 0) {
    return <p className="account-search-status">No library books, highlights, quotes or notes match “{query}”.</p>;
  }
  return (
    <div className="account-search">
      {result.books.length > 0 && (
        <section className="account-search-section">
          <h2>In your library</h2>
          <div className="account-search-list">
            {result.books.map((book) => (
              <Link key={book.id} to={`/book/${book.id}`} className="account-search-book">
                <strong>{book.title}</strong>
                <small>{book.author} · {book.genre} · {book.access === 'rental' ? 'Active rental' : 'Owned'}</small>
              </Link>
            ))}
          </div>
        </section>
      )}
      {result.passages.length > 0 && (
        <section className="account-search-section">
          <h2>Highlights &amp; quotes</h2>
          <div className="saved-list">
            {result.passages.map((item) => (
              <article className={`saved-passage ${item.kind === 'QUOTE' ? 'quote-passage' : 'highlight-sage'}`} key={item.id}>
                <span className="eyebrow">{item.kind === 'QUOTE' ? 'QUOTE' : 'HIGHLIGHT'} · {item.bookTitle.toUpperCase()}{item.chapter ? ` · ${item.chapter.toUpperCase()}` : ''}</span>
                <blockquote>“{item.text}”</blockquote>
                <div className="passage-actions"><Link to={`/reader/${item.bookId}`}>Open in reader ↗</Link></div>
              </article>
            ))}
          </div>
          <Link to="/highlights" className="account-search-more">All highlights</Link>
        </section>
      )}
      {result.notes.length > 0 && (
        <section className="account-search-section">
          <h2>Notes</h2>
          <div className="saved-list">
            {result.notes.map((note) => (
              <article className="saved-passage" key={note.id}>
                <span className="eyebrow">{note.bookTitle ? note.bookTitle.toUpperCase() : 'NOTE'}</span>
                <strong>{note.title}</strong>
                {note.subtitle && <p>{note.subtitle}</p>}
                {note.body && <p>{note.body.length > 240 ? `${note.body.slice(0, 240)}…` : note.body}</p>}
                <div className="passage-actions"><Link to="/notepad">Open in notepad ↗</Link></div>
              </article>
            ))}
          </div>
          <Link to="/notepad" className="account-search-more">Open notepad</Link>
        </section>
      )}
    </div>
  );
}

function BookDetailPage({ catalog, shelfIds, wishlistIds, entitlements, isAdmin, onOpenSample, onToggleWishlist, onAddSample, onNotify, onCheckout, onDownload }: {
  catalog: Book[]; shelfIds: string[]; wishlistIds: string[]; entitlements: Entitlements; isAdmin: boolean; onOpenSample: (id: string) => void; onToggleWishlist: (id: string) => void; onAddSample: (id: string) => void; onNotify: (message: string) => void; onCheckout: (request: CheckoutRequest) => void; onDownload: (id: string) => void;
}) {
  const { id } = useParams();
  const book = catalog.find((item) => item.id === id);
  if (!book) return <NotFoundPage />;
  const isOnShelf = shelfIds.includes(book.id);
  const related = catalog.filter((item) => item.id !== book.id && item.genre === book.genre).slice(0, 3);
  return <BookDetailContent key={book.id} book={book} isOnShelf={isOnShelf} related={related} wishlistIds={wishlistIds} entitlements={entitlements} isAdmin={isAdmin} onOpenSample={onOpenSample} onToggleWishlist={onToggleWishlist} onAddSample={onAddSample} onNotify={onNotify} onCheckout={onCheckout} onDownload={onDownload} />;
}

function BookDetailContent({ book, isOnShelf, related, wishlistIds, entitlements, isAdmin, onOpenSample, onToggleWishlist, onAddSample, onNotify, onCheckout, onDownload }: {
  book: Book; isOnShelf: boolean; related: Book[]; wishlistIds: string[]; entitlements: Entitlements; isAdmin: boolean; onOpenSample: (id: string) => void; onToggleWishlist: (id: string) => void; onAddSample: (id: string) => void; onNotify: (message: string) => void; onCheckout: (request: CheckoutRequest) => void; onDownload: (id: string) => void;
}) {
  const ownedItem = entitlements.items[book.id];
  const subscribed = Boolean(entitlements.subscription);
  const ebookRental = entitlements.rentals.find((rental) => rental.bookId === book.id && rental.kind === 'EBOOK');
  const audioRental = entitlements.rentals.find((rental) => rental.bookId === book.id && rental.kind === 'AUDIO');
  const freeBook = book.uploaded && book.price === 0 && Boolean(book.formats?.length);
  const ownsEbook = Boolean(ownedItem?.hasEbook) || subscribed || Boolean(ebookRental) || freeBook;
  const ownsAudio = Boolean(ownedItem?.hasAudio) || subscribed || Boolean(audioRental);
  const canRead = book.uploaded ? Boolean(isOnShelf || ownsEbook || ownsAudio) : true;
  const [rating, setRating] = useState(0);
  const [ratingSummary, setRatingSummary] = useState({ average: 0, count: 0 });
  const [comment, setComment] = useState('');
  const [comments, setComments] = useState<{ id: string; body: string; createdAt: string; author: { id: string; name: string }; mine: boolean }[]>([]);
  const [communityError, setCommunityError] = useState('');
  useEffect(() => {
    let active = true;
    setCommunityError('');
    Promise.all([
      apiJson<{ average: number; count: number; mine: number | null }>(`/books/${encodeURIComponent(book.id)}/ratings`),
      apiJson<{ id: string; body: string; createdAt: string; author: { id: string; name: string }; mine: boolean }[]>(`/books/${encodeURIComponent(book.id)}/comments`),
    ]).then(([summary, list]) => {
      if (!active) return;
      setRating(summary.mine ?? 0);
      setRatingSummary({ average: summary.average, count: summary.count });
      setComments(list);
    }).catch((cause: unknown) => {
      if (active) setCommunityError(cause instanceof Error ? cause.message : 'Could not load ratings and comments.');
    });
    return () => { active = false; };
  }, [book.id]);
  const rateBook = async (value: number) => {
    try {
      const summary = await apiJson<{ average: number; count: number; mine: number | null }>(`/books/${encodeURIComponent(book.id)}/ratings`, { method: 'PUT', body: JSON.stringify({ rating: value }) });
      setRating(summary.mine ?? value);
      setRatingSummary({ average: summary.average, count: summary.count });
      setCommunityError('');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not save your rating.');
    }
  };
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [preview, setPreview] = useState<{ title: string; label: string; text: string; format: string } | null>(null);
  const togglePreview = async () => {
    if (previewOpen) {
      setPreviewOpen(false);
      return;
    }
    setPreviewOpen(true);
    if (preview) return;
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const result = await apiJson<{ title: string; label: string; text: string; format: string }>(`/books/${encodeURIComponent(book.id)}/preview`);
      setPreview(result);
    } catch (cause) {
      setPreviewError(cause instanceof Error ? cause.message : 'Could not load the preview.');
    } finally {
      setPreviewLoading(false);
    }
  };
  const [rentalType, setRentalType] = useState<'ebook' | 'audio'>('ebook');
  const [rentalDays, setRentalDays] = useState(7);
  const [rentalOpen, setRentalOpen] = useState(false);
  const [rentalQuote, setRentalQuote] = useState<{ priceCents: number; priceInrCents: number; currency: string; estimatedWords: number } | null>(null);
  const [rentalError, setRentalError] = useState('');
  const [rentalLoading, setRentalLoading] = useState(false);
  useEffect(() => {
    if (!rentalOpen || !book.uploaded) {
      setRentalQuote(null);
      setRentalError('');
      return;
    }
    let active = true;
    setRentalLoading(true);
    setRentalError('');
    apiJson<{ priceCents: number; priceInrCents: number; currency: string; estimatedWords: number }>(`/books/${encodeURIComponent(book.id)}/rental-quote?kind=${rentalType === 'audio' ? 'AUDIO' : 'EBOOK'}&days=${rentalDays}`)
      .then((quote) => { if (active) setRentalQuote(quote); })
      .catch((cause: unknown) => { if (active) { setRentalQuote(null); setRentalError(cause instanceof Error ? cause.message : 'Could not get the rental price.'); } })
      .finally(() => { if (active) setRentalLoading(false); });
    return () => { active = false; };
  }, [book.id, book.uploaded, rentalOpen, rentalType, rentalDays]);
  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    const body = comment.trim();
    if (!body) return;
    if (/<\s*(img|video|audio|iframe)|!\[[^\]]*\]\s*\(|data:image/i.test(body)) {
      onNotify('Comments accept text only; media and embedded content are not allowed.');
      return;
    }
    try {
      const created = await apiJson<{ id: string; body: string; createdAt: string; author: { id: string; name: string }; mine: boolean }>(`/books/${encodeURIComponent(book.id)}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: body.slice(0, 2000) }),
      });
      setComments((current) => [created, ...current]);
      setComment('');
      setCommunityError('');
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not post your comment.');
    }
  };
  const deleteComment = async (id: string) => {
    if (!window.confirm('Delete this comment?')) return;
    try {
      await apiJson(`/books/${encodeURIComponent(book.id)}/comments/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setComments((current) => current.filter((item) => item.id !== id));
    } catch (cause) {
      onNotify(cause instanceof Error ? cause.message : 'Could not delete the comment.');
    }
  };
  const shownRating = ratingSummary.count > 0 ? ratingSummary.average : book.rating;
  const shownRatingCount = ratingSummary.count > 0 ? ratingSummary.count : book.ratingCount;
  return (
    <div className="detail-page">
      <Link to="/" className="back-link"><Icon name="arrow" size={17} /> Back to discover</Link>
      <section className="detail-main">
        <div className="detail-cover-wrap"><BookCover book={book} size="large" /><span className="cover-shadow" /></div>
        <div className="detail-info">
          <span className="eyebrow">{book.genre.toUpperCase()} <span className="eyebrow-dot">·</span> EDITOR'S PICK</span>
          <h1>{book.title}</h1>
          <p className="detail-author">by <span>{book.author}</span></p>
          {shownRating > 0 && <div className="detail-rating"><span>★</span> <strong>{shownRating.toFixed(1)}</strong><span className="rating-divider">/</span><span>{shownRatingCount} reader ratings</span></div>}
          <p className="detail-tagline">{book.tagline}</p>
          <p className="detail-description">{book.description}</p>
          <div className="detail-facts"><span><Icon name="clock" size={16} /> {book.readTime}</span>{book.wordCount > 0 && <span><Icon name="book" size={16} /> ~{book.wordCount.toLocaleString()} words</span>}{book.formats?.length ? <span><Icon name="book" size={16} /> {book.formats.join(' · ')}</span> : <span><Icon name="headphones" size={16} /> Audio planned</span>}</div>
          <div className="detail-actions">
            {book.uploaded
              ? canRead
                ? <button className="button button-dark" onClick={() => onOpenSample(book.id)}>{audioRental && !ownsEbook ? 'Read audiobook' : 'Read ebook'} <span>↗</span></button>
                : <button className="button button-outline" onClick={() => void togglePreview()}>{previewOpen ? 'Hide free preview' : 'Read free preview'}</button>
              : <button className="button button-dark" onClick={() => onOpenSample(book.id)}>{isOnShelf ? 'Continue sample' : 'Read free sample'} <span>↗</span></button>}
            <button className={`button button-outline ${wishlistIds.includes(book.id) ? 'wishlisted' : ''}`} onClick={() => onToggleWishlist(book.id)}><Icon name="heart" size={17} /> {wishlistIds.includes(book.id) ? 'Saved' : 'Add to read-list'}</button>
          </div>
          {!isAdmin && <div className="book-report-row"><ReportButton targetType="BOOK" targetId={book.id} label="Report this book" className="quiet-text-button" /></div>}
          {book.uploaded && !canRead && <p className="catalog-preview-note">Read the free preview first. Buy or rent this ebook to open it in your library.</p>}
          {book.uploaded && !canRead && previewOpen && <section className="book-preview-panel" aria-label="Free preview">
            <span className="eyebrow">FREE PREVIEW{preview?.label ? ` · ${preview.label.toUpperCase()}` : ''}</span>
            {previewLoading ? <p>Loading preview…</p> : previewError ? <p role="alert">{previewError}</p> : preview ? <div className="book-preview-text">{preview.text.split('\n').filter((line) => line.trim()).map((line, index) => <p key={index}>{line}</p>)}</div> : null}
            <p className="book-preview-note">First pages of the book. Buy or rent to read the full book.</p>
          </section>}
          {book.uploaded && canRead && !ownedItem && (subscribed || ebookRental || audioRental) && <p className="catalog-preview-note">{subscribed ? 'Included with your active membership.' : `Access ends ${new Date((ebookRental ?? audioRental)!.expiresAt).toLocaleDateString()}.`}</p>}
          {freeBook && !ownedItem && <p className="catalog-preview-note">Free edition published from Book Studio.</p>}
          <div className="purchase-options">
            {book.uploaded ? (
              !ownsEbook
                ? <button onClick={() => onCheckout({ kind: 'EBOOK', book, title: book.title, prices: bookPrices(book) })}><Icon name="book" size={16} /><span><strong>Buy ebook</strong><small>{formatBookPrice(book)}</small></span></button>
                : ownedItem?.hasEbook || ebookRental || freeBook
                  ? <button onClick={() => onOpenSample(book.id)}><Icon name="book" size={16} /><span><strong>Read ebook</strong><small>{freeBook && !ownedItem?.hasEbook ? 'Free edition · EPUB' : ebookRental && !ownedItem?.hasEbook ? `Rented until ${new Date(ebookRental.expiresAt).toLocaleDateString()}` : 'Owned · PDF / EPUB'}</small></span></button>
                  : <button onClick={() => onOpenSample(book.id)}><Icon name="book" size={16} /><span><strong>Read ebook</strong><small>Included with membership</small></span></button>
            ) : <button disabled><Icon name="book" size={16} /><span><strong>Buy ebook</strong><small>Checkout unavailable for preview titles</small></span></button>}
            {book.uploaded && !ownsEbook && book.price > 0 && <button onClick={() => { setRentalType('ebook'); setRentalOpen((open) => !open); }}><Icon name="clock" size={16} /><span><strong>Rent to read</strong><small>{ebookRental ? `Rented until ${new Date(ebookRental.expiresAt).toLocaleDateString()}` : 'Price based on length'}</small></span></button>}
            {book.uploaded && book.audiobookPrice != null && (
              !ownsAudio
                ? <button onClick={() => onCheckout({ kind: 'AUDIOBOOK', book, title: `${book.title} audiobook`, prices: bookPrices(book, book.audiobookPrice as number, book.audiobookPriceInr) })}><Icon name="headphones" size={16} /><span><strong>Buy audiobook</strong><small>{formatBookPrice(book, book.audiobookPrice, book.audiobookPriceInr)}</small></span></button>
                : ownedItem?.hasAudio || audioRental
                  ? <button onClick={() => onOpenSample(book.id)}><Icon name="headphones" size={16} /><span><strong>Audiobook</strong><small>{audioRental && !ownedItem?.hasAudio ? `Rented until ${new Date(audioRental.expiresAt).toLocaleDateString()}` : 'Owned · open reader'}</small></span></button>
                  : <button onClick={() => onOpenSample(book.id)}><Icon name="headphones" size={16} /><span><strong>Read aloud</strong><small>Included with membership</small></span></button>
            )}
            {book.uploaded && book.audiobookPrice != null && !ownsAudio && <button onClick={() => { setRentalType('audio'); setRentalOpen((open) => !open); }}><Icon name="headphones" size={16} /><span><strong>Rent audiobook</strong><small>Temporary access</small></span></button>}
            {!book.uploaded && <button disabled><Icon name="clock" size={16} /><span><strong>Rent to read</strong><small>Preview titles · rental not available</small></span></button>}
          </div>
          {rentalOpen && <div className="rental-quote">
            <div><span className="eyebrow">{rentalType === 'ebook' ? 'EBOOK RENTAL' : 'AUDIOBOOK RENTAL'}</span><strong>{rentalQuote ? `~${rentalQuote.estimatedWords.toLocaleString()} words` : 'Length-based price'}</strong></div>
            <label>Access<select value={rentalDays} onChange={(event) => setRentalDays(Number(event.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option></select></label>
            <div className="rental-price"><small>{rentalLoading ? 'Calculating…' : 'Rental price (USD · INR)'}</small><strong>{rentalQuote ? formatDualMoney(rentalQuote.priceCents, rentalQuote.priceInrCents) : '—'}</strong></div>
            {rentalError && <p className="catalog-preview-note" role="alert">{rentalError}</p>}
            <button className="button button-dark" disabled={!rentalQuote || rentalLoading} onClick={() => { if (!rentalQuote) return; onCheckout({ kind: rentalType === 'ebook' ? 'RENT_EBOOK' : 'RENT_AUDIO', book, days: rentalDays, title: `${book.title} — ${rentalDays}-day ${rentalType === 'audio' ? 'audiobook' : 'ebook'} rental`, prices: { USD: rentalQuote.priceCents, INR: rentalQuote.priceInrCents } }); }}>Continue <span>↗</span></button>
            <small className="rental-disclaimer">Price is based on book length and capped at 60% of the full price. Access ends when the rental period ends.</small>
          </div>}
          <div className="commerce-note"><span className="commerce-lock">i</span><span>{book.uploaded ? 'Secure checkout supports purchases, length-based rentals and membership. Card payments and UPI are available where configured.' : 'This is a preview title; checkout is unavailable and no payment will be taken.'}</span></div>
          {!book.uploaded && !isOnShelf && <button className="quiet-text-button" onClick={() => onAddSample(book.id)}>Add sample to my demo shelf</button>}
        </div>
      </section>
      <section className="book-community">
        {communityError && <p className="catalog-preview-note" role="alert">{communityError}</p>}
        <div className="rating-panel"><span className="eyebrow">YOUR READING EXPERIENCE</span><h2>Rate this book</h2><p>{ratingSummary.count > 0 ? `${ratingSummary.average.toFixed(1)} average from ${ratingSummary.count} reader rating${ratingSummary.count === 1 ? '' : 's'}. ` : 'Be the first to rate this book. '}Your rating is shared with other readers.</p><div className="star-picker" role="radiogroup" aria-label="Rate this book">{[1,2,3,4,5].map((star) => <button key={star} role="radio" aria-checked={rating === star} aria-label={`${star} star${star > 1 ? 's' : ''}`} className={rating >= star ? 'chosen' : ''} onClick={() => void rateBook(star)}>{rating >= star ? '★' : '☆'}</button>)}</div></div>
        <div className="comments-panel"><span className="eyebrow">A TEXT-ONLY CONVERSATION</span><h2>Reader comments</h2><form className="comment-form" onSubmit={(event) => void submitComment(event)}><textarea maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="What did this story make you think about?" aria-label="Write a comment" /><div><span>{comment.length}/2,000 · Text only</span><button className="button button-dark" type="submit">Post comment</button></div></form>{comments.map((item) => <article className="reader-comment" key={item.id}><span className="avatar">{item.author.name.charAt(0).toUpperCase()}</span><div><strong>{item.author.name} · {new Date(item.createdAt).toLocaleDateString()}</strong><p>{item.body}</p>{(item.mine || isAdmin) && <button className="reader-comment-delete" onClick={() => void deleteComment(item.id)}>Delete comment</button>}{!item.mine && <ReportButton targetType="COMMENT" targetId={item.id} label="Report comment" className="reader-comment-report" />}</div></article>)}</div>
      </section>
      <section className="book-ai-preview"><div><span className="eyebrow"><Icon name="sparkle" size={14} /> READING COMPANION</span><h2>Curious about the story?</h2><p>Ask about characters, themes, or a passage. Spoiler-safe mode stops at your saved reading position, and answers show the sources they use.</p></div><BookChatPanel book={book} /></section>
      <section className="detail-extra"><div className="detail-extra-copy"><span className="eyebrow">A NOTE FROM THE EDITORS</span><h2>For the days when<br />you want to get lost.</h2><p>We think the best stories meet you where you are, then leave you somewhere new. This one does both.</p></div><div className="quote-card"><span className="quote-mark">“</span><p>{book.tagline}</p><span>— from the ReadSphere editors</span></div></section>
      {related.length > 0 && <BookRow eyebrow="KEEP EXPLORING" title="More in this corner" items={related} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} />}
    </div>
  );
}

function ShelfPage({ catalog, ids, wishlistIds, entitlements, onToggleWishlist, onOpenSample, onRemoveFromShelf, onDownload }: { catalog: Book[]; ids: string[]; wishlistIds: string[]; entitlements: Entitlements; onToggleWishlist: (id: string) => void; onOpenSample: (id: string) => void; onRemoveFromShelf: (id: string) => void; onDownload: (id: string) => void }) {
  const [activeTab, setActiveTab] = useState<'shelf' | 'wishlist'>('shelf');
  const rentalFor = (id: string) => entitlements.rentals.find((rental) => rental.bookId === id);
  const inMembership = (book: Book) => Boolean(entitlements.subscription) && book.uploaded;
  const shelfBooks = catalog.filter((book) => ids.includes(book.id) || rentalFor(book.id) || inMembership(book));
  const wantedBooks = catalog.filter((book) => wishlistIds.includes(book.id));
  const shown = activeTab === 'shelf' ? shelfBooks : wantedBooks;
  return (
    <div className="listing-page shelf-page">
      <div className="page-intro"><span className="eyebrow">YOUR LITTLE CORNER</span><h1>My shelf</h1><p>Your reading life, gathered in one place.</p></div>
      <div className="shelf-tabs" role="tablist" aria-label="Shelf views">
        <button role="tab" aria-selected={activeTab === 'shelf'} className={activeTab === 'shelf' ? 'active' : ''} onClick={() => setActiveTab('shelf')}>My books <span>{shelfBooks.length}</span></button>
        <button role="tab" aria-selected={activeTab === 'wishlist'} className={activeTab === 'wishlist' ? 'active' : ''} onClick={() => setActiveTab('wishlist')}>Read-list <span>{wantedBooks.length}</span></button>
      </div>
      <div className="shelf-context"><span className="context-dot" /> Purchased, rented and membership books are linked to your account; samples remain on this device.</div>
      {shown.length ? <div className="book-grid search-grid">{shown.map((book) => <div className="shelf-card" key={book.id}><BookCard book={book} saved={wishlistIds.includes(book.id)} onToggleWishlist={onToggleWishlist} />{activeTab === 'shelf' && <div className="shelf-card-actions">{book.uploaded && rentalFor(book.id) && <small className="shelf-access-note">Rental · ends {new Date(rentalFor(book.id)!.expiresAt).toLocaleDateString()}</small>}{book.uploaded && !rentalFor(book.id) && entitlements.items[book.id]?.hasAudio && entitlements.items[book.id]?.hasEbook === false && <small className="shelf-access-note">Audiobook owned</small>}{book.uploaded && !rentalFor(book.id) && !entitlements.items[book.id] && inMembership(book) && <small className="shelf-access-note">Membership · access until {new Date(entitlements.subscription!.periodEnd).toLocaleDateString()}</small>}<button className="shelf-read-button" onClick={() => onOpenSample(book.id)}>{book.uploaded ? rentalFor(book.id) ? 'Read rental' : entitlements.items[book.id]?.hasAudio && entitlements.items[book.id]?.hasEbook === false ? 'Read audiobook' : 'Read ebook' : 'Read sample'} <span>→</span></button>{!book.uploaded && <button className="shelf-remove-button" onClick={() => { if (window.confirm(`Remove "${book.title}" from your shelf?`)) onRemoveFromShelf(book.id); }}>Remove from shelf</button>}</div>}</div>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name={activeTab === 'shelf' ? 'book' : 'heart'} size={24} /></span><h2>{activeTab === 'shelf' ? 'A shelf with room to grow' : 'Your read-list is waiting'}</h2><p>{activeTab === 'shelf' ? 'Open a free sample or buy an ebook to add it here.' : 'Save a book you like and find it here again.'}</p><Link className="button button-dark" to="/">Find a good read <span>↗</span></Link></div>}
    </div>
  );
}

function WishlistPage({ catalog, ids, onToggleWishlist, onOpenSample }: { catalog: Book[]; ids: string[]; onToggleWishlist: (id: string) => void; onOpenSample: (id: string) => void }) {
  const saved = catalog.filter((book) => ids.includes(book.id));
  return (
    <div className="listing-page shelf-page">
      <div className="page-intro"><span className="eyebrow">KEEP THESE CLOSE</span><h1>Your read-list</h1><p>Books you want to come back to.</p></div>
      <div className="shelf-context"><span className="context-dot" /> Saved on this device only.</div>
      {saved.length ? <div className="book-grid search-grid">{saved.map((book) => <div className="shelf-card" key={book.id}><BookCard book={book} saved onToggleWishlist={onToggleWishlist} /><button className="shelf-read-button" onClick={() => onOpenSample(book.id)}>Read sample <span>→</span></button></div>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="heart" size={24} /></span><h2>Your read-list is waiting</h2><p>Save a book you like and find it here again.</p><Link className="button button-dark" to="/">Find a good read <span>↗</span></Link></div>}
    </div>
  );
}

const sampleParagraphs: Record<string, string[]> = {
  'small-hours': [
    'The first thing Inez noticed when she came back to the island was the quiet. Not silence, exactly. The harbor still clinked and sighed, and the gulls still argued over the fish stalls. But underneath it all was a pause, like the whole place was waiting for someone to say what happened next.',
    'She set her case down on the old pier. Salt had silvered the railings. Across the water, the lighthouse stood with its one dark window turned toward the shore.',
    '“You came back,” said a voice behind her.',
    'Inez turned. For a moment she saw only the pale afternoon and the shape of the wind moving through the grass. Then she recognized the red scarf, the familiar hands tucked into a coat pocket, and the smile that had not changed at all.',
    '“I said I would,” she answered, though she could not remember when she had said it. The island had a way of keeping promises for you.',
  ],
  'field-notes': [
    'On Monday morning, I left the first page blank. Not because I had nothing to write, but because I wanted to notice what happened when I stopped asking the day to prove itself useful.',
    'The kettle clicked off. A stripe of sun moved across the kitchen table. Somewhere outside, a neighbor was learning the same three guitar chords again.',
    'That was enough to begin with.',
  ],
  'blue-hour': [
    'The coordinates arrived folded inside the atlas, written in a hand Rhea knew she had never seen. They pointed to the middle of the bay, where the depth charts showed nothing but deep water.',
    'She checked them twice against the old survey. On the third pass, a small pencil mark appeared where the paper had been rubbed nearly smooth.',
    'At the edge of the mark, someone had written: look again at dusk.',
  ],
  'good-weather': [
    'The first warm day of the year is never really warm. It is an agreement: the coat can stay open, the windows can lift an inch, and lunch might be eaten outside if nobody minds the wind.',
    'I took my tea to the step and watched the garden wake up one small green thing at a time.',
  ],
  'quiet-orbit': [
    'The message came in on the quiet channel, between two routine status pings. No origin code. No return route. Just a voice, steady as a hand on a railing.',
    '“If anyone is listening, tell the stars we made it farther than we thought.”',
    'Niko replayed the recording. The signal was old, but the voice sounded close enough to be waiting.',
  ],
  'slow-kitchen': [
    'There is a point in the afternoon when the onions turn sweet and the whole kitchen smells like you have more time than you do.',
    'I put the pot on the back burner, opened the window, and called that a plan.',
  ],
  'glass-garden': [
    'Mira found the seed beneath the greenhouse floor, tucked into a crack no wider than a fingernail. It was warm in her palm and bright as a drop of morning.',
    'The city gardens were all glass: beautiful, fragile, and carefully kept. She knew better than to plant something no one had approved.',
    'She found a patch of earth anyway.',
  ],
  'between-lines': [
    'The note was tucked into the last page of a book Sana had already read twice. In small, careful handwriting, someone had asked whether the ending was supposed to hurt that much.',
    'She smiled, found a pencil, and wrote back in the margin: only if you read it properly.',
  ],
};

function ReaderSelectionActions({
  text,
  isWord,
  onMeaning,
  onSelectParagraph,
  canSelectParagraph,
  onSaveHighlight,
  onSaveQuote,
  onAsk,
  onClear,
}: {
  text: string;
  isWord: boolean;
  onMeaning: () => void;
  onSelectParagraph: () => void;
  canSelectParagraph: boolean;
  onSaveHighlight: () => void;
  onSaveQuote: () => void;
  onAsk: () => void;
  onClear: () => void;
}) {
  return (
    <aside className="selection-tools">
      <div className="selection-tools-heading">
        <span className="eyebrow">{isWord ? 'SELECTED WORD' : 'SELECTED PASSAGE'}</span>
        <button type="button" aria-label="Clear selection" onClick={onClear}><Icon name="close" size={15} /></button>
      </div>
      <blockquote>{text}</blockquote>
      <div>
        <button type="button" onClick={onSaveHighlight}><Icon name="bookmark" size={15} /> Highlight</button>
        <button type="button" onClick={onSaveQuote}><Icon name="quote" size={15} /> Save quote</button>
        {isWord
          ? <>
            <button type="button" onClick={onMeaning}><Icon name="message" size={15} /> View meaning</button>
            {canSelectParagraph && <button type="button" onClick={onSelectParagraph}>Select paragraph</button>}
          </>
          : <>
            {canSelectParagraph && <button type="button" onClick={onSelectParagraph}>Select paragraph</button>}
            <button type="button" onClick={onAsk}><Icon name="sparkle" size={15} /> Ask AI about this passage</button>
          </>}
      </div>
    </aside>
  );
}

function BookChatPanel({ book }: { book: Book }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<BookChatMessage[]>([]);
  const [progress, setProgress] = useState<BookChatHistory['progress']>(null);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [spoilerSafe, setSpoilerSafe] = useState(true);
  const [quota, setQuota] = useState<AiQuota | null>(null);
  const chatPath = `/ai/books/${encodeURIComponent(book.id)}/chat`;
  const refreshQuota = () => { apiJson<AiQuota>('/ai/usage').then(setQuota).catch(() => undefined); };

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError('');
    refreshQuota();
    apiJson<BookChatHistory>(chatPath)
      .then((result) => {
        if (!active) return;
        setMessages(result.messages);
        setProgress(result.progress);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load this book chat.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [chatPath, open]);

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await apiJson<{ messages: BookChatMessage[] }>(chatPath, {
        method: 'POST',
        body: JSON.stringify({ message: prompt, spoilerSafe }),
      });
      setMessages((current) => [...current, ...result.messages]);
      setQuestion('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The book companion could not answer right now.');
      refreshQuota();
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!window.confirm('Clear this book chat?')) return;
    setBusy(true);
    setError('');
    try {
      await apiJson(chatPath, { method: 'DELETE' });
      setMessages([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not clear this book chat.');
    } finally {
      setBusy(false);
    }
  };

  const positionLabel = progress
    ? progress.position.startsWith('page:')
      ? `page ${progress.position.slice(5)} · ${Math.round(progress.percent)}%`
      : `${Math.round(progress.percent)}% read`
    : 'no reading position saved yet';

  return <>
    <button className="button button-outline" type="button" onClick={() => setOpen((value) => !value)}>{open ? 'Close book chat' : 'Ask about this book'} <span>↗</span></button>
    {open && <div className="book-ai-panel">
      <div className="book-chat-meta">
        <label className="spoiler-toggle"><input type="checkbox" checked={spoilerSafe} onChange={(event) => setSpoilerSafe(event.target.checked)} /> Spoiler-safe{progress ? ` · answers stop at ${positionLabel}` : ' · no reading position saved yet'}</label>
        {messages.length > 0 && <button type="button" className="book-chat-clear" disabled={busy} onClick={() => void clear()}>Clear chat</button>}
      </div>
      {spoilerSafe && !progress && <p className="book-chat-hint">Open the reader to save a reading position. Until then, spoiler-safe answers use the book description only.</p>}
      <div className="prompt-chips">{['Discuss a character', 'Explain a theme', 'Recap so far'].map((prompt) => <button type="button" key={prompt} onClick={() => setQuestion(prompt)}>{prompt}</button>)}</div>
      {loading ? <p className="book-chat-status" role="status">Loading your conversation…</p> : messages.length > 0 && <div className="book-chat-messages">
        {messages.map((message) => <article key={message.id} className={`book-chat-message ${message.role === 'USER' ? 'mine' : 'assistant'}`}>
          <span>{message.role === 'USER' ? 'You' : 'Companion'}</span>
          <p>{message.body}</p>
          {message.citations.length > 0 && <div className="book-chat-citations">
            <strong>Sources</strong>
            {message.citations.map((citation, index) => <div key={`${message.id}-${index}`} className="book-chat-citation"><b>{citation.label}</b><small>{citation.excerpt}</small></div>)}
          </div>}
        </article>)}
      </div>}
      <form className="book-chat-form" onSubmit={(event) => void send(event)}>
        <input aria-label={`Question about ${book.title}`} value={question} maxLength={2000} onChange={(event) => { setQuestion(event.target.value); if (error) setError(''); }} placeholder={`Ask something about ${book.title}...`} />
        <button className="button button-dark" type="submit" disabled={busy || !question.trim() || quota?.remaining === 0}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
      {error && <p className="reader-ai-error" role="alert">{error}</p>}
      {quota && <small className="book-chat-note" role="status">{aiQuotaMessage(quota)}</small>}
      <small className="book-chat-note">Your question and the allowed book context are sent to the AI service. Chat history is saved to your account for this book.</small>
    </div>}
  </>;
}

function BookCompanion({
  context,
  initialQuestion = '',
  onClose,
}: {
  context: string;
  initialQuestion?: string;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState(initialQuestion);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);

  const ask = useCallback(async (nextQuestion: string) => {
    const request = ++requestId.current;
    setBusy(true);
    setError('');
    setAnswer('');
    try {
      const response = await authenticatedFetch('/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context, question: nextQuestion }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as { answer: string };
      if (request === requestId.current) setAnswer(result.answer);
    } catch (cause) {
      if (request === requestId.current) {
        setError(cause instanceof Error ? cause.message : 'The book companion could not answer right now.');
      }
    } finally {
      if (request === requestId.current) setBusy(false);
    }
  }, [context]);

  useEffect(() => {
    setQuestion(initialQuestion);
    setAnswer('');
    setError('');
    if (initialQuestion.trim()) void ask(initialQuestion);
  }, [ask, initialQuestion]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = question.trim();
    if (prompt && !busy) void ask(prompt);
  };

  return (
    <aside className="reader-ai-card" aria-live="polite">
      <div>
        <span className="eyebrow"><Icon name="sparkle" size={13} /> {initialQuestion.toLowerCase().includes(' mean ') ? 'WORD MEANING · AI' : 'BOOK COMPANION'}</span>
        <button type="button" aria-label="Close AI companion" onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
      <p>{context.length > 220 ? `${context.slice(0, 220)}…` : context}</p>
      <div className="prompt-chips">
        {['Explain simply', 'Summarise this', 'What does this mean here?'].map((prompt) => (
          <button type="button" key={prompt} onClick={() => setQuestion(prompt)}>{prompt}</button>
        ))}
      </div>
      <form onSubmit={submit}>
        <input
          value={question}
          maxLength={1_000}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask a question about this passage..."
          aria-label="Ask the book companion"
        />
        <button className="button button-dark" type="submit" disabled={busy || !question.trim()}>
          {busy ? 'Thinking…' : 'Ask'}
        </button>
      </form>
      {busy && <p className="reader-ai-status" role="status">Thinking about this passage…</p>}
      {answer && <p className="reader-ai-answer">{answer}</p>}
      {error && <p className="reader-ai-error" role="alert">{error}</p>}
      <small>The selected passage is sent to the AI service with your question.</small>
    </aside>
  );
}

function PdfPageCanvas({
  document,
  pageNumber,
  width,
  height,
  thumbnail = false,
  onError,
}: {
  document: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  height: number;
  thumbnail?: boolean;
  onError?: (message: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const renderTaskRef = useRef<{
    cancel: () => void;
    cancelTextLayer?: () => void;
    promise: Promise<unknown>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const renderPage = async () => {
      const previous = renderTaskRef.current;
      if (previous) {
        previous.cancel();
        previous.cancelTextLayer?.();
        await previous.promise.catch(() => undefined);
        if (renderTaskRef.current === previous) renderTaskRef.current = null;
      }
      if (!active) return;
      try {
        const page = await document.getPage(pageNumber);
        if (!active) return;
        const pdfjs = thumbnail ? null : await import('pdfjs-dist');
        const canvas = canvasRef.current;
        const textLayerContainer = textLayerRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) throw new Error('The PDF page could not be rendered.');
        const pageViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(width / pageViewport.width, height / pageViewport.height);
        const viewport = page.getViewport({ scale });
        const offsetX = (width - viewport.width) / 2;
        const offsetY = (height - viewport.height) / 2;
        const outputScale = thumbnail ? 1 : window.devicePixelRatio || 1;
        canvas.width = Math.ceil(width * outputScale);
        canvas.height = Math.ceil(height * outputScale);
        const renderTask = page.render({
          canvasContext: context,
          viewport,
          transform: [
            outputScale, 0, 0, outputScale,
            offsetX * outputScale, offsetY * outputScale,
          ],
        });
        const textLayer = pdfjs && textLayerContainer
          ? new pdfjs.TextLayer({
            textContentSource: await page.getTextContent(),
            container: textLayerContainer,
            viewport,
          })
          : null;
        if (textLayerContainer) {
          textLayerContainer.replaceChildren();
          if (textLayer) {
            Object.assign(textLayerContainer.style, {
              left: `${offsetX}px`,
              top: `${offsetY}px`,
              width: `${viewport.width}px`,
              height: `${viewport.height}px`,
            });
          }
        }
        const task = {
          cancel: () => renderTask.cancel(),
          cancelTextLayer: () => textLayer?.cancel(),
          promise: renderTask.promise,
        };
        renderTaskRef.current = task;
        await Promise.all([renderTask.promise, ...(textLayer ? [textLayer.render()] : [])]);
        if (renderTaskRef.current === task) renderTaskRef.current = null;
      } catch (cause) {
        if (active) onError?.(cause instanceof Error ? cause.message : 'This PDF page could not be rendered.');
      }
    };

    void renderPage();
    return () => {
      active = false;
      const task = renderTaskRef.current;
      if (task) {
        task.cancel();
        task.cancelTextLayer?.();
      }
    };
  }, [document, height, onError, pageNumber, thumbnail, width]);

  return (
    <div className="pdf-page-view" style={{ width, height }}>
      <canvas
        ref={canvasRef}
        className={thumbnail ? 'pdf-thumbnail-canvas' : 'pdf-page-canvas'}
        style={{ width, height }}
        aria-label={`Page ${pageNumber}`}
      />
      {!thumbnail && <div ref={textLayerRef} className="pdf-text-layer" aria-hidden="true" />}
    </div>
  );
}

function UploadedBookReader({ book }: { book: Book }) {
  const readerRoot = useRef<HTMLDivElement>(null);
  const epubContainer = useRef<HTMLDivElement>(null);
  const epubCurrentCfiRef = useRef('');
  const epubBook = useRef<EpubBook | null>(null);
  const rendition = useRef<Rendition | null>(null);
  const pdfStage = useRef<HTMLDivElement>(null);
  const speechRun = useRef(0);
  const speechCompletion = useRef<(() => void) | null>(null);
  const pdfDocument = useRef<PDFDocumentProxy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedText, setSelectedText] = useState('');
  const [selectedContext, setSelectedContext] = useState('');
  const [canSelectParagraph, setCanSelectParagraph] = useState(false);
  const [selectedPdfParagraph, setSelectedPdfParagraph] = useState<PdfParagraphSelection | null>(null);
  const [selectedWord, setSelectedWord] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantQuestion, setAssistantQuestion] = useState('');
  const [selectionMessage, setSelectionMessage] = useState('');
  const [wordEntry, setWordEntry] = useState<DictionaryEntry | null>(null);
  const [wordLoading, setWordLoading] = useState(false);
  const [wordError, setWordError] = useState('');
  const wordLookupRequest = useRef(0);
  const [pdfReady, setPdfReady] = useState(false);
  const [pdfPageNumber, setPdfPageNumber] = useState(1);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [epubLocations, setEpubLocations] = useState(0);
  const [epubLocationsLoading, setEpubLocationsLoading] = useState(false);
  const [epubLocation, setEpubLocation] = useState(0);
  const [epubCurrentCfi, setEpubCurrentCfi] = useState('');
  const [epubToc, setEpubToc] = useState<EpubTocItem[]>([]);
  const [epubCurrentHref, setEpubCurrentHref] = useState('');
  const [pdfLayoutVersion, setPdfLayoutVersion] = useState(0);
  const [pageMode, setPageMode] = useState<'single' | 'double'>('single');
  const [thumbnailsOpen, setThumbnailsOpen] = useState(false);
  const [stageWidth, setStageWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const format = book.formats?.includes('EPUB')
    ? 'EPUB'
    : book.formats?.includes('PDF') ? 'PDF' : undefined;
  const narration = useBookNarrationPlayer(book.id, (message) => setError(message));
  const visiblePages = pageMode === 'double' && pdfPageNumber < pdfPageCount
    ? [pdfPageNumber, pdfPageNumber + 1]
    : [pdfPageNumber];
  const thumbnailStart = Math.max(1, Math.min(pdfPageNumber - 4, pdfPageCount - 8));
  const thumbnailPages = Array.from(
    { length: Math.min(9, Math.max(0, pdfPageCount - thumbnailStart + 1)) },
    (_, index) => thumbnailStart + index,
  );
  const handlePdfError = useCallback((message: string) => setError(message), []);
  const resetWordLookup = () => {
    wordLookupRequest.current += 1;
    setWordEntry(null);
    setWordError('');
    setWordLoading(false);
  };
  const lookupWord = async (rawWord: string) => {
    const term = rawWord.replace(/[.,!?;:]/g, '').trim();
    if (!term) return;
    const request = ++wordLookupRequest.current;
    setAssistantOpen(false);
    setAssistantQuestion('');
    setWordEntry(null);
    setWordError('');
    setWordLoading(true);
    try {
      const entry = await apiJson<DictionaryEntry>(`/dictionary/${encodeURIComponent(term)}`);
      if (request === wordLookupRequest.current) setWordEntry(entry);
    } catch (cause) {
      if (request === wordLookupRequest.current) setWordError(cause instanceof Error ? cause.message : 'Could not look up this word.');
    } finally {
      if (request === wordLookupRequest.current) setWordLoading(false);
    }
  };
  const captureSelection = useCallback((
    selection: Selection | null,
    fallbackContext = '',
    pdfParagraph: PdfParagraphSelection | null = null,
    overrideText = '',
  ) => {
    const details = getReaderSelection(selection, fallbackContext);
    const text = overrideText || details?.text || '';
    if (!text) return;
    resetWordLookup();
    setSelectedText(text);
    setSelectedContext(fallbackContext || details?.context || text);
    setCanSelectParagraph(Boolean(fallbackContext) || Boolean(details?.hasParagraphContext));
    setSelectedPdfParagraph(pdfParagraph);
    setSelectedWord(text.split(/\s+/).length === 1 && /^[\p{L}\p{N}'’-]+$/u.test(text));
    setSelectionMessage('');
    setAssistantOpen(false);
    setAssistantQuestion('');
  }, []);
  const capturePdfSelection = useCallback(() => {
    window.setTimeout(() => {
      const selection = window.getSelection();
      const details = getPdfSelectionInStage(pdfStage.current, selection);
      if (!selection || !details) return;
      captureSelection(selection, details.context, details.paragraph, details.text);
    }, 0);
  }, [captureSelection]);
  const clearSelection = () => {
    setSelectedText('');
    setSelectedContext('');
    setCanSelectParagraph(false);
    setSelectedPdfParagraph(null);
    setSelectedWord(false);
    setSelectionMessage('');
    setAssistantOpen(false);
    setAssistantQuestion('');
    resetWordLookup();
  };
  const showWordMeaning = () => {
    void lookupWord(selectedText);
  };
  const selectParagraph = () => {
    setSelectedText(selectedContext);
    setSelectedWord(false);
    setAssistantOpen(false);
    setAssistantQuestion('');
    resetWordLookup();
    if (selectedPdfParagraph?.startSpan.isConnected && selectedPdfParagraph.endSpan.isConnected) {
      const range = document.createRange();
      range.selectNodeContents(selectedPdfParagraph.startSpan);
      range.setEndAfter(selectedPdfParagraph.endSpan);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  };
  const saveSelectedPassage = async (kind: 'highlight' | 'quote') => {
    if (!selectedText.trim()) return;
    try {
      await apiJson('/me/passages', {
        method: 'POST',
        body: JSON.stringify({
          kind: kind === 'highlight' ? 'HIGHLIGHT' : 'QUOTE',
          text: selectedText,
          bookId: book.id,
          bookTitle: book.title,
          author: book.author,
          chapter: format === 'PDF' ? `Page ${pdfPageNumber}` : 'Current reading position',
          color: 'sage',
        }),
      });
      setSelectionMessage(kind === 'highlight' ? 'Passage added to Highlights.' : 'Quote saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The selected passage could not be saved.');
    }
  };
  const pageWidth = useMemo(() => {
    const fallbackStageWidth = Math.max(280, window.innerWidth - (window.innerWidth <= 760 ? 60 : 360));
    const measuredWidth = stageWidth || fallbackStageWidth;
    const availableHeight = Math.max(300, window.innerHeight - (window.innerWidth <= 760 ? 310 : 360));
    const widthForMode = pageMode === 'double' ? (measuredWidth - 14) / 2 : measuredWidth;
    const fitted = Math.max(120, Math.min(widthForMode, availableHeight * 210 / 297, 794));
    return format === 'PDF' ? Math.max(120, fitted * zoom) : fitted;
  }, [format, pageMode, pdfLayoutVersion, stageWidth, zoom]);
  const pageHeight = pageWidth * 297 / 210;
  const sheetWidth = pageWidth * (pageMode === 'double' ? 2 : 1) + (pageMode === 'double' ? 14 : 0);
  const sheetHeight = pageHeight;

  const stopReadAloud = () => {
    speechRun.current += 1;
    speechCompletion.current?.();
    speechCompletion.current = null;
    window.speechSynthesis?.cancel();
    narration.stop();
    setIsSpeaking(false);
  };

  useEffect(() => {
    let active = true;
    let epubLocationsReady = false;
    setLoading(true);
    setError('');
    setPdfReady(false);
    setPdfPageNumber(1);
    setPdfPageCount(0);
    setEpubLocations(0);
    setEpubLocationsLoading(false);
    setEpubLocation(0);
    setEpubToc([]);
    setEpubCurrentHref('');
    epubCurrentCfiRef.current = '';
    pdfDocument.current = null;

    const loadBook = async () => {
      try {
        if (!format) throw new Error('This book does not have a supported PDF or EPUB file.');
        const savedProgress = await apiJson<{ position: string; percent: number } | null>(`/me/progress/${encodeURIComponent(book.id)}`)
          .catch(() => null);
        if (!active) return;
        const response = await authenticatedFetch(`/books/${encodeURIComponent(book.id)}/read`);
        if (!response.ok) throw new Error(await responseError(response));
        const file = await response.blob();
        if (!active) return;

        if (format === 'PDF') {
          const pdfjs = await import('pdfjs-dist');
          pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
          const document = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
          if (!active) {
            await document.destroy();
            return;
          }
          pdfDocument.current = document;
          setPdfPageCount(document.numPages);
          if (savedProgress?.position.startsWith('page:')) {
            const savedPage = Number(savedProgress.position.slice(5));
            if (Number.isInteger(savedPage) && savedPage >= 1) {
              setPdfPageNumber(Math.min(savedPage, document.numPages));
            }
          }
          setPdfReady(true);
          setLoading(false);
          return;
        }

        const epubData = await file.arrayBuffer();
        if (!active) return;
        const { default: createEpub } = await import('epubjs');
        if (!active) return;
        const publication = createEpub(epubData);
        await publication.loaded.navigation;
        if (!active) {
          publication.destroy();
          return;
        }
        setEpubToc(flattenEpubToc(publication.navigation.toc as EpubTocItem[]));
        const target = epubContainer.current;
        if (!target) {
          publication.destroy();
          throw new Error('The reading view could not be initialized.');
        }
        epubBook.current = publication;
        const bookRendition = publication.renderTo(target, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'none',
        });
        bookRendition.spread(pageMode === 'double' ? 'always' : 'none', 700);
        bookRendition.themes.default({
          body: {
            'color': '#343b32',
            'line-height': '1.75',
            'font-family': 'Georgia, "Times New Roman", serif',
            'overflow-wrap': 'break-word',
          },
          p: { 'line-height': '1.75' },
          img: { 'max-width': '100% !important', 'height': 'auto !important' },
        });
        bookRendition.themes.fontSize(`${Math.round(zoom * 100)}%`);
        rendition.current = bookRendition;
        bookRendition.on('relocated', (location: { start?: { location?: number; href?: string; cfi?: string } } | undefined) => {
          if (typeof location?.start?.href === 'string') setEpubCurrentHref(location.start.href);
          if (typeof location?.start?.cfi === 'string') {
            epubCurrentCfiRef.current = location.start.cfi;
            setEpubCurrentCfi(location.start.cfi);
          }
          const currentIndex = location?.start?.location;
          if (epubLocationsReady && typeof currentIndex === 'number' && Number.isInteger(currentIndex) && currentIndex >= 0) {
            setEpubLocation(currentIndex);
          }
        });
        bookRendition.on('selected', (_range: string, contents: { window: Window }) => {
          captureSelection(contents.window.getSelection());
        });
        const savedCfi = savedProgress?.position.startsWith('cfi:') ? savedProgress.position.slice(4) : '';
        if (savedCfi && isEpubCfi(savedCfi)) await bookRendition.display(savedCfi);
        else await bookRendition.display();
        setEpubLocationsLoading(true);
        void publication.locations.generate(1_000).then(async (generatedLocations) => {
          if (!active) return;
          const validLocations = generatedLocations.filter(isEpubCfi);
          if (validLocations.length !== generatedLocations.length) {
            publication.locations.load(JSON.stringify(validLocations));
          }
          if (!validLocations.length) {
            setEpubLocationsLoading(false);
            setError('This EPUB has no valid page locations for the navigation slider.');
            return;
          }
          epubLocationsReady = true;
          const locationCount = validLocations.length;
          setEpubLocations(locationCount);
          const currentLocation = await bookRendition.currentLocation() as unknown as {
            start?: { location?: number };
            location?: number;
          } | undefined;
          const currentIndex = currentLocation?.start?.location ?? currentLocation?.location;
          if (typeof currentIndex === 'number' && Number.isInteger(currentIndex) && currentIndex >= 0) {
            setEpubLocation(Math.min(currentIndex, locationCount - 1));
          }
          setEpubLocationsLoading(false);
        }).catch((cause: unknown) => {
          if (active) {
            setEpubLocationsLoading(false);
            setError(cause instanceof Error ? cause.message : 'EPUB page navigation could not be prepared.');
          }
        });
        if (active) setLoading(false);
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'The book could not be opened.');
          setLoading(false);
        }
      }
    };

    void loadBook();
    return () => {
      active = false;
      speechRun.current += 1;
      speechCompletion.current?.();
      window.speechSynthesis?.cancel();
      narration.stop();
      rendition.current?.destroy();
      epubBook.current?.destroy();
      void pdfDocument.current?.destroy();
      rendition.current = null;
      epubBook.current = null;
      pdfDocument.current = null;
    };
  }, [book.id, captureSelection, format, narration.stop]);

  useEffect(() => {
    if (format !== 'EPUB') return;
    rendition.current?.spread(pageMode === 'double' ? 'always' : 'none', 700);
  }, [format, pageMode]);

  const doublePageDisabled = (format === 'EPUB' && epubLocationsLoading) || (stageWidth > 0 && stageWidth < 520);
  useEffect(() => {
    if (doublePageDisabled && pageMode === 'double') setPageMode('single');
  }, [doublePageDisabled, pageMode]);

  useEffect(() => {
    if (format !== 'EPUB') return;
    rendition.current?.themes.fontSize(`${Math.round(zoom * 100)}%`);
  }, [format, zoom]);

  useEffect(() => {
    if (format !== 'EPUB' || loading) return;
    const viewer = epubContainer.current;
    if (!viewer) return;
    const currentCfi = epubCurrentCfiRef.current;
    const target = isEpubCfi(currentCfi) ? currentCfi : undefined;
    const currentRendition = rendition.current;
    if (!currentRendition) return;
    currentRendition.resize(viewer.clientWidth, viewer.clientHeight);
    if (target) {
      const request = currentRendition.display(target);
      void request?.catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'Could not keep your place after resizing.');
      });
    }
  }, [format, loading, sheetHeight, sheetWidth]);

  useEffect(() => {
    if (loading || !book.id) return;
    let position = '';
    let percent = 0;
    if (format === 'PDF') {
      if (!pdfReady || pdfPageCount === 0) return;
      position = `page:${pdfPageNumber}`;
      percent = Math.min(100, Math.round((pdfPageNumber / pdfPageCount) * 100));
    } else {
      if (!epubCurrentCfi) return;
      position = `cfi:${epubCurrentCfi}`;
      percent = epubLocations > 0 ? Math.min(100, Math.round(((epubLocation + 1) / epubLocations) * 100)) : 0;
    }
    const timer = window.setTimeout(() => {
      void apiJson(`/me/progress/${encodeURIComponent(book.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ position, percent }),
      }).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [book.id, epubCurrentCfi, epubLocation, epubLocations, format, loading, pdfPageCount, pdfPageNumber, pdfReady]);

  useEffect(() => {
    const node = pdfStage.current;
    if (!node) return;
    const updateWidth = (width: number) => setStageWidth(width);
    updateWidth(node.clientWidth);
    if (typeof ResizeObserver === 'undefined') {
      const handleResize = () => updateWidth(node.clientWidth);
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) updateWidth(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [format]);

  useEffect(() => {
    const handleResize = () => setPdfLayoutVersion((version) => version + 1);
    const handleFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener('resize', handleResize);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const turnPage = async (direction: 'previous' | 'next') => {
    try {
      if (format === 'PDF') {
        const step = pageMode === 'double' ? 2 : 1;
        setPdfPageNumber((page) => direction === 'previous'
          ? Math.max(1, page - step)
          : Math.min(pdfPageCount, page + step));
      } else if (direction === 'previous') {
        await rendition.current?.prev();
      } else {
        await rendition.current?.next();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not change the page.');
    }
  };

  useEffect(() => {
    const handlePageKey = (event: KeyboardEvent) => {
      if (loading) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        void turnPage('previous');
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        void turnPage('next');
      }
    };
    window.addEventListener('keydown', handlePageKey);
    return () => window.removeEventListener('keydown', handlePageKey);
  }, [format, loading, pdfPageCount, pageMode]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await readerRoot.current?.requestFullscreen();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Fullscreen mode could not be enabled.');
    }
  };

  const readAloud = async () => {
    if (isSpeaking || narration.loading || narration.active) {
      stopReadAloud();
      return;
    }
    setError('');
    if (await narration.start()) return;
    if (!('speechSynthesis' in window)) {
      setError('Read aloud is not supported by this browser.');
      return;
    }
    const run = ++speechRun.current;
    setIsSpeaking(true);
    setError('');
    try {
      if (format === 'EPUB') {
        const contents = rendition.current?.getContents() ?? [];
        const text = contents
          .map((content: { document: Document }) => content.document.body.innerText)
          .join('\n')
          .trim();
        if (!text) {
          setIsSpeaking(false);
          setError('No readable text is available at the current EPUB location.');
          return;
        }
        await new Promise<void>((resolve) => {
          const utterance = new SpeechSynthesisUtterance(text);
          const finish = () => {
            if (speechCompletion.current === finish) speechCompletion.current = null;
            resolve();
          };
          speechCompletion.current = finish;
          utterance.onend = finish;
          utterance.onerror = finish;
          window.speechSynthesis.speak(utterance);
        });
        if (run === speechRun.current) setIsSpeaking(false);
        return;
      }

      if (!pdfDocument.current) {
        setIsSpeaking(false);
        setError('The PDF is not ready to read aloud.');
        return;
      }

      let foundReadableText = false;
      for (let pageNumber = pdfPageNumber; pageNumber <= pdfPageCount; pageNumber += 1) {
        if (run !== speechRun.current) return;
        const page = await pdfDocument.current.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const text = textContent.items
          .filter((item): item is typeof item & { str: string } => 'str' in item)
          .map((item) => item.str)
          .join(' ')
          .trim();
        if (!text) continue;

        foundReadableText = true;
        setPdfPageNumber(pageNumber);
        await new Promise<void>((resolve) => {
          const utterance = new SpeechSynthesisUtterance(text);
          const finish = () => {
            if (speechCompletion.current === finish) speechCompletion.current = null;
            resolve();
          };
          speechCompletion.current = finish;
          utterance.onend = finish;
          utterance.onerror = finish;
          window.speechSynthesis.speak(utterance);
        });
      }
      if (run === speechRun.current) {
        setIsSpeaking(false);
        if (!foundReadableText) setError('This PDF has no extractable text to read aloud.');
      }
    } catch (cause) {
      if (run === speechRun.current) {
        setIsSpeaking(false);
        setError(cause instanceof Error ? cause.message : 'The PDF could not be read aloud.');
      }
    }
  };

  const changeZoom = (amount: number) => setZoom((value) => Math.min(2, Math.max(0.5, Math.round((value + amount) * 10) / 10)));
  const goToEpubLocation = (locationIndex: number) => {
    try {
      if (!Number.isInteger(locationIndex) || locationIndex < 0 || locationIndex >= epubLocations) return;
      const target = epubBook.current?.locations.cfiFromLocation(locationIndex);
      if (!isEpubCfi(target)) return;
      void rendition.current?.display(target).catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'Could not open that EPUB location.');
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open that EPUB location.');
    }
  };
  const goToEpubHref = (href: string) => {
    try {
      if (!href.trim()) return;
      const request = rendition.current?.display(href);
      void request?.catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : 'Could not open this chapter.');
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open this chapter.');
    }
  };
  const previousDisabled = loading || (format === 'PDF' && pdfPageNumber <= 1) || (format === 'EPUB' && epubLocationsLoading);
  const nextDisabled = loading || (format === 'PDF' && (pdfPageCount === 0 || pdfPageNumber >= pdfPageCount)) || (format === 'EPUB' && epubLocationsLoading);
  const readingPercent = format === 'PDF'
    ? (pdfPageCount ? Math.min(100, Math.round((pdfPageNumber / pdfPageCount) * 100)) : 0)
    : (epubLocations ? Math.min(100, Math.round(((epubLocation + 1) / epubLocations) * 100)) : 0);
  const pageLabel = format === 'PDF'
    ? (pdfPageCount ? `${pdfPageNumber} / ${pdfPageCount}` : '—')
    : (epubLocationsLoading ? '…' : epubLocations ? `${epubLocation + 1} / ${epubLocations}` : 'EPUB');

  return (
    <div className="reader-page uploaded-reader" ref={readerRoot}>
      <div className="reader-toolbar uploaded-reader-toolbar">
        <Link to={`/book/${book.id}`} className="reader-back"><Icon name="arrow" size={18} /><span>Book details</span></Link>
        <div className="reader-document-meta">
          <span className="reader-format-chip">{format || 'BOOK'}</span>
          <strong>{book.title}</strong>
          <small>by {book.author}</small>
        </div>
        <div className="reader-toolbar-actions">
          <ReaderSearch />
          {(format === 'PDF' || format === 'EPUB') && <>
            <button className="reader-icon-button" aria-label="Previous page" disabled={previousDisabled} onClick={() => void turnPage('previous')}>←</button>
            <span className="uploaded-pdf-page-label" aria-live="polite">{pageLabel}</span>
            <button className="reader-icon-button" aria-label="Next page" disabled={nextDisabled} onClick={() => void turnPage('next')}>→</button>
          </>}
        </div>
      </div>
      {(format === 'PDF' || format === 'EPUB') && <div className="pdf-reader-toolbar" role="toolbar" aria-label={`${format} reading tools`}>
        <button className={pageMode === 'single' ? 'active' : ''} aria-pressed={pageMode === 'single'} disabled={format === 'EPUB' && epubLocationsLoading} onClick={() => setPageMode('single')}>1 page</button>
        <button className={pageMode === 'double' ? 'active' : ''} aria-pressed={pageMode === 'double'} disabled={doublePageDisabled} title={stageWidth > 0 && stageWidth < 520 ? 'Two-page view needs a wider screen' : undefined} onClick={() => setPageMode('double')}>2 pages</button>
        <button className={thumbnailsOpen ? 'active' : ''} aria-pressed={thumbnailsOpen} onClick={() => setThumbnailsOpen((open) => !open)}><Icon name="list" size={16} /> {format === 'PDF' ? 'Thumbnails' : 'Contents'}</button>
        <button className={isSpeaking || narration.loading || narration.active ? 'active' : ''} aria-pressed={isSpeaking || narration.active} onClick={() => void readAloud()}><Icon name="headphones" size={16} /> {narration.loading ? 'Preparing…' : isSpeaking || narration.active ? 'Stop reading' : 'Read aloud'}</button>
        {format === 'PDF'
          ? <input className="pdf-page-slider" type="range" min={1} max={Math.max(1, pdfPageCount)} value={pdfPageNumber} aria-label="Go to page" disabled={!pdfReady} onChange={(event) => setPdfPageNumber(Number(event.target.value))} />
          : <input className="pdf-page-slider" type="range" min={0} max={Math.max(0, epubLocations - 1)} value={Math.min(epubLocation, Math.max(0, epubLocations - 1))} aria-label="Go to EPUB location" disabled={!epubLocations} onChange={(event) => goToEpubLocation(Number(event.target.value))} />}
        <span className="pdf-toolbar-spacer" />
        <button aria-label={format === 'EPUB' ? 'Decrease text size' : 'Zoom out'} disabled={zoom <= 0.5} onClick={() => changeZoom(-0.1)}><Icon name="minus" size={16} /></button>
        <span className="pdf-zoom-label">{format === 'EPUB' ? `Text ${Math.round(zoom * 100)}%` : `${Math.round(zoom * 100)}%`}</span>
        <button aria-label={format === 'EPUB' ? 'Increase text size' : 'Zoom in'} disabled={zoom >= 2} onClick={() => changeZoom(0.1)}><Icon name="plus" size={16} /></button>
        <button aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'} onClick={() => void toggleFullscreen()}>{isFullscreen ? '⤢' : '⛶'}</button>
      </div>}
      {loading && <p className="uploaded-reader-status" role="status">Opening your book…</p>}
      {error && <div className="uploaded-reader-error" role="alert">{error}</div>}
      {narration.active && <NarrationPlayer title={book.title} playing={narration.playing} currentTime={narration.currentTime} duration={narration.duration} rate={narration.rate} chapters={narration.chapters} onToggle={narration.toggle} onSeek={narration.seek} onSkip={narration.skip} onRate={narration.cycleRate} onClose={stopReadAloud} />}
      {selectionMessage && <p className="reader-selection-status" role="status">{selectionMessage}</p>}
      {(format === 'PDF' || format === 'EPUB') && <div className={`reader-workspace ${thumbnailsOpen ? 'with-side-panel' : ''}`}>
        {thumbnailsOpen && <aside className="pdf-thumbnail-panel" aria-label={format === 'PDF' ? 'Page thumbnails' : 'EPUB contents'}>
          <div className="reader-side-heading">
            <span>{format === 'PDF' ? 'Pages' : 'Contents'}</span>
            <button type="button" aria-label="Close side panel" onClick={() => setThumbnailsOpen(false)}><Icon name="close" size={15} /></button>
          </div>
          <div className="reader-side-list">
            {format === 'PDF'
              ? thumbnailPages.map((pageNumber) => <button key={pageNumber} className={pageNumber === pdfPageNumber ? 'active' : ''} aria-label={`Go to page ${pageNumber}`} aria-current={pageNumber === pdfPageNumber ? 'page' : undefined} onClick={() => setPdfPageNumber(pageNumber)}>
                {pdfDocument.current && <PdfPageCanvas document={pdfDocument.current} pageNumber={pageNumber} width={84} height={119} thumbnail onError={handlePdfError} />}
                <span>{pageNumber}</span>
              </button>)
              : epubToc.length
                ? epubToc.map((item, index) => <button
                  key={`${item.href}-${index}`}
                  className={epubCurrentHref.split('#')[0] === item.href.split('#')[0] ? 'active' : ''}
                  aria-label={`Open ${item.label}`}
                  disabled={epubLocationsLoading}
                  style={{ marginInlineStart: `${Math.min(item.depth ?? 0, 3) * 8}px` }}
                  onClick={() => goToEpubHref(item.href)}
                >
                  <span className="epub-thumbnail-card"><small>CHAPTER {index + 1}</small><strong>{item.label}</strong><i /><i /><i /></span>
                </button>)
                : <p className="epub-thumbnail-empty">This EPUB has no table of contents.</p>}
          </div>
        </aside>}
        <div className="reader-main">
          <div className={`reader-desk ${pageMode === 'double' ? 'is-spread' : ''}`} ref={pdfStage} onMouseUp={format === 'PDF' ? capturePdfSelection : undefined} onTouchEnd={format === 'PDF' ? capturePdfSelection : undefined}>
            <div className={`reader-sheet ${format === 'PDF' ? 'pdf-sheet' : 'epub-sheet'} ${pageMode === 'double' ? 'spread' : ''}`} style={{ width: sheetWidth, height: sheetHeight }}>
              {format === 'PDF' && pdfReady && pdfDocument.current && visiblePages.map((pageNumber) => <PdfPageCanvas key={pageNumber} document={pdfDocument.current!} pageNumber={pageNumber} width={pageWidth} height={pageHeight} onError={handlePdfError} />)}
              {format === 'PDF' && !pdfReady && <div className="reader-sheet-placeholder">{error ? 'This page could not be shown.' : 'Preparing your page…'}</div>}
              {format === 'EPUB' && <div ref={epubContainer} className="uploaded-epub-viewer" aria-label={`Read ${book.title}`} />}
              {format === 'EPUB' && loading && <div className="reader-sheet-placeholder overlay">Opening your book…</div>}
            </div>
            <button className="reader-side-nav previous" aria-label="Previous page" disabled={previousDisabled} onClick={() => void turnPage('previous')}>←</button>
            <button className="reader-side-nav next" aria-label="Next page" disabled={nextDisabled} onClick={() => void turnPage('next')}>→</button>
          </div>
          <div className="reader-bottom-nav">
            <button className="button button-outline" disabled={previousDisabled} onClick={() => void turnPage('previous')}>← Previous</button>
            <div className="reader-bottom-status">
              <div className="reader-progress-track" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={readingPercent}><span style={{ width: `${readingPercent}%` }} /></div>
              <span>{format === 'PDF' ? (pdfPageCount ? `Page ${pdfPageNumber} of ${pdfPageCount}` : 'Loading pages') : (epubLocations ? `Location ${epubLocation + 1} of ${epubLocations}` : 'Preparing pages')} · {readingPercent}%</span>
            </div>
            <button className="button button-outline" disabled={nextDisabled} onClick={() => void turnPage('next')}>Next →</button>
          </div>
        </div>
      </div>}
      {selectedText && <ReaderSelectionActions
        text={selectedText}
        isWord={selectedWord}
        canSelectParagraph={canSelectParagraph}
        onMeaning={showWordMeaning}
        onSelectParagraph={selectParagraph}
        onSaveHighlight={() => saveSelectedPassage('highlight')}
        onSaveQuote={() => saveSelectedPassage('quote')}
        onAsk={() => { setAssistantQuestion(''); setAssistantOpen(true); }}
        onClear={clearSelection}
      />}
      {selectedWord && (wordLoading || wordError || wordEntry) && (
        <section className="dictionary-inline" aria-live="polite">
          {wordLoading ? (
            <div className="dictionary-card"><span className="eyebrow">DICTIONARY · LOOKING UP</span><p>Looking up “{selectedText.replace(/[.,!?;:]/g, '')}” on the web…</p></div>
          ) : wordError ? (
            <div className="dictionary-card"><span className="eyebrow">DICTIONARY</span><p role="alert">{wordError}</p><a href={googleDefinitionUrl(selectedText.replace(/[.,!?;:]/g, ''))} target="_blank" rel="noreferrer">Search on Google ↗</a></div>
          ) : wordEntry ? <DictionaryResult entry={wordEntry} compact /> : null}
        </section>
      )}
      {assistantOpen && <BookCompanion
        context={selectedContext.slice(0, 6_000)}
        initialQuestion={assistantQuestion}
        onClose={() => setAssistantOpen(false)}
      />}
    </div>
  );
}

function ReaderPage({ catalog, onSave }: { catalog: Book[]; onSave: (message: string) => void }) {
  const { id } = useParams();
  const book = catalog.find((item) => item.id === id);
  const [fontSize, setFontSize] = useState(19);
  const [bookmarked, setBookmarked] = useState(false);
  const [selection, setSelection] = useState('');
  const [selectionContext, setSelectionContext] = useState('');
  const [dictionary, setDictionary] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [assistantQuestion, setAssistantQuestion] = useState('');
  const [wordEntry, setWordEntry] = useState<DictionaryEntry | null>(null);
  const [wordLoading, setWordLoading] = useState(false);
  const [wordError, setWordError] = useState('');
  const wordLookupRequest = useRef(0);
  const resetWordLookup = () => {
    wordLookupRequest.current += 1;
    setWordEntry(null);
    setWordError('');
    setWordLoading(false);
  };
  const lookupWord = async (rawWord: string) => {
    const term = rawWord.replace(/[.,!?;:]/g, '').trim();
    if (!term) return;
    const request = ++wordLookupRequest.current;
    setAskOpen(false);
    setAssistantQuestion('');
    setWordEntry(null);
    setWordError('');
    setWordLoading(true);
    try {
      const entry = await apiJson<DictionaryEntry>(`/dictionary/${encodeURIComponent(term)}`);
      if (request === wordLookupRequest.current) setWordEntry(entry);
    } catch (cause) {
      if (request === wordLookupRequest.current) setWordError(cause instanceof Error ? cause.message : 'Could not look up this word.');
    } finally {
      if (request === wordLookupRequest.current) setWordLoading(false);
    }
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'sepia' | 'dark'>('light');
  const [font, setFont] = useState<'serif' | 'sans' | 'dyslexia'>('serif');
  const [lineSpacing, setLineSpacing] = useState(1.9);
  const sampleCount = book && !book.uploaded ? Math.max(1, Math.ceil((sampleParagraphs[book.id]?.length ?? 0) / 2)) : 1;
  const [page, setPage] = useState(1);
  const [progressReadyId, setProgressReadyId] = useState('');
  useEffect(() => {
    if (!id) return;
    let active = true;
    const legacy = window.localStorage.getItem(`readsphere-bookmark-${id}`) === 'saved';
    apiJson<{ shelf: string[]; wishlist: string[]; bookmark: string[] }>('/me/book-lists').then(async (lists) => {
      if (!active) return;
      let saved = lists.bookmark.includes(id);
      if (saved) window.localStorage.removeItem(`readsphere-bookmark-${id}`);
      if (legacy && !saved) {
        try {
          await apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'BOOKMARK', bookId: id }) });
          saved = true;
          window.localStorage.removeItem(`readsphere-bookmark-${id}`);
        } catch {
          saved = true;
        }
      }
      if (active) setBookmarked(saved);
    }).catch(() => { if (active) setBookmarked(legacy); });
    return () => { active = false; };
  }, [id]);
  const toggleBookmark = async () => {
    if (!book) return;
    const next = !bookmarked;
    setBookmarked(next);
    try {
      if (next) await apiJson('/me/book-lists', { method: 'POST', body: JSON.stringify({ kind: 'BOOKMARK', bookId: book.id }) });
      else await apiJson(`/me/book-lists/BOOKMARK/${encodeURIComponent(book.id)}`, { method: 'DELETE' });
      window.localStorage.removeItem(`readsphere-bookmark-${book.id}`);
      onSave(next ? 'Bookmark saved' : 'Bookmark removed');
    } catch (cause) {
      setBookmarked(!next);
      onSave(cause instanceof Error ? cause.message : 'Could not update the bookmark.');
    }
  };
  useEffect(() => {
    if (!book || book.uploaded) return;
    let active = true;
    setProgressReadyId('');
    apiJson<{ position: string; percent: number } | null>(`/me/progress/${encodeURIComponent(book.id)}`)
      .then((saved) => {
        if (!active) return;
        const match = saved?.position.match(/^page:(\d+)$/);
        setPage(match ? Math.min(sampleCount, Math.max(1, Number(match[1]))) : 1);
        setProgressReadyId(book.id);
      })
      .catch(() => { if (active) setProgressReadyId(book.id); });
    return () => { active = false; };
  }, [book?.id, book?.uploaded, sampleCount]);
  useEffect(() => {
    if (!book || book.uploaded || progressReadyId !== book.id) return;
    const timer = window.setTimeout(() => {
      void apiJson(`/me/progress/${encodeURIComponent(book.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ position: `page:${page}`, percent: Math.round((page / sampleCount) * 100) }),
      }).catch(() => undefined);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [book?.id, book?.uploaded, page, progressReadyId, sampleCount]);
  if (!book) return <NotFoundPage />;
  if (book.uploaded) return <UploadedBookReader book={book} />;
  const pagePercent = Math.round((page / sampleCount) * 100);
  const captureSelection = () => {
    window.setTimeout(() => {
      const details = getReaderSelection(window.getSelection());
      if (!details) return;
      resetWordLookup();
      setSelection(details.text);
      setSelectionContext(details.context);
      setDictionary(details.isWord ? details.text.replace(/[.,!?;:]/g, '') : '');
      setAskOpen(false);
      setAssistantQuestion('');
    }, 0);
  };
  const savePassage = async (kind: 'highlight' | 'quote' | 'note') => {
    if (!selection.trim()) return;
    try {
      if (kind === 'note') {
        await apiJson('/me/notes', {
          method: 'POST',
          body: JSON.stringify({
            title: `Note from ${book.title}`,
            subtitle: `by ${book.author}`,
            body: selection,
            bookId: book.id,
            bookTitle: book.title,
          }),
        });
      } else {
        await apiJson('/me/passages', {
          method: 'POST',
          body: JSON.stringify({
            kind: kind === 'highlight' ? 'HIGHLIGHT' : 'QUOTE',
            text: selection,
            bookId: book.id,
            bookTitle: book.title,
            author: book.author,
            chapter: 'Chapter One',
            color: 'sage',
          }),
        });
      }
      onSave(kind === 'highlight' ? 'Passage added to Highlights' : kind === 'quote' ? 'Quote saved' : 'Passage saved to your Notepad');
      setSelection('');
      setSelectionContext('');
      setDictionary('');
      window.getSelection()?.removeAllRanges();
    } catch (cause) {
      onSave(cause instanceof Error ? cause.message : 'The selected passage could not be saved.');
    }
  };
  const clearSelection = () => {
    setSelection('');
    setSelectionContext('');
    setDictionary('');
    setAskOpen(false);
    setAssistantQuestion('');
    resetWordLookup();
    window.getSelection()?.removeAllRanges();
  };
  const selectParagraph = () => {
    setSelection(selectionContext);
    setDictionary('');
    setAskOpen(false);
    setAssistantQuestion('');
    resetWordLookup();
  };
  const showWordMeaning = () => {
    void lookupWord(dictionary);
  };
  return (
    <div className={`reader-page reader-theme-${theme}`}>
      <div className="reader-toolbar">
        <Link to={`/book/${book.id}`} className="reader-back"><Icon name="arrow" size={18} /><span>Book details</span></Link>
        <div className="reader-toolbar-actions">
          <span className="reader-sample-label">FREE SAMPLE</span>
          <ReaderSearch />
          <button className={`reader-icon-button ${bookmarked ? 'active' : ''}`} aria-label={bookmarked ? 'Remove bookmark' : 'Add bookmark'} aria-pressed={bookmarked} onClick={() => void toggleBookmark()}><Icon name="bookmark" size={18} /></button>
          <button className="reader-icon-button" aria-label="Decrease text size" onClick={() => setFontSize((size) => Math.max(16, size - 1))}><Icon name="minus" size={18} /></button>
          <span className="font-size-label">Aa</span>
          <button className="reader-icon-button" aria-label="Increase text size" onClick={() => setFontSize((size) => Math.min(26, size + 1))}><Icon name="plus" size={18} /></button>
          <button className={`reader-icon-button ${settingsOpen ? 'active' : ''}`} aria-label="Display settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}><Icon name="settings" size={17} /></button>
        </div>
      </div>
      {settingsOpen && <div className="reader-display-settings"><label>Theme<select value={theme} onChange={(event) => setTheme(event.target.value as typeof theme)}><option value="light">Light</option><option value="sepia">Sepia</option><option value="dark">Dark</option></select></label><label>Typeface<select value={font} onChange={(event) => setFont(event.target.value as typeof font)}><option value="serif">Book serif</option><option value="sans">Sans serif</option><option value="dyslexia">Dyslexia-friendly spacing</option></select></label><label>Line spacing<select value={lineSpacing} onChange={(event) => setLineSpacing(Number(event.target.value))}><option value={1.6}>Compact</option><option value={1.9}>Comfortable</option><option value={2.2}>Relaxed</option></select></label></div>}
      <article className="reading-content">
        <div className="reading-chapter"><span className="eyebrow">CHAPTER ONE</span><span className="chapter-rule" /></div>
        <h1>{book.title}</h1><p className="reading-byline">by {book.author}</p>
        <div className="reading-divider"><span>✳</span></div>
        <div className={`reading-text reader-font-${font}`} style={{ fontSize: `${fontSize}px`, lineHeight: lineSpacing }} onMouseUp={captureSelection} onTouchEnd={captureSelection}>
          {sampleParagraphs[book.id]?.slice((page - 1) * 2, page * 2).map((paragraph, index) => {
            const globalIndex = (page - 1) * 2 + index;
            return <p key={globalIndex} className={globalIndex === 2 && book.id === 'small-hours' ? 'dialogue' : ''}>{paragraph}</p>;
          })}
          {book.uploaded && <p>This title has no free reading preview. Return to the book page to see edition and price details.</p>}
        </div>
        {selection && dictionary
          ? <ReaderSelectionActions
            text={selection}
            isWord
            canSelectParagraph
            onMeaning={showWordMeaning}
            onSelectParagraph={selectParagraph}
            onSaveHighlight={() => savePassage('highlight')}
            onSaveQuote={() => savePassage('quote')}
            onAsk={() => { setAssistantQuestion(''); setAskOpen(true); }}
            onClear={clearSelection}
          />
          : selection && <div className="selection-tools">
            <div className="selection-tools-heading"><span className="eyebrow">SELECTED PASSAGE</span><button aria-label="Clear selection" onClick={clearSelection}><Icon name="close" size={15} /></button></div>
            <blockquote>{selection}</blockquote>
            <div>
              <button onClick={() => savePassage('highlight')}><Icon name="bookmark" size={15} /> Highlight</button>
              <button onClick={() => savePassage('note')}><Icon name="pen" size={15} /> Note</button>
              <button onClick={() => savePassage('quote')}><Icon name="quote" size={15} /> Save quote</button>
              <button onClick={() => { setAssistantQuestion(''); setAskOpen(true); }}><Icon name="sparkle" size={15} /> Ask AI</button>
            </div>
          </div>}
        {dictionary && (wordLoading || wordError || wordEntry) && (
          <section className="dictionary-inline" aria-live="polite">
            {wordLoading ? (
              <div className="dictionary-card"><span className="eyebrow">DICTIONARY · LOOKING UP</span><p>Looking up “{dictionary}” on the web…</p></div>
            ) : wordError ? (
              <div className="dictionary-card"><span className="eyebrow">DICTIONARY</span><p role="alert">{wordError}</p><a href={googleDefinitionUrl(dictionary)} target="_blank" rel="noreferrer">Search on Google ↗</a></div>
            ) : wordEntry ? <DictionaryResult entry={wordEntry} compact /> : null}
          </section>
        )}
        {askOpen && <BookCompanion
          context={selectionContext}
          initialQuestion={assistantQuestion}
          onClose={() => setAskOpen(false)}
        />}
        {page >= sampleCount && <div className="sample-end"><span className="sample-end-icon"><Icon name="sparkle" size={18} /></span><span>End of this free sample</span><Link to={`/book/${book.id}`}>Explore the book <span>↗</span></Link></div>}
        <div className="reader-progress"><span style={{ width: `${pagePercent}%` }} /></div>
        <div className="reader-page-count">
          <button className="quiet-text-button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>← Previous</button>
          <span>Sample · {pagePercent}%</span>
          <span>{page} / {sampleCount}</span>
          <button className="quiet-text-button" disabled={page >= sampleCount} onClick={() => setPage((current) => Math.min(sampleCount, current + 1))}>Next →</button>
        </div>
      </article>
    </div>
  );
}

function loadRazorpayCheckout() {
  type RazorpayConstructor = new (options: RazorpayCheckoutOptions) => { open: () => void };
  const razorpayWindow = window as Window & {
    Razorpay?: RazorpayConstructor;
  };
  if (razorpayWindow.Razorpay) return Promise.resolve(razorpayWindow.Razorpay);
  return new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => razorpayWindow.Razorpay
      ? resolve(razorpayWindow.Razorpay)
      : reject(new Error('Razorpay checkout did not load.'));
    script.onerror = () => reject(new Error('Could not load Razorpay checkout.'));
    document.head.append(script);
  });
}

type RazorpayCheckoutOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill: { email: string };
  handler: (result: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void;
};

function CheckoutModal({ request, onClose, onCompleted }: {
  request: CheckoutRequest; onClose: () => void; onCompleted: (bookId: string | null, kind?: string, articleId?: string | null) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [code, setCode] = useState('');
  const [options, setOptions] = useState<PaymentOptions | null>(null);
  const [provider, setProvider] = useState<'razorpay' | 'stripe'>('razorpay');
  const [currency, setCurrency] = useState<'USD' | 'INR'>('USD');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [authenticated, setAuthenticated] = useState(Boolean(window.sessionStorage.getItem('readsphere-access-token')));

  const priceCents = request.prices[currency];

  useEffect(() => {
    const query = new URLSearchParams({ currency });
    if (request.book?.id) query.set('bookId', request.book.id);
    if (request.articleId) query.set('articleId', request.articleId);
    fetch(`/payments/options?${query.toString()}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response));
        return response.json() as Promise<PaymentOptions>;
      })
      .then((result) => {
        setOptions(result);
        setProvider(result.razorpay ? 'razorpay' : 'stripe');
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Payment options are unavailable.'));
  }, [currency, request.book?.id, request.articleId]);

  const authenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch(`/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as AuthTokens & { twoFactorRequired?: boolean; challengeToken?: string };
      if (result.twoFactorRequired && result.challengeToken) {
        setChallengeToken(result.challengeToken);
        setCode('');
        setBusy(false);
        return;
      }
      if (!result.accessToken || !result.refreshToken) throw new Error('The server returned an invalid sign-in response.');
      window.sessionStorage.setItem('readsphere-access-token', result.accessToken);
      window.sessionStorage.setItem('readsphere-refresh-token', result.refreshToken);
      setAuthenticated(true);
      setBusy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign in.');
      setBusy(false);
    }
  };
  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/auth/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken, code }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const tokens = await response.json() as AuthTokens;
      window.sessionStorage.setItem('readsphere-access-token', tokens.accessToken);
      window.sessionStorage.setItem('readsphere-refresh-token', tokens.refreshToken);
      setChallengeToken('');
      setCode('');
      setAuthenticated(true);
      setBusy(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not verify the code.');
      setBusy(false);
    }
  };

  const startPayment = async () => {
    setBusy(true);
    setError('');
    try {
      if (!options) throw new Error('Payment options are still loading.');
      if (provider === 'stripe') {
        const response = await authenticatedFetch('/payments/stripe/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bookId: request.book?.id, articleId: request.articleId, kind: request.kind, days: request.days, plan: request.plan, tokenPack: request.tokenPack, currency }),
        });
        if (response.status === 401) setAuthenticated(false);
        if (!response.ok) throw new Error(await responseError(response));
        const result = await response.json() as { url: string };
        assignExternal(result.url);
        return;
      }

      const response = await authenticatedFetch('/payments/razorpay/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookId: request.book?.id, articleId: request.articleId, kind: request.kind, days: request.days, plan: request.plan, currency }),
      });
      if (response.status === 401) setAuthenticated(false);
      if (!response.ok) throw new Error(await responseError(response));
      const order = await response.json() as {
        id: string; paymentOrderId: string; amount: number; currency: string; keyId: string; bookTitle: string;
      };
      const Razorpay = await loadRazorpayCheckout();
      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: 'ReadSphere',
        description: order.bookTitle,
        order_id: order.id,
        prefill: { email },
        handler: async (result) => {
          try {
            const verification = await authenticatedFetch('/payments/razorpay/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                orderId: result.razorpay_order_id,
                paymentId: result.razorpay_payment_id,
                signature: result.razorpay_signature,
              }),
            });
            if (!verification.ok) throw new Error(await responseError(verification));
            const purchase = await verification.json() as { bookId: string | null; articleId?: string | null; kind?: string };
            onCompleted(purchase.bookId ?? request.book?.id ?? null, purchase.kind ?? request.kind, purchase.articleId ?? request.articleId ?? null);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Payment verification failed.');
            setBusy(false);
          }
        },
      });
      checkout.open();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not start checkout.');
      setBusy(false);
    }
  };

  const available = options?.[provider] ?? false;
  return (
    <div className="checkout-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose();
    }}>
      <section className="checkout-dialog" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <button className="checkout-close" aria-label="Close checkout" onClick={onClose}>×</button>
        <span className="eyebrow">SECURE CHECKOUT</span>
        <h2 id="checkout-title">{request.title}</h2>
        <p className="checkout-price">{formatMoney(priceCents, currency)}</p>
        <div className="checkout-currencies" role="group" aria-label="Currency">
          <button type="button" className={currency === 'USD' ? 'selected' : ''} aria-pressed={currency === 'USD'} onClick={() => setCurrency('USD')}>USD · {formatMoney(request.prices.USD, 'USD')}</button>
          <button type="button" className={currency === 'INR' ? 'selected' : ''} aria-pressed={currency === 'INR'} onClick={() => setCurrency('INR')}>INR · {formatMoney(request.prices.INR, 'INR')}</button>
        </div>
        {!authenticated ? <>
          <p>Sign in or create a reader account before purchasing.</p>
          <button
            className="google-login checkout-google"
            type="button"
            disabled={busy}
            onClick={() => {
              const query = new URLSearchParams({ returnTo: `${window.location.pathname}${window.location.search}` });
              assignExternal(`${import.meta.env.VITE_API_URL || ''}/auth/google?${query}`);
            }}
          >
            <span aria-hidden="true">G</span>{mode === 'login' ? 'Continue with Google' : 'Sign up with Google'}
          </button>
          {challengeToken ? <form className="checkout-form" onSubmit={(event) => void verifyCode(event)}>
            <p>Enter the 6-digit code from your authenticator app or a backup code.</p>
            <label>Authentication code<input required autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456" /></label>
            <button className="button button-dark" disabled={busy}>{busy ? 'Please wait…' : 'Verify and continue'}</button>
            <button type="button" className="checkout-switch" onClick={() => { setChallengeToken(''); setCode(''); setError(''); }}>Use a different account</button>
          </form> : <>
            <form className="checkout-form" onSubmit={(event) => void authenticate(event)}>
              <label>Email address<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
              <label>Password<input required type="password" minLength={10} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
              <button className="button button-dark" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in to continue' : 'Create account'}</button>
            </form>
            <button className="checkout-switch" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? 'New reader? Create an account' : 'Already have an account? Sign in'}
            </button>
          </>}
        </> : <>
          <p>Choose a payment provider. Available methods depend on provider and currency.</p>
          <div className="checkout-providers">
            {options?.razorpay && <button className={provider === 'razorpay' ? 'selected' : ''} onClick={() => setProvider('razorpay')}>Razorpay <small>Card · UPI</small></button>}
            {options?.stripe && <button className={provider === 'stripe' ? 'selected' : ''} onClick={() => setProvider('stripe')}>Stripe <small>Card{options.stripeUpi ? ' · UPI' : ''}</small></button>}
          </div>
          {!options && <p>Loading payment providers…</p>}
          {options && !options.razorpay && !options.stripe && <p className="checkout-error">Checkout is not configured. Add provider credentials to the API environment.</p>}
          {provider === 'stripe' && options?.stripeUpi && <p className="checkout-hint">Stripe UPI is available for INR payments when enabled in your Stripe account.</p>}
          <button className="button button-dark checkout-pay" disabled={!available || busy} onClick={() => void startPayment()}>
            {busy ? 'Starting checkout…' : `Continue · ${formatMoney(priceCents, currency)}`}
          </button>
        </>}
        {error && <p className="checkout-error" role="alert">{error}</p>}
        <small className="checkout-security">Your price is calculated from the catalog. We never store card or UPI details.</small>
      </section>
    </div>
  );
}

function CheckoutSuccessPage({ onCompleted }: { onCompleted: (bookId: string | null, kind?: string, articleId?: string | null) => void }) {
  const [params] = useSearchParams();
  const sessionId = params.get('session_id');
  const [paidKind, setPaidKind] = useState('');
  const [message, setMessage] = useState('Confirming your payment…');
  const [status, setStatus] = useState<'loading' | 'paid' | 'pending' | 'error'>('loading');
  useEffect(() => {
    if (!sessionId) {
      setMessage('No Stripe checkout session was provided.');
      setStatus('error');
      return;
    }
    let active = true;
    const confirmPayment = async () => {
      try {
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const response = await authenticatedFetch(`/payments/stripe/sessions/${encodeURIComponent(sessionId)}`);
          if (!response.ok) throw new Error(await responseError(response));
          const result = await response.json() as { bookId?: string | null; articleId?: string | null; kind?: string; paid?: boolean; pending?: boolean };
          if (result.paid) {
            if (active) {
              onCompleted(result.bookId ?? null, result.kind ?? 'EBOOK', result.articleId ?? null);
              setPaidKind(result.kind ?? 'EBOOK');
              setMessage(result.kind === 'ARTICLE' ? 'Payment confirmed. The article is now unlocked.' : 'Payment confirmed. Your purchase or rental is now active.');
              setStatus('paid');
            }
            return;
          }
          if (attempt < 5) await new Promise((resolve) => window.setTimeout(resolve, 2000));
        }
        if (active) {
          setMessage('Your payment is processing. The ebook will appear in your library when the provider confirms it.');
          setStatus('pending');
        }
      } catch (cause) {
        if (active) {
          setMessage(cause instanceof Error ? cause.message : 'We could not confirm the payment.');
          setStatus('error');
        }
      }
    };
    void confirmPayment();
    return () => { active = false; };
  }, [sessionId]);
  return <div className="empty-state checkout-result">
    <span className="empty-icon"><Icon name={status === 'error' ? 'close' : 'book'} size={24} /></span>
    <h2>{status === 'error' ? 'Payment confirmation needed' : status === 'pending' ? 'Payment processing' : status === 'paid' ? 'Thank you for your purchase' : 'Confirming payment'}</h2>
    <p>{message}</p>
    <Link className="button button-dark" to={paidKind === 'ARTICLE' ? '/space' : '/shelf'}>{paidKind === 'ARTICLE' ? 'Go to Space' : 'Go to my shelf'} <span>↗</span></Link>
  </div>;
}

function NotFoundPage() {
  return <div className="empty-state not-found"><span className="empty-icon"><Icon name="book" size={24} /></span><h2>We couldn't find that page</h2><p>It may have moved, or it may just need a fresh start.</p><Link to="/" className="button button-dark">Back to discover <span>↗</span></Link></div>;
}

function App() {
  const isEmbeddedFrame = window.self !== window.top;
  if (!isEmbeddedFrame && (new URLSearchParams(window.location.search).get('shell') === 'mobile' || Capacitor.isNativePlatform())) {
    return <MobileApp />;
  }
  return <BrowserRouter><AppContent /></BrowserRouter>;
}

export default App;

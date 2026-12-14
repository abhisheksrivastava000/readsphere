import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  BrowserRouter,
  Link,
  NavLink,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import BookCover from './components/BookCover';
import { Icon, type IconName } from './components/Icon';
import { books, genres, getBook, type Book } from './data/books';
import {
  BookStudioPage,
  DictionaryPage,
  GoalsPage,
  HighlightsPage,
  LoginPage,
  NotepadPage,
  ProfilePage,
  RequestsPage,
  SavedPage,
  SettingsPage,
  SpacePage,
  SubscriptionPage,
} from './pages/PreviewPages';

function readIds(key: string) {
  const stored = window.localStorage.getItem(key);
  return stored ? stored.split(',').filter(Boolean) : [];
}

function AppContent() {
  const [shelfIds, setShelfIds] = useState<string[]>(() => readIds('readsphere-shelf'));
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => readIds('readsphere-wishlist'));
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const overflowItems: { label: string; path: string; icon: IconName }[] = [
    { label: 'Sign in / create account', path: '/login', icon: 'user' },
    { label: 'Profile', path: '/profile', icon: 'user' },
    { label: 'Dictionary', path: '/dictionary', icon: 'search' },
    { label: 'Highlights', path: '/highlights', icon: 'bookmark' },
    { label: 'Saved quotes', path: '/saved', icon: 'quote' },
    { label: 'Reading goals', path: '/goals', icon: 'target' },
    { label: 'Personal notepad', path: '/notepad', icon: 'pen' },
    { label: 'Book Studio', path: '/studio', icon: 'book' },
    { label: 'Book requests', path: '/requests', icon: 'list' },
    { label: 'Rentals & membership', path: '/membership', icon: 'headphones' },
    { label: 'Settings & security', path: '/settings', icon: 'settings' },
  ];

  useEffect(() => {
    window.localStorage.setItem('readsphere-shelf', shelfIds.join(','));
  }, [shelfIds]);

  useEffect(() => {
    window.localStorage.setItem('readsphere-wishlist', wishlistIds.join(','));
  }, [wishlistIds]);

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
  const toggleWishlist = (id: string) => {
    const saved = wishlistIds.includes(id);
    setWishlistIds((current) => saved ? current.filter((item) => item !== id) : [...current, id]);
    notify(saved ? 'Removed from your read-list' : 'Added to your read-list');
  };
  const addSampleToShelf = (id: string) => {
    setShelfIds((current) => current.includes(id) ? current : [...current, id]);
    notify('Sample added to your demo shelf');
  };
  const removeFromShelf = (id: string) => {
    setShelfIds((current) => current.filter((item) => item !== id));
    notify('Book removed from your shelf');
  };
  const openSample = (id: string) => {
    addSampleToShelf(id);
    navigate(`/reader/${id}`);
  };
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(`/search?q=${encodeURIComponent(search.trim())}`);
  };

  return (
    <div className="app-frame">
      <aside className="sidebar">
        <Link className="brand" to="/" aria-label="ReadSphere home">
          <span className="brand-mark"><Icon name="book" size={22} /></span>
          <span className="brand-name">readsphere<span>.</span></span>
        </Link>
        <div className="sidebar-label">YOUR LIBRARY</div>
        <nav className="side-nav" aria-label="Main navigation">
          <NavLink end to="/" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="store" />Store</NavLink>
          <NavLink to="/shelf" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="shelf" />My shelf<span className="nav-count">{shelfIds.length}</span></NavLink>
          <NavLink to="/wishlist" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="heart" />Read-list<span className="nav-count">{wishlistIds.length}</span></NavLink>
          <NavLink to="/space" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="space" />Space<span className="soon-dot" /></NavLink>
        </nav>
        <div className="sidebar-note">
          <div className="note-icon"><Icon name="sparkle" size={17} /></div>
          <p>Make a little room<br />for a good story.</p>
          <span>One page at a time.</span>
        </div>
        <div className="sidebar-profile">
          <div className="avatar">R</div>
          <div><strong>Reader</strong><span>Free account</span></div>
          <button className="icon-button profile-menu" aria-label="More account options" onClick={() => notify('Account settings will be available when sign-in is connected.')}>···</button>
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
            <div className="overflow-wrap">
              <button className={`more-button ${moreOpen ? 'active' : ''}`} aria-label="More features" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}><Icon name="menu" size={18} /><span>More</span></button>
              {moreOpen && <div className="overflow-menu" aria-label="More features menu">{overflowItems.map((item) => <Link key={item.path} to={item.path} onClick={() => setMoreOpen(false)}><Icon name={item.icon} size={16} />{item.label}</Link>)}</div>}
            </div>
            <Link to="/profile" className="avatar top-avatar" aria-label="Profile">R</Link>
          </div>
        </header>

        <main className="page-content">
          <Routes>
            <Route path="/" element={<StorePage onOpenSample={openSample} wishlistIds={wishlistIds} shelfIds={shelfIds} onToggleWishlist={toggleWishlist} />} />
            <Route path="/search" element={<SearchPage wishlistIds={wishlistIds} onToggleWishlist={toggleWishlist} />} />
            <Route path="/book/:id" element={<BookDetailPage shelfIds={shelfIds} wishlistIds={wishlistIds} onOpenSample={openSample} onToggleWishlist={toggleWishlist} onAddSample={addSampleToShelf} onNotify={notify} />} />
            <Route path="/reader/:id" element={<ReaderPage onSave={notify} />} />
            <Route path="/shelf" element={<ShelfPage ids={shelfIds} wishlistIds={wishlistIds} onToggleWishlist={toggleWishlist} onOpenSample={openSample} onRemoveFromShelf={removeFromShelf} />} />
            <Route path="/wishlist" element={<WishlistPage ids={wishlistIds} onToggleWishlist={toggleWishlist} onOpenSample={openSample} />} />
            <Route path="/highlights" element={<HighlightsPage />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/goals" element={<GoalsPage />} />
            <Route path="/notepad" element={<NotepadPage />} />
            <Route path="/studio" element={<BookStudioPage />} />
            <Route path="/requests" element={<RequestsPage />} />
            <Route path="/membership" element={<SubscriptionPage />} />
            <Route path="/login" element={<LoginPage onNotify={notify} />} />
            <Route path="/dictionary" element={<DictionaryPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/space" element={<SpacePage onNotify={notify} />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <NavLink end to="/"><Icon name="store" size={21} /><span>Store</span></NavLink>
        <NavLink to="/shelf"><Icon name="shelf" size={21} /><span>Shelf</span></NavLink>
        <NavLink to="/wishlist"><Icon name="heart" size={21} /><span>Saved</span></NavLink>
        <NavLink to="/space"><Icon name="space" size={21} /><span>Space</span></NavLink>
      </nav>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function SectionHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return <div className="section-heading"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2></div>{action}</div>;
}

function BookCard({ book, saved, onToggleWishlist }: { book: Book; saved: boolean; onToggleWishlist: (id: string) => void }) {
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
        <div className="book-meta"><span className="rating"><span aria-hidden="true">★</span> {book.rating.toFixed(1)}</span><span>{book.readTime}</span></div>
      </div>
    </article>
  );
}

function BookRow({ title, eyebrow, items, wishlistIds, onToggleWishlist, action }: {
  title: string; eyebrow?: string; items: Book[]; wishlistIds: string[]; onToggleWishlist: (id: string) => void; action?: ReactNode;
}) {
  return (
    <section className="book-row-section">
      <SectionHeading eyebrow={eyebrow} title={title} action={action} />
      <div className="book-grid">
        {items.map((book) => <BookCard key={book.id} book={book} saved={wishlistIds.includes(book.id)} onToggleWishlist={onToggleWishlist} />)}
      </div>
    </section>
  );
}

function StorePage({ onOpenSample, wishlistIds, shelfIds, onToggleWishlist }: { onOpenSample: (id: string) => void; wishlistIds: string[]; shelfIds: string[]; onToggleWishlist: (id: string) => void }) {
  const featured = books.find((book) => book.featured) ?? books[0];
  const recentBook = books.find((book) => shelfIds.includes(book.id));
  const recommendations = recentBook
    ? books.filter((book) => book.id !== recentBook.id && (book.genre === recentBook.genre || book.author === recentBook.author)).slice(0, 4)
    : books.filter((book) => book.rating >= 4.8).slice(0, 4);
  return (
    <div className="store-page">
      <div className="demo-banner"><span className="demo-pulse" /> Preview edition <span className="banner-divider">·</span> Browse original sample titles; checkout is not connected yet.</div>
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

      <BookRow eyebrow="PICKED FOR YOU" title="A good place to begin" items={books.slice(0, 4)} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} action={<Link className="text-link" to="/search">See all books <span>↗</span></Link>} />
      <BookRow eyebrow={recentBook ? `BECAUSE YOU READ ${recentBook.title.toUpperCase()}` : 'READER FAVORITES'} title={recentBook ? 'A few more in that spirit' : 'Readers are loving these'} items={recommendations.length ? recommendations : books.filter((book) => book.id !== recentBook?.id).slice(0, 4)} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} />

      <section className="genre-section">
        <SectionHeading eyebrow="FOLLOW YOUR CURIOSITY" title="Browse by mood" />
        <div className="genre-grid">
          {genres.slice(0, 6).map((genre, index) => (
            <Link key={genre} to={`/search?genre=${encodeURIComponent(genre)}`} className={`genre-tile genre-${index + 1}`}>
              <span className="genre-number">0{index + 1}</span><span>{genre}</span><span className="genre-arrow">↗</span>
            </Link>
          ))}
        </div>
      </section>

      <BookRow eyebrow="A LITTLE SOMETHING DIFFERENT" title="Stories for the in-between" items={books.slice(4)} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} />
      <footer className="page-footer"><span>readsphere<span className="brand-period">.</span></span><span>Read something that matters to you.</span><span>Preview edition · 2026</span></footer>
    </div>
  );
}

function SearchPage({ wishlistIds, onToggleWishlist }: { wishlistIds: string[]; onToggleWishlist: (id: string) => void }) {
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const genre = params.get('genre') ?? '';
  const [mode, setMode] = useState<'title' | 'author' | 'genre' | 'story'>('title');
  const [sort, setSort] = useState('recommended');
  const results = useMemo(() => {
    const filtered = books.filter((book) => {
      const haystack = mode === 'author' ? book.author : mode === 'genre' ? book.genre : mode === 'story' ? `${book.description} ${book.tagline} ${book.genre}` : book.title;
      const matchesQuery = !query || haystack.toLowerCase().includes(query.toLowerCase());
      const matchesGenre = !genre || book.genre === genre;
      return matchesQuery && matchesGenre;
    });
    if (sort === 'rating') return filtered.sort((a, b) => b.rating - a.rating);
    if (sort === 'title') return filtered.sort((a, b) => a.title.localeCompare(b.title));
    return filtered;
  }, [query, genre, sort, mode]);
  return (
    <div className="listing-page">
      <div className="page-intro"><span className="eyebrow">THE BOOKSHELF</span><h1>{genre || (query ? 'Search results' : 'Explore the collection')}</h1><p>Good books for wherever your mind wants to wander.</p></div>
      <div className="search-modes" role="tablist" aria-label="Search type">{([{ id: 'title', label: 'Title' }, { id: 'author', label: 'Author' }, { id: 'genre', label: 'Genre' }, { id: 'story', label: 'AI story search' }] as const).map((item) => <button key={item.id} role="tab" aria-selected={mode === item.id} className={mode === item.id ? 'active' : ''} onClick={() => setMode(item.id)}>{item.label}</button>)}</div>
      {mode === 'story' && <div className="ai-preview-note"><Icon name="sparkle" size={16} /> Story matching is a local catalogue preview. AI search will be connected to the book catalogue later.</div>}
      <div className="filter-bar">
        <div className="filter-chips">
          <button className={`filter-chip ${!genre ? 'selected' : ''}`} onClick={() => setParams(query ? { q: query } : {})}>All books</button>
          {genres.map((item) => <button key={item} className={`filter-chip ${genre === item ? 'selected' : ''}`} onClick={() => setParams({ ...(query ? { q: query } : {}), genre: item })}>{item}</button>)}
        </div>
        <label className="sort-control">Sort by <select value={sort} onChange={(event) => setSort(event.target.value)}><option value="recommended">Recommended</option><option value="rating">Top rated</option><option value="title">Title A–Z</option></select></label>
      </div>
      {results.length ? <div className="book-grid search-grid">{results.map((book) => <BookCard key={book.id} book={book} saved={wishlistIds.includes(book.id)} onToggleWishlist={onToggleWishlist} />)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name="search" size={24} /></span><h2>No books found</h2><p>Try a different title, author, or genre.</p><button className="button button-outline" onClick={() => setParams({})}>Clear filters</button></div>}
    </div>
  );
}

function BookDetailPage({ shelfIds, wishlistIds, onOpenSample, onToggleWishlist, onAddSample, onNotify }: {
  shelfIds: string[]; wishlistIds: string[]; onOpenSample: (id: string) => void; onToggleWishlist: (id: string) => void; onAddSample: (id: string) => void; onNotify: (message: string) => void;
}) {
  const { id } = useParams();
  const book = getBook(id);
  if (!book) return <NotFoundPage />;
  const isOnShelf = shelfIds.includes(book.id);
  const related = books.filter((item) => item.id !== book.id && item.genre === book.genre).slice(0, 3);
  return <BookDetailContent key={book.id} book={book} isOnShelf={isOnShelf} related={related} wishlistIds={wishlistIds} onOpenSample={onOpenSample} onToggleWishlist={onToggleWishlist} onAddSample={onAddSample} onNotify={onNotify} />;
}

function BookDetailContent({ book, isOnShelf, related, wishlistIds, onOpenSample, onToggleWishlist, onAddSample, onNotify }: {
  book: Book; isOnShelf: boolean; related: Book[]; wishlistIds: string[]; onOpenSample: (id: string) => void; onToggleWishlist: (id: string) => void; onAddSample: (id: string) => void; onNotify: (message: string) => void;
}) {
  const [rating, setRating] = useState<number>(() => Number(window.localStorage.getItem(`readsphere-rating-${book.id}`) ?? 0));
  const [comment, setComment] = useState('');
  const [comments, setComments] = useState<{ body: string; author: string; createdAt: string }[]>(() => {
    const saved = JSON.parse(window.localStorage.getItem(`readsphere-comments-${book.id}`) ?? '[]') as (string | { body: string; author: string; createdAt: string })[];
    return saved.map((item) => typeof item === 'string' ? { body: item, author: 'Reader', createdAt: new Date().toISOString() } : item);
  });
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [rentalType, setRentalType] = useState<'ebook' | 'audio'>('ebook');
  const [rentalDays, setRentalDays] = useState(7);
  const [rentalOpen, setRentalOpen] = useState(false);
  const rentalMultiplier = rentalDays === 7 ? 1 : rentalDays === 14 ? 1.6 : 2.5;
  const rentalPrice = Math.min(book.price * 0.6, Math.max(1.49, book.wordCount / 1000 * 0.07 * rentalMultiplier));
  const submitComment = (event: FormEvent) => {
    event.preventDefault();
    const body = comment.trim();
    if (!body) return;
    if (/<\s*(img|video|audio|iframe)|!\[[^\]]*\]\s*\(|data:image/i.test(body)) {
      onNotify('Comments accept text only; media and embedded content are not allowed.');
      return;
    }
    const next = [{ body: body.slice(0, 2000), author: 'Reader', createdAt: new Date().toISOString() }, ...comments];
    setComments(next); window.localStorage.setItem(`readsphere-comments-${book.id}`, JSON.stringify(next)); setComment('');
  };
  const deleteComment = (index: number) => {
    if (!window.confirm('Delete your comment?')) return;
    const next = comments.filter((_, commentIndex) => commentIndex !== index);
    setComments(next);
    window.localStorage.setItem(`readsphere-comments-${book.id}`, JSON.stringify(next));
  };
  return (
    <div className="detail-page">
      <Link to="/" className="back-link"><Icon name="arrow" size={17} /> Back to discover</Link>
      <section className="detail-main">
        <div className="detail-cover-wrap"><BookCover book={book} size="large" /><span className="cover-shadow" /></div>
        <div className="detail-info">
          <span className="eyebrow">{book.genre.toUpperCase()} <span className="eyebrow-dot">·</span> EDITOR'S PICK</span>
          <h1>{book.title}</h1>
          <p className="detail-author">by <span>{book.author}</span></p>
          <div className="detail-rating"><span>★</span> <strong>{book.rating.toFixed(1)}</strong><span className="rating-divider">/</span><span>{book.ratingCount} reader ratings</span></div>
          <p className="detail-tagline">{book.tagline}</p>
          <p className="detail-description">{book.description}</p>
          <div className="detail-facts"><span><Icon name="clock" size={16} /> {book.readTime}</span><span><Icon name="book" size={16} /> ~{book.wordCount.toLocaleString()} words</span><span><Icon name="headphones" size={16} /> Audio planned</span></div>
          <div className="detail-actions">
            <button className="button button-dark" onClick={() => onOpenSample(book.id)}>{isOnShelf ? 'Continue sample' : 'Read free sample'} <span>↗</span></button>
            <button className={`button button-outline ${wishlistIds.includes(book.id) ? 'wishlisted' : ''}`} onClick={() => onToggleWishlist(book.id)}><Icon name="heart" size={17} /> {wishlistIds.includes(book.id) ? 'Saved' : 'Add to read-list'}</button>
          </div>
          <div className="purchase-options">
            <button onClick={() => onNotify('Ebook checkout is not connected. No payment was taken.')}><Icon name="book" size={16} /><span><strong>Buy ebook</strong><small>${book.price.toFixed(2)}</small></span></button>
            <button onClick={() => { setRentalType('ebook'); setRentalOpen((open) => !open); }}><Icon name="clock" size={16} /><span><strong>Rent to read</strong><small>Price based on length</small></span></button>
            <button onClick={() => onNotify('Audiobook purchasing is not connected yet.')}><Icon name="headphones" size={16} /><span><strong>Buy audiobook</strong><small>Audio edition</small></span></button>
            <button onClick={() => { setRentalType('audio'); setRentalOpen((open) => !open); }}><Icon name="headphones" size={16} /><span><strong>Rent audiobook</strong><small>Temporary access</small></span></button>
          </div>
          {rentalOpen && <div className="rental-quote"><div><span className="eyebrow">{rentalType === 'ebook' ? 'EBOOK RENTAL' : 'AUDIOBOOK RENTAL'} · ESTIMATE</span><strong>{book.wordCount.toLocaleString()} words</strong></div><label>Access<select value={rentalDays} onChange={(event) => setRentalDays(Number(event.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option></select></label><div className="rental-price"><small>Example price</small><strong>${rentalPrice.toFixed(2)}</strong></div><button className="button button-dark" onClick={() => onNotify('Rental checkout is not connected. This is an example quote only; no payment was taken.')}>Continue <span>↗</span></button><small className="rental-disclaimer">Illustrative length-based estimate, capped at 60% of the ebook price. Final pricing requires publisher and payment integrations.</small></div>}
          <div className="commerce-note"><span className="commerce-lock">i</span><span>Purchase and rentals are not available in this preview. No payment will be taken.</span></div>
          {!isOnShelf && <button className="quiet-text-button" onClick={() => onAddSample(book.id)}>Add sample to my demo shelf</button>}
        </div>
      </section>
      <section className="book-community">
        <div className="rating-panel"><span className="eyebrow">YOUR READING EXPERIENCE</span><h2>Rate this book</h2><p>Your rating is saved on this device.</p><div className="star-picker" role="radiogroup" aria-label="Rate this book">{[1,2,3,4,5].map((star) => <button key={star} role="radio" aria-checked={rating === star} aria-label={`${star} star${star > 1 ? 's' : ''}`} className={rating >= star ? 'chosen' : ''} onClick={() => { setRating(star); window.localStorage.setItem(`readsphere-rating-${book.id}`, String(star)); }}>{rating >= star ? '★' : '☆'}</button>)}</div></div>
        <div className="comments-panel"><span className="eyebrow">A TEXT-ONLY CONVERSATION</span><h2>Reader comments</h2><form className="comment-form" onSubmit={submitComment}><textarea maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="What did this story make you think about?" aria-label="Write a comment" /><div><span>{comment.length}/2,000 · Text only</span><button className="button button-dark" type="submit">Post comment</button></div></form>{comments.map((item, index) => <article className="reader-comment" key={`${item.createdAt}-${index}`}><span className="avatar">R</span><div><strong>{item.author} · {new Date(item.createdAt).toLocaleDateString()}</strong><p>{item.body}</p><button className="reader-comment-delete" onClick={() => deleteComment(index)}>Delete comment</button></div></article>)}</div>
      </section>
      <section className="book-ai-preview"><div><span className="eyebrow"><Icon name="sparkle" size={14} /> READING COMPANION</span><h2>Curious about the story?</h2><p>Ask about characters, themes, or a passage. Spoiler-safe mode is shown as the default. AI chat is not connected in this preview.</p></div><button className="button button-outline" onClick={() => setAiOpen((open) => !open)}>{aiOpen ? 'Close book chat' : 'Ask about this book'} <span>↗</span></button>{aiOpen && <div className="book-ai-form"><label className="spoiler-toggle"><input type="checkbox" defaultChecked /> Spoiler-safe · answers stop at your reading position</label><div className="prompt-chips">{['Discuss a character', 'Explain a theme', 'Recap so far'].map((prompt) => <button key={prompt} onClick={() => setAiPrompt(prompt)}>{prompt}</button>)}</div><form onSubmit={(event) => { event.preventDefault(); onNotify('Book AI is not connected yet. Your prompt was not sent.'); setAiPrompt(''); }}><input aria-label="Question about this book" value={aiPrompt} onChange={(event) => setAiPrompt(event.target.value)} placeholder={`Ask something about ${book.title}...`} /><button className="button button-dark" type="submit">Ask</button></form></div>}</section>
      <section className="detail-extra"><div className="detail-extra-copy"><span className="eyebrow">A NOTE FROM THE EDITORS</span><h2>For the days when<br />you want to get lost.</h2><p>We think the best stories meet you where you are, then leave you somewhere new. This one does both.</p></div><div className="quote-card"><span className="quote-mark">“</span><p>{book.tagline}</p><span>— from the ReadSphere editors</span></div></section>
      {related.length > 0 && <BookRow eyebrow="KEEP EXPLORING" title="More in this corner" items={related} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} />}
    </div>
  );
}

function ShelfPage({ ids, wishlistIds, onToggleWishlist, onOpenSample, onRemoveFromShelf }: { ids: string[]; wishlistIds: string[]; onToggleWishlist: (id: string) => void; onOpenSample: (id: string) => void; onRemoveFromShelf: (id: string) => void }) {
  const [activeTab, setActiveTab] = useState<'shelf' | 'wishlist'>('shelf');
  const shelfBooks = books.filter((book) => ids.includes(book.id));
  const wantedBooks = books.filter((book) => wishlistIds.includes(book.id));
  const shown = activeTab === 'shelf' ? shelfBooks : wantedBooks;
  return (
    <div className="listing-page shelf-page">
      <div className="page-intro"><span className="eyebrow">YOUR LITTLE CORNER</span><h1>My shelf</h1><p>Your reading life, gathered in one place.</p></div>
      <div className="shelf-tabs" role="tablist" aria-label="Shelf views">
        <button role="tab" aria-selected={activeTab === 'shelf'} className={activeTab === 'shelf' ? 'active' : ''} onClick={() => setActiveTab('shelf')}>Samples <span>{shelfBooks.length}</span></button>
        <button role="tab" aria-selected={activeTab === 'wishlist'} className={activeTab === 'wishlist' ? 'active' : ''} onClick={() => setActiveTab('wishlist')}>Read-list <span>{wantedBooks.length}</span></button>
      </div>
      <div className="shelf-context"><span className="context-dot" /> This preview stores sample titles on this device only.</div>
      {shown.length ? <div className="book-grid search-grid">{shown.map((book) => <div className="shelf-card" key={book.id}><BookCard book={book} saved={wishlistIds.includes(book.id)} onToggleWishlist={onToggleWishlist} />{activeTab === 'shelf' && <div className="shelf-card-actions"><button className="shelf-read-button" onClick={() => onOpenSample(book.id)}>Read sample <span>→</span></button><button className="shelf-remove-button" onClick={() => { if (window.confirm(`Remove "${book.title}" from your shelf?`)) onRemoveFromShelf(book.id); }}>Remove from shelf</button></div>}</div>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name={activeTab === 'shelf' ? 'book' : 'heart'} size={24} /></span><h2>{activeTab === 'shelf' ? 'A shelf with room to grow' : 'Your read-list is waiting'}</h2><p>{activeTab === 'shelf' ? 'Open a free sample and it will be waiting here when you return.' : 'Save a book you like and find it here again.'}</p><Link className="button button-dark" to="/">Find a good read <span>↗</span></Link></div>}
    </div>
  );
}

function WishlistPage({ ids, onToggleWishlist, onOpenSample }: { ids: string[]; onToggleWishlist: (id: string) => void; onOpenSample: (id: string) => void }) {
  const saved = books.filter((book) => ids.includes(book.id));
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

function ReaderPage({ onSave }: { onSave: (message: string) => void }) {
  const { id } = useParams();
  const book = getBook(id);
  const [fontSize, setFontSize] = useState(19);
  const [bookmarked, setBookmarked] = useState(false);
  const [selection, setSelection] = useState('');
  const [dictionary, setDictionary] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'sepia' | 'dark'>('light');
  const [font, setFont] = useState<'serif' | 'sans' | 'dyslexia'>('serif');
  const [lineSpacing, setLineSpacing] = useState(1.9);
  useEffect(() => {
    setBookmarked(window.localStorage.getItem(`readsphere-bookmark-${id}`) === 'saved');
  }, [id]);
  if (!book) return <NotFoundPage />;
  const captureSelection = () => {
    window.setTimeout(() => {
      const text = window.getSelection()?.toString().trim() ?? '';
      if (!text) return;
      setSelection(text);
      setDictionary(text.split(/\s+/).length === 1 ? text.replace(/[.,!?;:]/g, '') : '');
    }, 0);
  };
  const savePassage = (kind: 'highlight' | 'quote' | 'note') => {
    const key = kind === 'highlight' ? 'readsphere-highlights' : kind === 'quote' ? 'readsphere-quotes' : 'readsphere-notes';
    const existing = JSON.parse(window.localStorage.getItem(key) ?? '[]') as (string | { title: string; body: string; updated: string; bookId?: string; bookTitle?: string; author?: string; chapter?: string; color?: string; text?: string; createdAt?: string })[];
    const passage = { text: selection, bookId: book.id, bookTitle: book.title, author: book.author, chapter: 'Chapter One', color: 'sage', createdAt: new Date().toISOString() };
    const next = kind === 'note' ? [{ title: `Note from ${book.title}`, body: selection, updated: new Date().toLocaleDateString() }, ...existing] : [passage, ...existing];
    window.localStorage.setItem(key, JSON.stringify(next));
    onSave(kind === 'highlight' ? 'Passage added to Highlights' : kind === 'quote' ? 'Quote saved' : 'Passage saved to your Notepad');
    setSelection('');
    window.getSelection()?.removeAllRanges();
  };
  const definitions: Record<string, string> = { quiet: 'Making little or no noise; calm or still.', island: 'A piece of land surrounded by water.', promise: 'A declaration that something will or will not be done.' };
  const definition = dictionary ? definitions[dictionary.toLowerCase()] : '';
  return (
    <div className={`reader-page reader-theme-${theme}`}>
      <div className="reader-toolbar">
        <Link to={`/book/${book.id}`} className="reader-back"><Icon name="arrow" size={18} /><span>Book details</span></Link>
        <div className="reader-toolbar-actions">
          <span className="reader-sample-label">FREE SAMPLE</span>
          <button className={`reader-icon-button ${bookmarked ? 'active' : ''}`} aria-label={bookmarked ? 'Remove bookmark' : 'Add bookmark'} aria-pressed={bookmarked} onClick={() => { const next = !bookmarked; setBookmarked(next); if (next) window.localStorage.setItem(`readsphere-bookmark-${book.id}`, 'saved'); else window.localStorage.removeItem(`readsphere-bookmark-${book.id}`); onSave(next ? 'Bookmark saved on this device' : 'Bookmark removed'); }}><Icon name="bookmark" size={18} /></button>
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
          {(sampleParagraphs[book.id] ?? []).map((paragraph, index) => <p key={index} className={index === 2 && book.id === 'small-hours' ? 'dialogue' : ''}>{paragraph}</p>)}
        </div>
        {selection && <div className="selection-tools"><span className="eyebrow">SELECTED PASSAGE</span><blockquote>{selection}</blockquote><div><button onClick={() => savePassage('highlight')}><Icon name="bookmark" size={15} /> Highlight</button><button onClick={() => savePassage('note')}><Icon name="pen" size={15} /> Note</button><button onClick={() => savePassage('quote')}><Icon name="quote" size={15} /> Save quote</button><button onClick={() => { setAskOpen(true); setDictionary(''); }}><Icon name="sparkle" size={15} /> Ask AI</button></div></div>}
        {dictionary && <aside className="dictionary-card"><span className="eyebrow">DICTIONARY · PREVIEW</span><strong>{dictionary}</strong><p>{definition || 'This demo dictionary has no definition for this word yet.'}</p><button onClick={() => { setAskOpen(true); setQuestion(`What does “${dictionary}” mean in this passage?`); }}>Ask about it in context</button></aside>}
        {askOpen && <aside className="reader-ai-card"><div><span className="eyebrow"><Icon name="sparkle" size={13} /> BOOK COMPANION · DEMO</span><button aria-label="Close AI preview" onClick={() => setAskOpen(false)}><Icon name="close" size={16} /></button></div><p>{selection ? `You selected: “${selection.slice(0, 180)}${selection.length > 180 ? '…' : ''}”` : 'Ask a question about the passage.'}</p><div className="prompt-chips">{['Explain simply', 'Summarise this', 'What does this mean here?'].map((prompt) => <button key={prompt} onClick={() => setQuestion(prompt)}>{prompt}</button>)}</div><form onSubmit={(event) => { event.preventDefault(); onSave('AI companion is not connected. Your question was not sent.'); setQuestion(''); }}><input value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask a question about this passage..." /><button className="button button-dark" type="submit">Ask</button></form><small>In the full app, answers will use book context, include citations, and respect your reading position.</small></aside>}
        <div className="sample-end"><span className="sample-end-icon"><Icon name="sparkle" size={18} /></span><span>End of this free sample</span><Link to={`/book/${book.id}`}>Explore the book <span>↗</span></Link></div>
        <div className="reader-progress"><span style={{ width: '18%' }} /></div>
        <div className="reader-page-count"><span>Sample · 18%</span><span>1 / 6</span></div>
      </article>
    </div>
  );
}

function NotFoundPage() {
  return <div className="empty-state not-found"><span className="empty-icon"><Icon name="book" size={24} /></span><h2>We couldn't find that page</h2><p>It may have moved, or it may just need a fresh start.</p><Link to="/" className="button button-dark">Back to discover <span>↗</span></Link></div>;
}

function App() {
  return <BrowserRouter><AppContent /></BrowserRouter>;
}

export default App;

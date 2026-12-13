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
import { books, genres, getBook, type Book } from './data/books';

type IconName = 'book' | 'store' | 'shelf' | 'space' | 'search' | 'heart' | 'arrow' | 'clock' | 'sparkle' | 'close' | 'plus' | 'minus' | 'bookmark' | 'check' | 'menu';

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };
  const shapes: Record<IconName, ReactNode> = {
    book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5z" /><path d="M4 17.5A2.5 2.5 0 0 1 6.5 15H20M8 7h8M8 10h6" /></>,
    store: <><path d="M3 10v10h18V10M2 4h20l-1.5 6H3.5z" /><path d="M9 20v-6h6v6M7 4v6m5-6v6m5-6v6" /></>,
    shelf: <><path d="M4 4h16v16H4zM4 9h16M4 15h16M9 4v5m6-5v5M9 15v5m6-5v5" /></>,
    space: <><path d="M12 3 14.4 9.6 21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z" /><path d="m19 3 .7 2.3L22 6l-2.3.7L19 9l-.7-2.3L16 6l2.3-.7z" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
    heart: <path d="M20.8 8.8c0 5.4-8.8 11-8.8 11s-8.8-5.6-8.8-11A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 8.8 2.4Z" />,
    arrow: <><path d="M19 12H5M12 19l-7-7 7-7" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    sparkle: <><path d="m12 3 1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8z" /><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    minus: <path d="M5 12h14" />,
    bookmark: <path d="M6 4h12v17l-6-4-6 4z" />,
    check: <path d="m5 12 4 4L19 6" />,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  };
  return <svg {...common}>{shapes[name]}</svg>;
}

function readIds(key: string) {
  const stored = window.localStorage.getItem(key);
  return stored ? stored.split(',').filter(Boolean) : [];
}

function AppContent() {
  const [shelfIds, setShelfIds] = useState<string[]>(() => readIds('readsphere-shelf'));
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => readIds('readsphere-wishlist'));
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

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
          <NavLink end to="/" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}><Icon name="store" />Discover</NavLink>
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
            <button className="avatar top-avatar" aria-label="Account" onClick={() => notify('Account settings will be available when sign-in is connected.')}>R</button>
          </div>
        </header>

        <main className="page-content">
          <Routes>
            <Route path="/" element={<StorePage onOpenSample={openSample} wishlistIds={wishlistIds} onToggleWishlist={toggleWishlist} />} />
            <Route path="/search" element={<SearchPage wishlistIds={wishlistIds} onToggleWishlist={toggleWishlist} />} />
            <Route path="/book/:id" element={<BookDetailPage shelfIds={shelfIds} wishlistIds={wishlistIds} onOpenSample={openSample} onToggleWishlist={toggleWishlist} onAddSample={addSampleToShelf} />} />
            <Route path="/reader/:id" element={<ReaderPage onSave={notify} />} />
            <Route path="/shelf" element={<ShelfPage ids={shelfIds} wishlistIds={wishlistIds} onToggleWishlist={toggleWishlist} onOpenSample={openSample} />} />
            <Route path="/wishlist" element={<WishlistPage ids={wishlistIds} onToggleWishlist={toggleWishlist} onOpenSample={openSample} />} />
            <Route path="/space" element={<SpacePage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <NavLink end to="/"><Icon name="store" size={21} /><span>Discover</span></NavLink>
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

function StorePage({ onOpenSample, wishlistIds, onToggleWishlist }: { onOpenSample: (id: string) => void; wishlistIds: string[]; onToggleWishlist: (id: string) => void }) {
  const featured = books.find((book) => book.featured) ?? books[0];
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
  const [sort, setSort] = useState('recommended');
  const results = useMemo(() => {
    const filtered = books.filter((book) => {
      const matchesQuery = !query || `${book.title} ${book.author} ${book.genre} ${book.description}`.toLowerCase().includes(query.toLowerCase());
      const matchesGenre = !genre || book.genre === genre;
      return matchesQuery && matchesGenre;
    });
    if (sort === 'rating') return filtered.sort((a, b) => b.rating - a.rating);
    if (sort === 'title') return filtered.sort((a, b) => a.title.localeCompare(b.title));
    return filtered;
  }, [query, genre, sort]);
  return (
    <div className="listing-page">
      <div className="page-intro"><span className="eyebrow">THE BOOKSHELF</span><h1>{genre || (query ? 'Search results' : 'Explore the collection')}</h1><p>Good books for wherever your mind wants to wander.</p></div>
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

function BookDetailPage({ shelfIds, wishlistIds, onOpenSample, onToggleWishlist, onAddSample }: {
  shelfIds: string[]; wishlistIds: string[]; onOpenSample: (id: string) => void; onToggleWishlist: (id: string) => void; onAddSample: (id: string) => void;
}) {
  const { id } = useParams();
  const book = getBook(id);
  if (!book) return <NotFoundPage />;
  const isOnShelf = shelfIds.includes(book.id);
  const related = books.filter((item) => item.id !== book.id && item.genre === book.genre).slice(0, 3);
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
          <div className="detail-facts"><span><Icon name="clock" size={16} /> {book.readTime}</span><span><Icon name="book" size={16} /> Sample available</span></div>
          <div className="detail-actions">
            <button className="button button-dark" onClick={() => onOpenSample(book.id)}>{isOnShelf ? 'Continue sample' : 'Read free sample'} <span>↗</span></button>
            <button className={`button button-outline ${wishlistIds.includes(book.id) ? 'wishlisted' : ''}`} onClick={() => onToggleWishlist(book.id)}><Icon name="heart" size={17} /> {wishlistIds.includes(book.id) ? 'Saved' : 'Add to read-list'}</button>
          </div>
          <div className="commerce-note"><span className="commerce-lock">i</span><span>Purchase and rentals are not available in this preview. No payment will be taken.</span></div>
          {!isOnShelf && <button className="quiet-text-button" onClick={() => onAddSample(book.id)}>Add sample to my demo shelf</button>}
        </div>
      </section>
      <section className="detail-extra"><div className="detail-extra-copy"><span className="eyebrow">A NOTE FROM THE EDITORS</span><h2>For the days when<br />you want to get lost.</h2><p>We think the best stories meet you where you are, then leave you somewhere new. This one does both.</p></div><div className="quote-card"><span className="quote-mark">“</span><p>{book.tagline}</p><span>— from the ReadSphere editors</span></div></section>
      {related.length > 0 && <BookRow eyebrow="KEEP EXPLORING" title="More in this corner" items={related} wishlistIds={wishlistIds} onToggleWishlist={onToggleWishlist} />}
    </div>
  );
}

function ShelfPage({ ids, wishlistIds, onToggleWishlist, onOpenSample }: { ids: string[]; wishlistIds: string[]; onToggleWishlist: (id: string) => void; onOpenSample: (id: string) => void }) {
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
      {shown.length ? <div className="book-grid search-grid">{shown.map((book) => <div className="shelf-card" key={book.id}><BookCard book={book} saved={wishlistIds.includes(book.id)} onToggleWishlist={onToggleWishlist} />{activeTab === 'shelf' && <button className="shelf-read-button" onClick={() => onOpenSample(book.id)}>Read sample <span>→</span></button>}</div>)}</div> : <div className="empty-state"><span className="empty-icon"><Icon name={activeTab === 'shelf' ? 'book' : 'heart'} size={24} /></span><h2>{activeTab === 'shelf' ? 'A shelf with room to grow' : 'Your read-list is waiting'}</h2><p>{activeTab === 'shelf' ? 'Open a free sample and it will be waiting here when you return.' : 'Save a book you like and find it here again.'}</p><Link className="button button-dark" to="/">Find a good read <span>↗</span></Link></div>}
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
  useEffect(() => {
    setBookmarked(window.localStorage.getItem(`readsphere-bookmark-${id}`) === 'saved');
  }, [id]);
  if (!book) return <NotFoundPage />;
  return (
    <div className="reader-page">
      <div className="reader-toolbar">
        <Link to={`/book/${book.id}`} className="reader-back"><Icon name="arrow" size={18} /><span>Book details</span></Link>
        <div className="reader-toolbar-actions">
          <span className="reader-sample-label">FREE SAMPLE</span>
          <button className={`reader-icon-button ${bookmarked ? 'active' : ''}`} aria-label={bookmarked ? 'Remove bookmark' : 'Add bookmark'} aria-pressed={bookmarked} onClick={() => { const next = !bookmarked; setBookmarked(next); if (next) window.localStorage.setItem(`readsphere-bookmark-${book.id}`, 'saved'); else window.localStorage.removeItem(`readsphere-bookmark-${book.id}`); onSave(next ? 'Bookmark saved on this device' : 'Bookmark removed'); }}><Icon name="bookmark" size={18} /></button>
          <button className="reader-icon-button" aria-label="Decrease text size" onClick={() => setFontSize((size) => Math.max(16, size - 1))}><Icon name="minus" size={18} /></button>
          <span className="font-size-label">Aa</span>
          <button className="reader-icon-button" aria-label="Increase text size" onClick={() => setFontSize((size) => Math.min(26, size + 1))}><Icon name="plus" size={18} /></button>
        </div>
      </div>
      <article className="reading-content">
        <div className="reading-chapter"><span className="eyebrow">CHAPTER ONE</span><span className="chapter-rule" /></div>
        <h1>{book.title}</h1><p className="reading-byline">by {book.author}</p>
        <div className="reading-divider"><span>✳</span></div>
        <div className="reading-text" style={{ fontSize: `${fontSize}px` }}>
          {(sampleParagraphs[book.id] ?? []).map((paragraph, index) => <p key={index} className={index === 2 && book.id === 'small-hours' ? 'dialogue' : ''}>{paragraph}</p>)}
        </div>
        <div className="sample-end"><span className="sample-end-icon"><Icon name="sparkle" size={18} /></span><span>End of this free sample</span><Link to={`/book/${book.id}`}>Explore the book <span>↗</span></Link></div>
        <div className="reader-progress"><span style={{ width: '18%' }} /></div>
        <div className="reader-page-count"><span>Sample · 18%</span><span>1 / 6</span></div>
      </article>
    </div>
  );
}

function SpacePage() {
  return <div className="space-coming"><span className="space-orbit"><Icon name="space" size={31} /></span><span className="eyebrow">A PLACE TO MAKE THINGS</span><h1>Your ideas will<br />feel at home here.</h1><p>Space is where readers become writers. A quiet place for notes, essays, and stories of your own.</p><span className="coming-label">COMING IN A FUTURE EDITION</span><Link to="/" className="text-link">Back to discovering <span>↗</span></Link></div>;
}

function NotFoundPage() {
  return <div className="empty-state not-found"><span className="empty-icon"><Icon name="book" size={24} /></span><h2>We couldn't find that page</h2><p>It may have moved, or it may just need a fresh start.</p><Link to="/" className="button button-dark">Back to discover <span>↗</span></Link></div>;
}

function App() {
  return <BrowserRouter><AppContent /></BrowserRouter>;
}

export default App;

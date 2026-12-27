import { FormEvent, useCallback, useEffect, useState } from 'react';

type AdminUser = {
  id: string;
  email: string;
  role: string;
  isBlocked: boolean;
  createdAt: string;
};

type AdminBook = {
  id: string;
  title: string;
  author: string;
  genre: string;
  subtitle: string | null;
  priceCents: number;
  priceInrCents: number;
  audiobookPriceCents: number | null;
  audiobookPriceInrCents: number | null;
  currency: string;
  createdAt: string;
  files: { id: string; format: string; sizeBytes: number }[];
};

type AdminPost = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  user: { id: string; email: string };
  _count: { comments: number };
};

type AdminComment = {
  id: string;
  body: string;
  createdAt: string;
  user: { id: string; email: string };
  post: { id: string; title: string };
};

type AdminRequest = {
  id: string;
  title: string;
  author: string;
  createdAt: string;
  user: { id: string; email: string; profile: { name: string | null } | null };
};

type AdminStudioProject = {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  authors: string[];
  genre: string;
  description: string;
  priceCents: number;
  priceInrCents: number;
  audiobookPriceCents: number | null;
  audiobookPriceInrCents: number | null;
  status: 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED';
  bookId: string | null;
  reviewNote: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  updatedAt: string;
  author: { id: string; email: string; name: string };
};

type Stats = { books: number; users: number; posts: number; comments: number };
type View = 'overview' | 'books' | 'studio' | 'users' | 'posts' | 'comments' | 'requests';

const emptyStats: Stats = { books: 0, users: 0, posts: 0, comments: 0 };

let refreshRequest: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  if (!refreshRequest) {
    refreshRequest = (async () => {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) throw new Error('Your session has expired. Sign in again.');
      const response = await fetch(`${import.meta.env.VITE_API_URL || ''}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) throw new Error('Your session has expired. Sign in again.');
      const session = (await response.json()) as { accessToken: string; refreshToken: string };
      localStorage.setItem('accessToken', session.accessToken);
      localStorage.setItem('refreshToken', session.refreshToken);
      return session.accessToken;
    })().finally(() => {
      refreshRequest = null;
    });
  }
  return refreshRequest;
}

async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const send = (accessToken: string) => {
    const headers = new Headers(options.headers);
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    if (options.body && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(`${import.meta.env.VITE_API_URL || ''}${path}`, { ...options, headers });
  };
  const storedToken = localStorage.getItem('accessToken');
  let accessToken = storedToken || token;
  let response = await send(accessToken);
  if (response.status === 401 && accessToken) {
    try {
      const latestToken = localStorage.getItem('accessToken');
      accessToken = latestToken && latestToken !== accessToken
        ? latestToken
        : await refreshAccessToken();
      response = await send(accessToken);
    } catch (cause) {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
      window.dispatchEvent(new Event('admin-session-expired'));
      throw cause;
    }
  }
  const responseText = await response.text();
  const payload = responseText ? JSON.parse(responseText) : null;
  if (!response.ok) {
    throw new Error(payload?.message || payload?.detail || payload?.title || 'Request failed');
  }
  return payload as T;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatPrice(cents: number, currency: string) {
  return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
}

function formatDualPrice(cents: number, inrCents: number | null) {
  return `${formatPrice(cents, 'USD')} · ${formatPrice(inrCents ?? Math.round(cents * 83), 'INR')}`;
}

function ReviewStudioCard({ project, token, onAction }: { project: AdminStudioProject; token: string; onAction: (action: () => Promise<unknown>, message: string) => Promise<void> }) {
  const [price, setPrice] = useState((project.priceCents / 100).toString());
  const [priceInr, setPriceInr] = useState((project.priceInrCents / 100).toString());
  const [audioPrice, setAudioPrice] = useState(project.audiobookPriceCents !== null ? (project.audiobookPriceCents / 100).toString() : '');
  const [audioPriceInr, setAudioPriceInr] = useState(project.audiobookPriceInrCents !== null ? (project.audiobookPriceInrCents / 100).toString() : '');
  const toCents = (value: string) => Math.round(Number(value) * 100);
  const pending = project.status === 'IN_REVIEW';
  const approve = () => {
    const body: Record<string, number> = {};
    if (price.trim() || priceInr.trim()) {
      if (!price.trim() || !priceInr.trim() || toCents(price) < 1 || toCents(priceInr) < 1) {
        window.alert('Set valid ebook prices in both USD and INR.');
        return;
      }
      body.priceCents = toCents(price);
      body.priceInrCents = toCents(priceInr);
    }
    if (audioPrice.trim() || audioPriceInr.trim()) {
      if (!audioPrice.trim() || !audioPriceInr.trim() || toCents(audioPrice) < 1 || toCents(audioPriceInr) < 1) {
        window.alert('Set valid audiobook prices in both USD and INR, or leave both blank.');
        return;
      }
      body.audiobookPriceCents = toCents(audioPrice);
      body.audiobookPriceInrCents = toCents(audioPriceInr);
    }
    void onAction(
      () => request(`/admin/studio/${project.id}/approve`, token, { method: 'POST', body: JSON.stringify(body) }),
      pending ? `“${project.title}” is live in the store.` : `Prices updated for “${project.title}”.`,
    );
  };
  const reject = () => {
    const note = window.prompt(`Tell ${project.author.name} what to change in “${project.title}”.`);
    if (note === null) return;
    void onAction(
      () => request(`/admin/studio/${project.id}/reject`, token, { method: 'POST', body: JSON.stringify({ note }) }),
      'The author will see your changes request.',
    );
  };
  return (
    <article className="moderation-card">
      <div className="moderation-header">
        <span className="recent-avatar">{project.author.name.charAt(0).toUpperCase()}</span>
        <span className="row-main">
          <strong>{project.author.name}</strong>
          <small>{project.author.email} · {project.genre} · {pending && project.submittedAt ? `Submitted ${formatDate(project.submittedAt)}` : `Updated ${formatDate(project.updatedAt)}`}</small>
        </span>
        <span className={`status-pill ${pending ? 'status-pending' : ''}`}><i />{pending ? 'Waiting for review' : 'In store'}</span>
      </div>
      <h3>{project.title}</h3>
      <p className="moderation-body">{project.description || 'No description yet.'}</p>
      <p className="moderation-body">{project.authors.length ? `By ${project.authors.join(', ')}` : 'No author name'}{project.bookId ? ` · Book ID ${project.bookId}` : ''}</p>
      {project.reviewNote && !pending && <p className="review-note">Last note to the author: {project.reviewNote}</p>}
      <div className="review-prices">
        <label>Ebook price (USD)<input type="number" min="0.01" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
        <label>Ebook price (INR)<input type="number" min="0.01" step="0.01" value={priceInr} onChange={(event) => setPriceInr(event.target.value)} /></label>
        <label>Audiobook (USD)<input type="number" min="0.01" step="0.01" value={audioPrice} onChange={(event) => setAudioPrice(event.target.value)} placeholder="None" /></label>
        <label>Audiobook (INR)<input type="number" min="0.01" step="0.01" value={audioPriceInr} onChange={(event) => setAudioPriceInr(event.target.value)} placeholder="None" /></label>
      </div>
      <div className="review-actions">
        <button className="restore-button" onClick={approve}>{pending ? 'Approve and publish' : 'Update prices'}</button>
        {pending && <button className="danger-button" onClick={reject}>Request changes</button>}
      </div>
    </article>
  );
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('accessToken') || '');
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('readsphere-admin-theme') === 'dark');
  const [adminEmail, setAdminEmail] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [view, setView] = useState<View>('overview');
  const [stats, setStats] = useState(emptyStats);
  const [books, setBooks] = useState<AdminBook[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [posts, setPosts] = useState<AdminPost[]>([]);
  const [comments, setComments] = useState<AdminComment[]>([]);
  const [requests, setRequests] = useState<AdminRequest[]>([]);
  const [studioProjects, setStudioProjects] = useState<AdminStudioProject[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    localStorage.setItem('readsphere-admin-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    const endSession = () => setToken('');
    window.addEventListener('admin-session-expired', endSession);
    return () => window.removeEventListener('admin-session-expired', endSession);
  }, []);

  const loadData = useCallback(async (accessToken: string) => {
    const [nextStats, nextBooks, nextStudio, nextUsers, nextPosts, nextComments, nextRequests] = await Promise.all([
      request<Stats>('/admin/stats', accessToken),
      request<AdminBook[]>('/admin/books', accessToken),
      request<AdminStudioProject[]>('/admin/studio', accessToken),
      request<AdminUser[]>('/admin/users', accessToken),
      request<AdminPost[]>('/admin/posts', accessToken),
      request<AdminComment[]>('/admin/comments', accessToken),
      request<AdminRequest[]>('/admin/requests', accessToken),
    ]);
    setStats(nextStats);
    setBooks(nextBooks);
    setStudioProjects(nextStudio);
    setUsers(nextUsers);
    setPosts(nextPosts);
    setComments(nextComments);
    setRequests(nextRequests);
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    Promise.all([
      request<{ id: string; email: string; role: string }>('/me/profile', token),
      loadData(token),
    ])
      .then(([profile]) => {
        if (profile.role !== 'ADMIN' && profile.role !== 'SUPER_ADMIN') {
          throw new Error('This account does not have administrator access');
        }
        if (active) {
          setAdminEmail(profile.email);
          setError('');
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        setToken('');
        setError(cause instanceof Error ? cause.message : 'Could not load the admin workspace');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData, token]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await request<{ accessToken: string; refreshToken: string }>('/auth/login', '', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      localStorage.setItem('accessToken', session.accessToken);
      localStorage.setItem('refreshToken', session.refreshToken);
      setToken(session.accessToken);
      setPassword('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }

  function signOut() {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    setToken('');
    setAdminEmail('');
  }

  async function runAction(action: () => Promise<unknown>, message: string) {
    setError('');
    setNotice('');
    try {
      await action();
      if (token) await loadData(token);
      setNotice(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The action could not be completed');
    }
  }

  if (!token) {
    return (
      <main className={`login-shell ${darkMode ? 'theme-dark' : ''}`}>
        <button className="theme-toggle login-theme-toggle" type="button" aria-pressed={darkMode} onClick={() => setDarkMode((enabled) => !enabled)}>{darkMode ? 'Light mode' : 'Dark mode'}</button>
        <section className="login-card">
          <div className="brand-lockup"><span className="brand-mark">R</span><span>readsphere<span className="brand-dot">.</span></span></div>
          <p className="eyebrow">ADMINISTRATION</p>
          <h1>Welcome back.</h1>
          <p className="login-copy">Sign in with an administrator account to manage your library and community.</p>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <form onSubmit={signIn} className="login-form">
            <label htmlFor="admin-email">Email address</label>
            <input id="admin-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <label htmlFor="admin-password">Password</label>
            <input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            <button className="button button-primary" type="submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in to admin'}</button>
          </form>
          <p className="login-footnote">Administrator access is limited to authorized accounts.</p>
        </section>
      </main>
    );
  }

  const navItems: { id: View; label: string; icon: string }[] = [
    { id: 'overview', label: 'Overview', icon: '⌂' },
    { id: 'books', label: 'Book catalog', icon: '▤' },
    { id: 'studio', label: 'Studio review', icon: '✎' },
    { id: 'users', label: 'Users', icon: '♙' },
    { id: 'posts', label: 'Posts', icon: '▧' },
    { id: 'comments', label: 'Comments', icon: '☷' },
    { id: 'requests', label: 'Requests', icon: '✉' },
  ];
  const filteredUsers = users.filter((user) => `${user.email} ${user.id}`.toLowerCase().includes(search.toLowerCase()));
  const filteredBooks = books.filter((book) => `${book.title} ${book.subtitle || ''}`.toLowerCase().includes(search.toLowerCase()));
  const filteredPosts = posts.filter((post) => `${post.title} ${post.user.email} ${post.body}`.toLowerCase().includes(search.toLowerCase()));
  const filteredComments = comments.filter((comment) => `${comment.body} ${comment.user.email} ${comment.post.title}`.toLowerCase().includes(search.toLowerCase()));
  const filteredRequests = requests.filter((item) => `${item.title} ${item.author} ${item.user.email} ${item.user.profile?.name || ''}`.toLowerCase().includes(search.toLowerCase()));
  const filteredStudio = studioProjects.filter((project) => `${project.title} ${project.author.name} ${project.author.email} ${project.genre}`.toLowerCase().includes(search.toLowerCase()));
  const pendingStudio = studioProjects.filter((project) => project.status === 'IN_REVIEW').length;
  const pageTitle = navItems.find((item) => item.id === view)?.label || 'Overview';

  return (
    <div className={`admin-layout ${darkMode ? 'theme-dark' : ''}`}>
      <aside className="sidebar">
        <a className="brand-lockup" href="/" aria-label="ReadSphere admin home"><span className="brand-mark">R</span><span>readsphere<span className="brand-dot">.</span></span></a>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Admin sections">
          {navItems.map((item) => (
            <button key={item.id} className={`nav-item ${view === item.id ? 'active' : ''}`} onClick={() => { setView(item.id); setSearch(''); }}>
              <span className="nav-icon" aria-hidden="true">{item.icon}</span>{item.label}
              {item.id === 'posts' && posts.length > 0 && <span className="nav-count">{posts.length}</span>}
              {item.id === 'requests' && requests.length > 0 && <span className="nav-count">{requests.length}</span>}
              {item.id === 'studio' && pendingStudio > 0 && <span className="nav-count">{pendingStudio}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="security-note"><span className="security-icon">✳</span><strong>Protected workspace</strong><span>Admin actions are permission-checked by the API.</span></div>
          <div className="profile-row"><span className="profile-avatar">{adminEmail.charAt(0).toUpperCase()}</span><span className="profile-copy"><strong>{adminEmail || 'Administrator'}</strong><small>Administrator</small></span><button className="signout-button" onClick={signOut} aria-label="Sign out">↗</button></div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><b>/</b><strong>{pageTitle}</strong></div>
          <div className="topbar-right"><button className="theme-toggle" type="button" aria-pressed={darkMode} onClick={() => setDarkMode((enabled) => !enabled)}>{darkMode ? 'Light mode' : 'Dark mode'}</button><span className="status-dot" /> Admin session <span className="top-avatar">{adminEmail.charAt(0).toUpperCase()}</span></div>
        </header>
        <div className="page-content">
          <div className="page-heading">
            <div><p className="eyebrow">READSPHERE CONTROL CENTER</p><h1>{view === 'overview' ? 'Good to see you.' : pageTitle}</h1><p className="page-subtitle">{view === 'overview' ? 'A clear view of your catalog and community.' : view === 'books' ? 'Add new titles and manage files in your library.' : view === 'studio' ? 'Review submitted books, set the price, and publish them to the store.' : view === 'users' ? 'Review accounts and manage access to the community.' : view === 'requests' ? 'Reader requests for books to add to the catalog.' : `Review and moderate community ${view}.`}</p></div>
            {view === 'books' && <button className="button button-primary" onClick={() => document.getElementById('book-title')?.focus()}><span>＋</span> Add a book</button>}
          </div>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {notice && <div className="alert alert-success" role="status">{notice}</div>}
          {loading && <div className="loading-bar" aria-label="Loading admin data" />}

          {view === 'overview' && (
            <>
              <section className="stats-grid" aria-label="Workspace statistics">
                {([{ label: 'Books in catalog', value: stats.books, icon: '▤', tone: 'sage' }, { label: 'Reader accounts', value: stats.users, icon: '♙', tone: 'sand' }, { label: 'Community posts', value: stats.posts, icon: '▧', tone: 'blue' }, { label: 'Comments', value: stats.comments, icon: '☷', tone: 'rose' }] as const).map((stat) => <article className="stat-card" key={stat.label}><div className={`stat-icon ${stat.tone}`}>{stat.icon}</div><span className="stat-label">{stat.label}</span><strong>{stat.value.toLocaleString()}</strong><span className="stat-caption">Current total</span></article>)}
              </section>
              <div className="overview-grid">
                <section className="panel-card quick-actions"><div className="section-title"><div><p className="eyebrow">SHORTCUTS</p><h2>Manage your space</h2></div></div><div className="shortcut-list">
                  {[{ view: 'books' as const, title: 'Manage book catalog', detail: 'Upload PDF and EPUB editions', icon: '▤' }, { view: 'users' as const, title: 'Review reader accounts', detail: 'Block or restore account access', icon: '♙' }, { view: 'posts' as const, title: 'Moderate community', detail: 'Remove posts and comments', icon: '▧' }].map((item) => <button key={item.view} className="shortcut-row" onClick={() => setView(item.view)}><span className="shortcut-icon">{item.icon}</span><span><strong>{item.title}</strong><small>{item.detail}</small></span><span className="row-arrow">↗</span></button>)}
                </div></section>
                <section className="panel-card recent-posts"><div className="section-title"><div><p className="eyebrow">COMMUNITY</p><h2>Recent posts</h2></div><button className="text-button" onClick={() => setView('posts')}>View all ↗</button></div>
                  {posts.length ? posts.slice(0, 4).map((post) => <article className="recent-row" key={post.id}><span className="recent-avatar">{post.user.email.charAt(0).toUpperCase()}</span><span className="recent-copy"><strong>{post.title}</strong><small>{post.user.email} · {formatDate(post.createdAt)}</small></span></article>) : <div className="empty-note">No community posts have been added yet.</div>}
                </section>
              </div>
            </>
          )}

          {view === 'books' && (
            <div className="catalog-layout">
              <section className="panel-card book-form-card"><div className="section-title"><div><p className="eyebrow">CATALOG</p><h2>Add a new book</h2></div></div>
                <form className="book-form" onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const data = new FormData(form);
                  ['subtitle', 'description', 'tagline', 'isbn', 'publishedAt', 'audiobookPrice', 'audiobookPriceInr'].forEach((field) => {
                    if (!String(data.get(field) || '').trim()) data.delete(field);
                  });
                  void runAction(async () => { await request('/admin/books', token, { method: 'POST', body: data }); form.reset(); }, 'Book added to the catalog.');
                }}>
                  <label htmlFor="book-title">Title <span>*</span></label><input id="book-title" name="title" placeholder="The book title" required maxLength={200} />
                  <label htmlFor="book-author">Author <span>*</span></label><input id="book-author" name="author" placeholder="Author name" required maxLength={200} />
                  <label htmlFor="book-genre">Genre <span>*</span></label><input id="book-genre" name="genre" placeholder="e.g. Literary fiction" required maxLength={100} />
                  <label htmlFor="book-subtitle">Subtitle</label><input id="book-subtitle" name="subtitle" placeholder="Optional subtitle" maxLength={250} />
                  <label htmlFor="book-tagline">Short tagline</label><input id="book-tagline" name="tagline" placeholder="A short line to feature in the store" maxLength={250} />
                  <label htmlFor="book-description">Description</label><textarea id="book-description" name="description" rows={3} placeholder="A short description for this title" maxLength={5000} />
                  <div className="form-pair"><div><label htmlFor="book-isbn">ISBN</label><input id="book-isbn" name="isbn" placeholder="Optional" /></div><div><label htmlFor="book-published">Publication date</label><input id="book-published" name="publishedAt" type="date" /></div></div>
                  <div className="form-pair"><div><label htmlFor="book-price">Ebook price (USD) <span>*</span></label><input id="book-price" name="price" type="number" min="0.01" max="999999" step="0.01" placeholder="9.99" required /></div><div><label htmlFor="book-price-inr">Ebook price (INR) <span>*</span></label><input id="book-price-inr" name="priceInr" type="number" min="0.01" max="999999" step="0.01" placeholder="829.00" required /></div></div>
                  <div className="form-pair"><div><label htmlFor="book-audiobook-price">Audiobook price (USD)</label><input id="book-audiobook-price" name="audiobookPrice" type="number" min="0.01" max="999999" step="0.01" placeholder="Leave blank if unavailable" /></div><div><label htmlFor="book-audiobook-price-inr">Audiobook price (INR)</label><input id="book-audiobook-price-inr" name="audiobookPriceInr" type="number" min="0.01" max="999999" step="0.01" placeholder="Leave blank if unavailable" /></div></div>
                  <p className="field-hint">Optional audiobook prices. Set both USD and INR, or leave both blank.</p>
                  <label htmlFor="book-file">Book file <span>*</span></label>
                  <input id="book-file" name="file" type="file" accept=".pdf,.epub,application/pdf,application/epub+zip" required />
                  <p className="field-hint">PDF or EPUB · up to 50 MB. Files are stored securely.</p>
                  <button className="button button-primary full-button" type="submit">Upload book <span>↗</span></button>
                </form>
              </section>
              <section className="panel-card table-card"><div className="section-title table-heading"><div><p className="eyebrow">LIBRARY</p><h2>Book catalog <span className="title-count">{books.length}</span></h2></div><input className="table-search" aria-label="Search books" placeholder="Search titles…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
                <div className="data-list">{filteredBooks.length ? filteredBooks.map((book) => <article className="data-row book-row" key={book.id}><span className="book-thumbnail">▤</span><span className="row-main"><strong>{book.title}</strong><small>{book.author} · {book.genre} · Added {formatDate(book.createdAt)}</small><span className="format-list">{book.files.map((file) => <i key={file.id}>{file.format} · {formatSize(file.sizeBytes)}</i>)}<i>Ebook {formatDualPrice(book.priceCents, book.priceInrCents)}</i>{book.audiobookPriceCents !== null && <i>Audio {formatDualPrice(book.audiobookPriceCents, book.audiobookPriceInrCents)}</i>}</span></span><button className="danger-button" onClick={() => { if (window.confirm(`Delete “${book.title}” and its uploaded files?`)) void runAction(() => request(`/admin/books/${book.id}`, token, { method: 'DELETE' }), 'Book deleted.'); }} aria-label={`Delete ${book.title}`}>Delete</button></article>) : <div className="empty-note">No books found. Add your first title using the form.</div>}</div>
              </section>
            </div>
          )}

          {view === 'users' && (
            <section className="panel-card table-card"><div className="section-title table-heading"><div><p className="eyebrow">ACCESS MANAGEMENT</p><h2>Reader accounts <span className="title-count">{users.length}</span></h2></div><input className="table-search" aria-label="Search users" placeholder="Search email or ID…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
              <div className="data-list">{filteredUsers.length ? filteredUsers.map((user) => <article className="data-row user-row" key={user.id}><span className={`user-avatar ${user.isBlocked ? 'blocked' : ''}`}>{user.email.charAt(0).toUpperCase()}</span><span className="row-main"><strong>{user.email}</strong><small className="user-id">{user.id}</small></span><span className="role-pill">{user.role.replace('_', ' ')}</span><span className={`status-pill ${user.isBlocked ? 'status-blocked' : ''}`}><i />{user.isBlocked ? 'Blocked' : 'Active'}</span><button className={user.isBlocked ? 'restore-button' : 'danger-button'} onClick={() => void runAction(() => request(`/admin/users/${user.id}/${user.isBlocked ? 'unblock' : 'block'}`, token, { method: 'PATCH' }), user.isBlocked ? 'Account access restored.' : 'Account blocked.')}>{user.isBlocked ? 'Unblock' : 'Block user'}</button>{user.email !== adminEmail && <button className="danger-button" onClick={() => { if (window.confirm(`Delete ${user.email} and all of their content? This cannot be undone.`)) void runAction(() => request(`/admin/users/${user.id}`, token, { method: 'DELETE' }), 'Profile deleted.'); }}>Delete profile</button>}</article>) : <div className="empty-note">No accounts match your search.</div>}</div>
              <p className="table-footnote">Blocked accounts are denied sign-in and access to protected API endpoints.</p>
            </section>
          )}

          {view === 'posts' && (
            <section className="panel-card table-card"><div className="section-title table-heading"><div><p className="eyebrow">COMMUNITY MODERATION</p><h2>Posts <span className="title-count">{posts.length}</span></h2></div><input className="table-search" aria-label="Search posts" placeholder="Search posts…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
              <div className="moderation-list">{filteredPosts.length ? filteredPosts.map((post) => <article className="moderation-card" key={post.id}><div className="moderation-header"><span className="recent-avatar">{post.user.email.charAt(0).toUpperCase()}</span><span className="row-main"><strong>{post.user.email}</strong><small>{formatDate(post.createdAt)} · {post._count.comments} comments</small></span><button className="danger-button" onClick={() => { if (window.confirm(`Delete “${post.title}” and its comments?`)) void runAction(() => request(`/admin/posts/${post.id}`, token, { method: 'DELETE' }), 'Post and its comments deleted.'); }}>Delete post</button></div><h3>{post.title}</h3><p className="moderation-body">{post.body}</p></article>) : <div className="empty-note">No posts found. Only posts stored in the community API are shown here.</div>}</div>
            </section>
          )}

          {view === 'requests' && (
            <section className="panel-card table-card"><div className="section-title table-heading"><div><p className="eyebrow">CATALOG REQUESTS</p><h2>Requests <span className="title-count">{requests.length}</span></h2></div><input className="table-search" aria-label="Search requests" placeholder="Search title, author or reader…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
              <div className="moderation-list">{filteredRequests.length ? filteredRequests.map((item) => <article className="moderation-card" key={item.id}><div className="moderation-header"><span className="recent-avatar">{item.user.email.charAt(0).toUpperCase()}</span><span className="row-main"><strong>{item.user.profile?.name || item.user.email}</strong><small>{item.user.email} · {formatDate(item.createdAt)}</small></span><button className="danger-button" onClick={() => { if (window.confirm(`Delete the request for “${item.title}”?`)) void runAction(() => request(`/admin/requests/${item.id}`, token, { method: 'DELETE' }), 'Book request deleted.'); }}>Delete request</button></div><h3>{item.title}</h3><p className="moderation-body">Author: {item.author || 'Not specified'}</p></article>) : <div className="empty-note">No book requests yet. Requests sent from the reader app appear here.</div>}</div>
            </section>
          )}

          {view === 'studio' && (
            <section className="panel-card table-card"><div className="section-title table-heading"><div><p className="eyebrow">BOOK STUDIO REVIEW</p><h2>Submitted books <span className="title-count">{pendingStudio}</span></h2></div><input className="table-search" aria-label="Search submissions" placeholder="Search title or author…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
              <p className="table-footnote">Approve a book to build its EPUB and publish it to the store with your prices. Approving a book that is already in the store rebuilds it with your prices.</p>
              <div className="moderation-list">{filteredStudio.length ? filteredStudio.map((project) => <ReviewStudioCard key={`${project.id}-${project.status}-${project.priceCents}-${project.priceInrCents}`} project={project} token={token} onAction={runAction} />) : <div className="empty-note">No books are waiting for review.</div>}</div>
            </section>
          )}

          {view === 'comments' && (
            <section className="panel-card table-card"><div className="section-title table-heading"><div><p className="eyebrow">COMMUNITY MODERATION</p><h2>Comments <span className="title-count">{comments.length}</span></h2></div><input className="table-search" aria-label="Search comments" placeholder="Search comments…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
              <div className="moderation-list">{filteredComments.length ? filteredComments.map((comment) => <article className="moderation-card comment-card" key={comment.id}><div className="moderation-header"><span className="recent-avatar">{comment.user.email.charAt(0).toUpperCase()}</span><span className="row-main"><strong>{comment.user.email}</strong><small>On “{comment.post.title}” · {formatDate(comment.createdAt)}</small></span><button className="danger-button" onClick={() => { if (window.confirm('Delete this comment?')) void runAction(() => request(`/admin/comments/${comment.id}`, token, { method: 'DELETE' }), 'Comment deleted.'); }}>Delete comment</button></div><p className="moderation-body">{comment.body}</p></article>) : <div className="empty-note">No comments found. Only comments stored in the community API are shown here.</div>}</div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

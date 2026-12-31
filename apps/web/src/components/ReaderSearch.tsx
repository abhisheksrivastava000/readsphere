import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJson } from '../utils/apiClient';
import { Icon } from './Icon';
import '../readerSearch.css';

type SearchPassage = {
  id: string;
  kind: 'HIGHLIGHT' | 'QUOTE';
  bookId: string;
  bookTitle: string;
  chapter: string;
  text: string;
};

type SearchNote = {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  bookTitle: string | null;
  bookId: string | null;
};

type AccountSearchResult = {
  query: string;
  passages: SearchPassage[];
  notes: SearchNote[];
};

export function ReaderSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<AccountSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || !trimmed) {
      setResult(null);
      setLoading(false);
      setError('');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      apiJson<AccountSearchResult>(`/me/search?q=${encodeURIComponent(trimmed)}`)
        .then((data) => { if (active) setResult(data); })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : 'Could not search your saved items.');
        })
        .finally(() => { if (active) setLoading(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [open, query]);

  const passages = result?.passages ?? [];
  const notes = result?.notes ?? [];
  const total = passages.length + notes.length;

  return (
    <>
      <button
        type="button"
        className={`reader-icon-button ${open ? 'active' : ''}`}
        aria-label="Search my notes and highlights"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="search" size={18} />
      </button>
      {open && (
        <div className="reader-search-overlay" role="dialog" aria-label="Search my notes and highlights">
          <div className="reader-search-head">
            <strong>Search my notes &amp; highlights</strong>
            <button type="button" aria-label="Close search" onClick={() => setOpen(false)}><Icon name="close" size={16} /></button>
          </div>
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search saved highlights, quotes and notes"
            aria-label="Search saved highlights, quotes and notes"
          />
          <div className="reader-search-results">
            {!query.trim() && <p className="reader-search-hint">Type a word or phrase. Results come from your saved highlights, quotes and notes.</p>}
            {loading && <p className="reader-search-hint">Searching…</p>}
            {error && <p className="reader-search-error" role="alert">{error}</p>}
            {result && !loading && query.trim() && total === 0 && <p className="reader-search-hint">No saved passages or notes match “{query.trim()}”.</p>}
            {passages.length > 0 && (
              <section>
                <h4>Highlights &amp; quotes</h4>
                {passages.map((item) => (
                  <Link key={item.id} to={`/reader/${item.bookId}`} className="reader-search-item" onClick={() => setOpen(false)}>
                    <span className="eyebrow">{item.kind === 'QUOTE' ? 'QUOTE' : 'HIGHLIGHT'} · {item.bookTitle}</span>
                    <blockquote>“{item.text}”</blockquote>
                  </Link>
                ))}
              </section>
            )}
            {notes.length > 0 && (
              <section>
                <h4>Notes</h4>
                {notes.map((note) => (
                  <Link key={note.id} to="/notepad" className="reader-search-item" onClick={() => setOpen(false)}>
                    <span className="eyebrow">{note.bookTitle || 'NOTE'}</span>
                    <strong>{note.title}</strong>
                    {note.subtitle && <small>{note.subtitle}</small>}
                  </Link>
                ))}
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
}

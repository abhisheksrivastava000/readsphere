import { useEffect, useState } from 'react';
import { apiJson } from '../utils/apiClient';
import { PageIntro, errorText } from './PreviewPages';

type StatsDay = { date: string; minutes: number; pages: number; books: number };

export type ReadingStats = {
  totals: { minutes: number; pages: number; books: number };
  daily: StatsDay[];
  activeDays: number;
  streak: number;
  week: { date: string; label: string; read: boolean; today: boolean }[];
  booksStarted: number;
  booksFinished: number;
  libraryCount: number;
  recentSessions: { amount: number; unit: string; createdAt: string }[];
};

export function StatsPage() {
  const [stats, setStats] = useState<ReadingStats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiJson<ReadingStats>('/me/stats')
      .then((result) => { if (active) { setStats(result); setError(''); } })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load your reading stats.')); });
    return () => { active = false; };
  }, []);

  const maxMinutes = Math.max(1, ...(stats?.daily ?? []).map((day) => day.minutes));
  const readDays = (stats?.daily ?? []).filter((day) => day.minutes || day.pages || day.books);

  return (
    <div className="listing-page feature-page">
      <PageIntro label="YOUR READING" title="Reading stats" description="See your reading time, pages, books and streaks from your logged sessions." />
      {error && <p className="login-error" role="alert">{error}</p>}
      {!stats && !error && <p className="pricing-explainer">Loading your reading stats…</p>}
      {stats && (
        <>
          <div className="plans-grid">
            <article className="plan-card"><span className="eyebrow">READING TIME</span><h2>{stats.totals.minutes} minutes</h2><p>Total time logged across all sessions.</p></article>
            <article className="plan-card"><span className="eyebrow">PAGES READ</span><h2>{stats.totals.pages} pages</h2><p>Total pages logged across all sessions.</p></article>
            <article className="plan-card"><span className="eyebrow">BOOKS LOGGED</span><h2>{stats.totals.books} {stats.totals.books === 1 ? 'book' : 'books'}</h2><p>{stats.booksStarted > 0 ? `${stats.booksFinished} of ${stats.booksStarted} started books finished.` : 'No started books tracked yet.'}</p></article>
          </div>
          <div className="plans-grid">
            <article className="plan-card"><span className="eyebrow">CURRENT STREAK</span><h2>{stats.streak} {stats.streak === 1 ? 'day' : 'days'}</h2><p>Read today or yesterday to keep it going.</p></article>
            <article className="plan-card"><span className="eyebrow">ACTIVE DAYS</span><h2>{stats.activeDays} {stats.activeDays === 1 ? 'day' : 'days'}</h2><p>Days with at least one logged session.</p></article>
            <article className="plan-card"><span className="eyebrow">LIBRARY</span><h2>{stats.libraryCount} {stats.libraryCount === 1 ? 'book' : 'books'}</h2><p>Books in your library.</p></article>
          </div>
          <h2 className="list-label">Last 30 days</h2>
          {readDays.length === 0
            ? <p className="pricing-explainer">No reading logged in the last 30 days. Log a session on the Reading goals page.</p>
            : <ol className="stats-list">
              {readDays.map((day) => (
                <li key={day.date}>
                  <span>{new Date(`${day.date}T00:00:00Z`).toLocaleDateString()}</span>
                  <span className="stats-bar" aria-hidden="true"><span style={{ width: `${day.minutes ? Math.max(4, Math.round((day.minutes / maxMinutes) * 100)) : 0}%` }} /></span>
                  <span>{day.minutes} min · {day.pages} pages · {day.books} {day.books === 1 ? 'book' : 'books'}</span>
                </li>
              ))}
            </ol>}
          <h2 className="list-label">Recent sessions</h2>
          {stats.recentSessions.length === 0
            ? <p className="pricing-explainer">No reading sessions logged yet.</p>
            : <ul className="stats-list">
              {stats.recentSessions.map((session, index) => (
                <li key={`${session.createdAt}-${index}`}>
                  <span>{new Date(session.createdAt).toLocaleDateString()}</span>
                  <span>{session.amount} {session.amount === 1 ? session.unit.replace(/s$/, '') : session.unit}</span>
                </li>
              ))}
            </ul>}
        </>
      )}
    </div>
  );
}

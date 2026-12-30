import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import '../admin.css';

export function AdminQueuePage({
  isAdmin,
  title,
  eyebrow,
  description,
  filters,
  filter,
  onFilterChange,
  loading,
  onRefresh,
  info,
  notice,
  error,
  emptyText,
  isEmpty,
  children,
}: {
  isAdmin: boolean;
  title: string;
  eyebrow: string;
  description: string;
  filters: { id: string; label: string }[];
  filter: string;
  onFilterChange: (id: string) => void;
  loading: boolean;
  onRefresh: () => void;
  info?: string;
  notice: string;
  error: string;
  emptyText: string;
  isEmpty: boolean;
  children: ReactNode;
}) {
  if (!isAdmin) {
    return (
      <div className="admin-payouts-page">
        <div className="admin-payouts-access">
          <span className="eyebrow">ADMIN</span>
          <h1>{title}</h1>
          <p>This page is only for administrators.</p>
          <Link className="button button-dark" to="/">Back to Store</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-payouts-page">
      <div className="admin-payouts-head">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <button type="button" className="button button-outline" onClick={onRefresh} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="admin-payouts-filters" role="group" aria-label={`Filter ${title.toLowerCase()}`}>
        {filters.map((item) => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? 'active' : ''}
            aria-pressed={filter === item.id}
            onClick={() => onFilterChange(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {info && <p className="admin-payouts-info">{info}</p>}
      {notice && <p className="admin-payouts-notice" role="status">{notice}</p>}
      {error && <p className="admin-payouts-error" role="alert">{error}</p>}

      {loading ? (
        <p className="admin-payouts-empty">Loading…</p>
      ) : isEmpty ? (
        <p className="admin-payouts-empty">{emptyText}</p>
      ) : (
        <div className="admin-payouts-list">{children}</div>
      )}
    </div>
  );
}

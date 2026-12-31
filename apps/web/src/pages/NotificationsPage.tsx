import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiJson } from '../utils/apiClient';
import '../notifications.css';

type NotificationType = 'COMMENT' | 'FOLLOW' | 'REPORT' | 'REFUND' | 'PAYOUT';

type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  readAt: string | null;
  createdAt: string;
};

const TYPE_LABELS: Record<NotificationType, string> = {
  COMMENT: 'Comment',
  FOLLOW: 'Follow',
  REPORT: 'Report',
  REFUND: 'Refund',
  PAYOUT: 'Payout',
};

function errorText(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export function NotificationsPage({ onUnreadChange }: { onUnreadChange?: (count: number) => void }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const applyUnread = (count: number) => {
    setUnreadCount(count);
    onUnreadChange?.(count);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiJson<{ items: NotificationItem[]; unreadCount: number }>('/me/notifications')
      .then((result) => {
        if (!active) return;
        setItems(result.items);
        applyUnread(result.unreadCount);
      })
      .catch((cause) => { if (active) setError(errorText(cause, 'Could not load notifications.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openItem = async (item: NotificationItem) => {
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
    if (item.link) navigate(item.link);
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
    <section className="notifications-page">
      <header className="notifications-head">
        <div>
          <span className="eyebrow">YOUR ACCOUNT</span>
          <h1>Notifications</h1>
          <p>Comments, new followers, report results, refunds and payouts appear here.</p>
        </div>
        {unreadCount > 0 && (
          <button type="button" className="button button-dark" disabled={busy} onClick={() => void markAllRead()}>
            Mark all as read ({unreadCount})
          </button>
        )}
      </header>
      {error && <p className="notifications-error" role="alert">{error}</p>}
      {loading ? (
        <p className="notifications-empty">Loading notifications…</p>
      ) : items.length === 0 ? (
        <p className="notifications-empty">No notifications yet. Comments, follows and payment updates will show here.</p>
      ) : (
        <div className="notifications-list">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`notification-row ${item.readAt ? '' : 'unread'}`}
              disabled={busy}
              onClick={() => void openItem(item)}
            >
              <span className={`notification-badge ${item.type.toLowerCase()}`}>{TYPE_LABELS[item.type] ?? item.type}</span>
              <span className="notification-main">
                <strong>{item.title}</strong>
                {item.body && <small>{item.body}</small>}
              </span>
              <span className="notification-time">
                {new Date(item.createdAt).toLocaleString()}
                {!item.readAt && <i aria-label="Unread" />}
              </span>
            </button>
          ))}
        </div>
      )}
      <Link to="/settings" className="notifications-settings-link">Notification settings</Link>
    </section>
  );
}

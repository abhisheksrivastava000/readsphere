import { useEffect, useState } from 'react';
import { apiJson } from '../utils/apiClient';
import { formatMoney } from '../utils/pricing';
import { errorText } from './PreviewPages';
import { AdminQueuePage } from './AdminQueuePage';

type AdminPayout = {
  id: string;
  sellerName: string | null;
  sellerEmail: string | null;
  title: string;
  kind: string;
  amountCents: number;
  authorEarningsCents: number;
  currency: string;
  createdAt: string;
  paidAt: string | null;
  payoutStatus: 'PENDING' | 'SENT';
  payoutMarkedAt: string | null;
  payoutMarkedBy: string | null;
  payoutNote: string | null;
};

type Filter = 'pending' | 'sent' | 'all';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'pending', label: 'Pending' },
  { id: 'sent', label: 'Sent' },
  { id: 'all', label: 'All' },
];

const EMPTY_TEXT: Record<Filter, string> = {
  pending: 'No pending payouts. All platform-collected writer sales are marked as sent.',
  sent: 'No sent payouts yet.',
  all: 'No platform-collected writer payouts yet.',
};

export function AdminPayoutsPage({ isAdmin }: { isAdmin: boolean }) {
  const [filter, setFilter] = useState<Filter>('pending');
  const [rows, setRows] = useState<AdminPayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    setLoading(true);
    setError('');
    apiJson<AdminPayout[]>(`/admin/payouts?status=${filter}`)
      .then((result) => { if (active) setRows(result); })
      .catch((cause) => { if (active) setError(errorText(cause, 'Could not load payouts.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isAdmin, filter, tick]);

  const markSent = async (row: AdminPayout) => {
    setMarkingId(row.id);
    setError('');
    setNotice('');
    try {
      const note = notes[row.id]?.trim();
      const updated = await apiJson<Partial<AdminPayout>>(
        `/admin/payouts/${encodeURIComponent(row.id)}/sent`,
        { method: 'POST', body: JSON.stringify(note ? { note } : {}) },
      );
      setRows((current) => filter === 'pending'
        ? current.filter((item) => item.id !== row.id)
        : current.map((item) => (item.id === row.id ? { ...item, ...updated, payoutStatus: 'SENT' } : item)));
      setNotes((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
      setNotice(`Payout for “${row.title}” marked as sent.`);
    } catch (cause) {
      setError(errorText(cause, 'Could not mark this payout as sent.'));
    } finally {
      setMarkingId(null);
    }
  };

  return (
    <AdminQueuePage
      isAdmin={isAdmin}
      eyebrow="ADMIN · PAYOUTS"
      title="Writer payouts"
      description="These are writer sales where ReadSphere collected the payment. Pay the writer, add a payment reference if you have one, then mark the payout as sent. Writers see the status on their Space earnings page."
      filters={FILTERS}
      filter={filter}
      onFilterChange={(id) => { setFilter(id as Filter); setNotice(''); }}
      loading={loading}
      onRefresh={() => setTick((value) => value + 1)}
      info="Direct payouts and seller-key payouts are paid automatically by the payment provider. They do not need a manual payout and do not appear in this list. This list only shows sales where ReadSphere collected the payment."
      notice={notice}
      error={error}
      emptyText={EMPTY_TEXT[filter]}
      isEmpty={rows.length === 0}
    >
      {rows.map((row) => (
        <article className="admin-payout-row" key={row.id}>
          <div className="admin-payout-main">
            <span className="eyebrow">{row.kind.replace(/_/g, ' ')} · {new Date(row.paidAt ?? row.createdAt).toLocaleDateString()}</span>
            <strong>{row.title}</strong>
            <small>
              {row.sellerName || 'Unknown writer'}
              {row.sellerEmail && row.sellerEmail !== row.sellerName ? ` · ${row.sellerEmail}` : ''}
            </small>
          </div>
          <div className="admin-payout-amount">
            <strong>{formatMoney(row.authorEarningsCents, row.currency)}</strong>
            <small>Writer share · sale {formatMoney(row.amountCents, row.currency)}</small>
          </div>
          <div className="admin-payout-state">
            <span className={`admin-payout-badge ${row.payoutStatus === 'SENT' ? 'sent' : 'pending'}`}>
              {row.payoutStatus === 'SENT' ? 'Sent' : 'Pending'}
            </span>
            {row.payoutStatus === 'SENT' && (
              <small>
                {row.payoutMarkedAt ? `Marked ${new Date(row.payoutMarkedAt).toLocaleDateString()}` : 'Marked as sent'}
                {row.payoutMarkedBy ? ` by ${row.payoutMarkedBy}` : ''}
                {row.payoutNote ? ` · ${row.payoutNote}` : ''}
              </small>
            )}
          </div>
          {row.payoutStatus === 'PENDING' && (
            <div className="admin-payout-action">
              <input
                className="admin-payout-note"
                value={notes[row.id] ?? ''}
                onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))}
                placeholder="Payment note or reference (optional)"
                aria-label={`Payment note for ${row.title}`}
                maxLength={500}
              />
              <button
                type="button"
                className="button button-dark"
                disabled={markingId === row.id}
                onClick={() => void markSent(row)}
              >
                {markingId === row.id ? 'Saving…' : 'Mark as sent'}
              </button>
            </div>
          )}
        </article>
      ))}
    </AdminQueuePage>
  );
}

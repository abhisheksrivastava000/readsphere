import { useEffect, useState } from 'react';
import { apiJson } from '../utils/apiClient';
import { formatMoney } from '../utils/pricing';
import { errorText } from './PreviewPages';
import { AdminQueuePage } from './AdminQueuePage';

type AdminOrder = {
  id: string;
  buyerName: string;
  buyerEmail: string;
  title: string;
  kind: string;
  amountCents: number;
  currency: string;
  status: string;
  provider: string;
  providerPaymentId: string | null;
  createdAt: string;
  paidAt: string | null;
  refundStatus: 'NONE' | 'REFUNDED';
  refundedAt: string | null;
  refundedBy: string | null;
  refundNote: string | null;
};

type Filter = 'paid' | 'refunded' | 'all';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'paid', label: 'Paid orders' },
  { id: 'refunded', label: 'Refunded' },
  { id: 'all', label: 'All' },
];

const EMPTY_TEXT: Record<Filter, string> = {
  paid: 'No paid orders waiting for a refund.',
  refunded: 'No refunded orders yet.',
  all: 'No orders yet.',
};

export function AdminRefundsPage({ isAdmin }: { isAdmin: boolean }) {
  const [filter, setFilter] = useState<Filter>('paid');
  const [rows, setRows] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    setLoading(true);
    setError('');
    apiJson<AdminOrder[]>(`/admin/orders?status=${filter}`)
      .then((result) => { if (active) setRows(result); })
      .catch((cause) => { if (active) setError(errorText(cause, 'Could not load orders.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isAdmin, filter, tick]);

  const recordRefund = async (row: AdminOrder) => {
    if (!window.confirm(`Record a refund for “${row.title}”? This removes the reader's related access. Send the refund in ${row.provider} first.`)) return;
    setBusyId(row.id);
    setError('');
    setNotice('');
    try {
      const note = notes[row.id]?.trim();
      const updated = await apiJson<Partial<AdminOrder>>(
        `/admin/orders/${encodeURIComponent(row.id)}/refund`,
        { method: 'POST', body: JSON.stringify(note ? { note } : {}) },
      );
      setRows((current) => filter === 'paid'
        ? current.filter((item) => item.id !== row.id)
        : current.map((item) => (item.id === row.id ? { ...item, ...updated, refundStatus: 'REFUNDED' } : item)));
      setNotes((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
      setNotice(`Refund recorded for “${row.title}”. Related access was removed.`);
    } catch (cause) {
      setError(errorText(cause, 'Could not record this refund.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminQueuePage
      isAdmin={isAdmin}
      eyebrow="ADMIN · REFUNDS"
      title="Refunds and orders"
      description="Send the refund in Razorpay or Stripe first, then record it here. Recording a refund removes the related ebook, audiobook, rental, article or membership access and updates the order."
      filters={FILTERS}
      filter={filter}
      onFilterChange={(id) => { setFilter(id as Filter); setNotice(''); }}
      loading={loading}
      onRefresh={() => setTick((value) => value + 1)}
      info="Refunds are returned through the original payment provider. This page records the refund, removes access and keeps the refund note and admin email with the order."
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
              {row.buyerName}
              {row.buyerEmail && row.buyerEmail !== row.buyerName ? ` · ${row.buyerEmail}` : ''}
            </small>
          </div>
          <div className="admin-payout-amount">
            <strong>{formatMoney(row.amountCents, row.currency)}</strong>
            <small>{row.provider}{row.providerPaymentId ? ` · ${row.providerPaymentId}` : ''}</small>
          </div>
          <div className="admin-payout-state">
            <span className={`admin-payout-badge ${row.refundStatus === 'REFUNDED' ? 'refunded' : 'sent'}`}>
              {row.refundStatus === 'REFUNDED' ? 'Refunded' : row.status === 'PAID' ? 'Paid' : row.status}
            </span>
            {row.refundStatus === 'REFUNDED' && (
              <small>
                {row.refundedAt ? `Recorded ${new Date(row.refundedAt).toLocaleDateString()}` : 'Refund recorded'}
                {row.refundedBy ? ` by ${row.refundedBy}` : ''}
                {row.refundNote ? ` · ${row.refundNote}` : ''}
              </small>
            )}
          </div>
          {row.status === 'PAID' && row.refundStatus !== 'REFUNDED' && (
            <div className="admin-payout-action">
              <input
                className="admin-payout-note"
                value={notes[row.id] ?? ''}
                onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))}
                placeholder="Refund note or provider reference (optional)"
                aria-label={`Refund note for ${row.title}`}
                maxLength={500}
              />
              <button
                type="button"
                className="button button-dark"
                disabled={busyId === row.id}
                onClick={() => void recordRefund(row)}
              >
                {busyId === row.id ? 'Saving…' : 'Record refund'}
              </button>
            </div>
          )}
        </article>
      ))}
    </AdminQueuePage>
  );
}

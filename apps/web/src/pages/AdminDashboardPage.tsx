import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJson } from '../utils/apiClient';
import { errorText } from './PreviewPages';
import '../admin.css';

type Overview = {
  users: number;
  books: number;
  activeMemberships: number;
  activeRentals: number;
  paidOrders: number;
  revenue: { currency: string; orders: number; amountCents: number }[];
  aiTokensUsed: number;
  openReports: number;
  studioPending: number;
  payoutsPending: number;
};

function money(amountCents: number, currency: string) {
  if (currency === 'INR') return `₹${(amountCents / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  return `$${(amountCents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

export function AdminDashboardPage({ isAdmin }: { isAdmin: boolean }) {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    apiJson<Overview>('/admin/overview')
      .then(setData)
      .catch((cause: unknown) => setError(errorText(cause, 'Could not load the admin dashboard.')))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    setLoading(true);
    setError('');
    apiJson<Overview>('/admin/overview')
      .then((result) => { if (active) setData(result); })
      .catch((cause: unknown) => { if (active) setError(errorText(cause, 'Could not load the admin dashboard.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="admin-payouts-page">
        <div className="admin-payouts-access">
          <span className="eyebrow">ADMIN</span>
          <h1>Admin dashboard</h1>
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
          <span className="eyebrow">ADMIN</span>
          <h1>Admin dashboard</h1>
          <p>Sales, memberships, AI token use and open queues at a glance.</p>
        </div>
        <button type="button" className="button button-outline" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
      </div>
      {error && <p className="admin-payouts-error" role="alert">{error}</p>}
      {loading && !data ? <p className="admin-payouts-empty">Loading…</p> : data && (
        <>
          <div className="admin-dashboard-grid">
            <article className="admin-dashboard-card"><span>READERS</span><strong>{data.users}</strong></article>
            <article className="admin-dashboard-card"><span>BOOKS</span><strong>{data.books}</strong></article>
            <article className="admin-dashboard-card"><span>ACTIVE MEMBERSHIPS</span><strong>{data.activeMemberships}</strong></article>
            <article className="admin-dashboard-card"><span>ACTIVE RENTALS</span><strong>{data.activeRentals}</strong></article>
            <article className="admin-dashboard-card"><span>PAID ORDERS</span><strong>{data.paidOrders}</strong></article>
            <article className="admin-dashboard-card"><span>AI TOKENS USED</span><strong>{data.aiTokensUsed}</strong></article>
            <article className="admin-dashboard-card"><span>OPEN REPORTS</span><strong>{data.openReports}</strong></article>
            <article className="admin-dashboard-card"><span>BOOKS IN REVIEW</span><strong>{data.studioPending}</strong></article>
            <article className="admin-dashboard-card"><span>PENDING PAYOUTS</span><strong>{data.payoutsPending}</strong></article>
          </div>
          <div className="admin-payouts-list">
            <div className="admin-payout-row">
              <div className="admin-payout-main">
                <strong>Revenue</strong>
                {data.revenue.length === 0
                  ? <small>No paid orders yet.</small>
                  : data.revenue.map((row) => <small key={row.currency}>{money(row.amountCents, row.currency)} · {row.orders} {row.orders === 1 ? 'order' : 'orders'} ({row.currency})</small>)}
              </div>
              <div className="admin-payout-action">
                <Link className="button button-outline" to="/admin/reports">Open reports</Link>
                <Link className="button button-outline" to="/admin/payouts">Payouts</Link>
                <Link className="button button-outline" to="/admin/refunds">Refunds</Link>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJson } from '../utils/apiClient';
import { reportReasonLabel } from '../utils/reportReasons';
import { errorText } from './PreviewPages';
import { AdminQueuePage } from './AdminQueuePage';

type ReportStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

type AdminReport = {
  id: string;
  targetType: string;
  targetId: string | null;
  targetTitle: string;
  reason: string;
  detail: string;
  status: ReportStatus;
  resolutionNote: string;
  createdAt: string;
  resolvedAt: string | null;
  reporter?: { email: string; profile?: { name?: string | null } | null } | null;
  reportedUser?: { email: string; profile?: { name?: string | null } | null } | null;
  message?: { body: string } | null;
};

type Filter = 'OPEN' | 'RESOLVED' | 'DISMISSED' | 'ALL';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'OPEN', label: 'Open' },
  { id: 'RESOLVED', label: 'Resolved' },
  { id: 'DISMISSED', label: 'Dismissed' },
  { id: 'ALL', label: 'All' },
];

const TARGET_LABELS: Record<string, string> = {
  ARTICLE: 'Post',
  COMMENT: 'Comment',
  BOOK: 'Book',
  WHITEBOARD: 'Whiteboard',
  USER: 'Chat message',
};

function personName(user?: { email: string; profile?: { name?: string | null } | null } | null) {
  if (!user) return 'Unknown user';
  const name = user.profile?.name?.trim();
  return name ? `${name} (${user.email})` : user.email;
}

function targetLink(report: AdminReport) {
  if (!report.targetId) return null;
  if (report.targetType === 'BOOK') return { path: `/book/${encodeURIComponent(report.targetId)}`, label: 'Open book' };
  if (report.targetType === 'WHITEBOARD') return { path: '/whiteboards', label: 'Open whiteboards' };
  if (report.targetType === 'ARTICLE' || report.targetType === 'COMMENT') return { path: '/space', label: 'Open Space' };
  return null;
}

export function AdminReportsPage({ isAdmin }: { isAdmin: boolean }) {
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [rows, setRows] = useState<AdminReport[]>([]);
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
    const query = filter === 'ALL' ? '' : `?status=${filter}`;
    apiJson<AdminReport[]>(`/admin/reports${query}`)
      .then((result) => { if (active) setRows(result); })
      .catch((cause) => { if (active) setError(errorText(cause, 'Could not load reports.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isAdmin, filter, tick]);

  const resolveReport = async (row: AdminReport, status: 'RESOLVED' | 'DISMISSED') => {
    setBusyId(row.id);
    setError('');
    setNotice('');
    try {
      const note = notes[row.id]?.trim();
      const updated = await apiJson<Partial<AdminReport>>(
        `/admin/reports/${encodeURIComponent(row.id)}`,
        { method: 'PATCH', body: JSON.stringify({ status, ...(note ? { note } : {}) }) },
      );
      setRows((current) => filter === 'OPEN'
        ? current.filter((item) => item.id !== row.id)
        : current.map((item) => (item.id === row.id ? { ...item, ...updated, status } : item)));
      setNotes((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
      setNotice(status === 'RESOLVED'
        ? `Report marked as resolved${note ? ' with your note' : ''}.`
        : 'Report dismissed.');
    } catch (cause) {
      setError(errorText(cause, 'Could not update this report.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminQueuePage
      isAdmin={isAdmin}
      eyebrow="ADMIN · MODERATION"
      title="Report queue"
      description="Reports about posts, comments, books, shared whiteboards and chat messages. Read the report, check the content, then mark it resolved or dismissed. Add a note so the moderation record explains what you did."
      filters={FILTERS}
      filter={filter}
      onFilterChange={(id) => { setFilter(id as Filter); setNotice(''); }}
      loading={loading}
      onRefresh={() => setTick((value) => value + 1)}
      notice={notice}
      error={error}
      emptyText={filter === 'OPEN' ? 'No open reports. The queue is clear.' : 'No reports match this filter.'}
      isEmpty={rows.length === 0}
    >
      {rows.map((row) => {
        const label = TARGET_LABELS[row.targetType] ?? row.targetType.toLowerCase();
        const link = targetLink(row);
        const contentText = row.targetTitle || row.message?.body || 'No title saved';
        return (
          <article className="admin-payout-row" key={row.id}>
            <div className="admin-payout-main">
              <span className="eyebrow">{label} · {new Date(row.createdAt).toLocaleDateString()}</span>
              <strong>{contentText}</strong>
              <small>Reason: {reportReasonLabel(row.reason)}</small>
              {link && <Link className="admin-report-open" to={link.path}>{link.label}</Link>}
            </div>
            <div className="admin-payout-amount">
              <small>Reported by: {personName(row.reporter)}</small>
              <small>Content owner: {row.reportedUser ? personName(row.reportedUser) : row.targetType === 'BOOK' ? 'ReadSphere catalog' : 'Unknown'}</small>
            </div>
            <div className="admin-payout-state">
              <span className={`admin-payout-badge ${row.status === 'OPEN' ? 'pending' : row.status === 'RESOLVED' ? 'sent' : 'dismissed'}`}>
                {row.status === 'OPEN' ? 'Open' : row.status === 'RESOLVED' ? 'Resolved' : 'Dismissed'}
              </span>
              {row.resolvedAt && (
                <small>
                  {new Date(row.resolvedAt).toLocaleDateString()}
                  {row.resolutionNote ? ` · ${row.resolutionNote}` : ''}
                </small>
              )}
            </div>
            {row.detail && <p className="admin-report-detail">“{row.detail}”</p>}
            {row.status === 'OPEN' && (
              <div className="admin-payout-action">
                <input
                  className="admin-payout-note"
                  value={notes[row.id] ?? ''}
                  onChange={(event) => setNotes((current) => ({ ...current, [row.id]: event.target.value }))}
                  placeholder="Moderator note (optional)"
                  aria-label={`Moderator note for report ${row.id}`}
                  maxLength={1000}
                />
                <button
                  type="button"
                  className="button button-dark"
                  disabled={busyId === row.id}
                  onClick={() => void resolveReport(row, 'RESOLVED')}
                >
                  {busyId === row.id ? 'Saving…' : 'Resolve'}
                </button>
                <button
                  type="button"
                  className="button button-outline"
                  disabled={busyId === row.id}
                  onClick={() => void resolveReport(row, 'DISMISSED')}
                >
                  Dismiss
                </button>
              </div>
            )}
          </article>
        );
      })}
    </AdminQueuePage>
  );
}

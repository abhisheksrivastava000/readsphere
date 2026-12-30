import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { apiJson } from '../utils/apiClient';
import { REPORT_REASONS, type ReportReason } from '../utils/reportReasons';
import '../report.css';

type ReportTargetType = 'ARTICLE' | 'COMMENT' | 'BOOK' | 'WHITEBOARD';

const NOUNS: Record<ReportTargetType, string> = {
  ARTICLE: 'post',
  COMMENT: 'comment',
  BOOK: 'book',
  WHITEBOARD: 'whiteboard',
};

export function ReportButton({
  targetType,
  targetId,
  label = 'Report',
  className = 'report-link',
}: {
  targetType: ReportTargetType;
  targetId: string;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>('spam');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const openDialog = () => {
    setSent(false);
    setError('');
    setOpen(true);
  };
  const close = () => {
    if (!busy) setOpen(false);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiJson('/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType, targetId, reason, detail: detail.trim() }),
      });
      setSent(true);
      setDetail('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send the report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={className} onClick={openDialog}>{sent ? 'Reported' : label}</button>
      {open && createPortal(
        <div className="report-backdrop" onClick={close}>
          <div className="report-dialog" role="dialog" aria-modal="true" aria-label={`Report this ${NOUNS[targetType]}`} onClick={(event) => event.stopPropagation()}>
            <div className="report-head">
              <strong>Report this {NOUNS[targetType]}</strong>
              <button type="button" className="report-close" onClick={close} aria-label="Close report form" disabled={busy}>×</button>
            </div>
            {sent ? (
              <>
                <p className="report-success" role="status">Report sent to the moderators. Thank you.</p>
                <div className="report-actions">
                  <button type="button" className="button button-dark" onClick={close}>Close</button>
                </div>
              </>
            ) : (
              <form className="report-form" onSubmit={(event) => void submit(event)}>
                <p>Tell the moderators what is wrong. They review every report.</p>
                <label>
                  Reason
                  <select value={reason} onChange={(event) => setReason(event.target.value as typeof reason)}>
                    {REPORT_REASONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <label>
                  Details (optional)
                  <textarea
                    value={detail}
                    onChange={(event) => setDetail(event.target.value)}
                    maxLength={1000}
                    rows={3}
                    placeholder="Add context for the moderators"
                  />
                </label>
                {error && <p className="report-error" role="alert">{error}</p>}
                <div className="report-actions">
                  <button type="button" className="button button-outline" onClick={close} disabled={busy}>Cancel</button>
                  <button type="submit" className="button button-dark" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
                </div>
              </form>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

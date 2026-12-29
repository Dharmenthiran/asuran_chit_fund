import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { apiFetch, formatINR, getApiBase } from '../api';
import { ChitFund } from '../types';

export function ReportsAndSettingsPage({ token }: { token: string }) {
  const [funds, setFunds] = useState<ChitFund[]>([]);
  const [selectedFundId, setSelectedFundId] = useState<number | ''>('');
  const [fundReport, setFundReport] = useState<any>(null);
  const [daily, setDaily] = useState<Array<{ payment_date: string; transaction_count: number; total_amount: string }>>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [backups, setBackups] = useState<Array<{ filename: string; size_bytes: number; created_at: string }>>([]);
  const [storage, setStorage] = useState<{
    used_mb: number;
    limit_mb: number;
    percent_used: number;
    near_limit: boolean;
    table_counts: Record<string, number>;
  } | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Client-side read-only Backup ZIP inspector (never touches live DB)
  const [archivePreview, setArchivePreview] = useState<{
    filename: string;
    payments: any[];
    collection_payments: any[];
    audit_logs: any[];
  } | null>(null);
  const [archiveTab, setArchiveTab] = useState<'payments' | 'collection_payments' | 'audit_logs'>('payments');
  const [archiveSearch, setArchiveSearch] = useState('');

  const loadAll = async () => {
    try {
      const [f, d, a, b, s] = await Promise.all([
        apiFetch<ChitFund[]>('/admin/funds', token),
        apiFetch<any[]>('/admin/reports/daily-collections', token),
        apiFetch<any[]>('/admin/audit-logs?limit=50', token),
        apiFetch<any[]>('/admin/backups', token),
        apiFetch<any>('/admin/backups/storage-usage', token),
      ]);
      setFunds(f);
      setDaily(d);
      setAuditLogs(a);
      setBackups(b);
      setStorage(s);
    } catch (e: any) {
      setError(e.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, [token]);

  const loadFundStatus = async (fid: number) => {
    setError('');
    try {
      const res = await apiFetch(`/admin/reports/fund-status?fund_id=${fid}`, token);
      setFundReport(res);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const downloadCsv = async () => {
    const q = selectedFundId ? `?fund_id=${selectedFundId}` : '';
    const res = await fetch(`${getApiBase()}/admin/reports/export${q}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chitfund_payments.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadHistoryArchive = async () => {
    setError('');
    setMsg('');
    const res = await fetch(`${getApiBase()}/admin/backups/export-history-archive`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setError('Failed to export history archive.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `asuran_history_archive_${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg('Historical archive downloaded. Save it to Google Drive (asuranchitfund@gmail.com) for off-site backup.');
  };

  const handleInspectArchiveZip = async (file: File) => {
    setError('');
    setMsg('');
    try {
      const zip = await JSZip.loadAsync(file);
      const readJson = async (name: string) => {
        const entry = zip.file(name);
        if (!entry) return [];
        const txt = await entry.async('string');
        return JSON.parse(txt);
      };
      const [p, cp, al] = await Promise.all([
        readJson('payments.json'),
        readJson('collection_payments.json'),
        readJson('audit_logs.json'),
      ]);
      setArchivePreview({
        filename: file.name,
        payments: p,
        collection_payments: cp,
        audit_logs: al,
      });
      setArchiveTab('payments');
      setArchiveSearch('');
      setMsg(`Loaded backup archive '${file.name}' in read-only preview. Live database is untouched.`);
    } catch {
      setError('Invalid backup ZIP file. Please select an archive exported from this page.');
    }
  };

  const createBackup = async () => {
    setError('');
    setMsg('');
    try {
      const res = await apiFetch<{ filename: string; message: string }>('/admin/backups/create', token, {
        method: 'POST',
      });
      setMsg(`${res.message} (${res.filename})`);
      loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const verifyBackup = async (filename: string) => {
    setError('');
    setMsg('');
    try {
      const res = await apiFetch<{ message: string; restored_tables_count: number }>(
        `/admin/backups/verify?filename=${encodeURIComponent(filename)}`,
        token,
        { method: 'POST' },
      );
      setMsg(`${res.message} (${res.restored_tables_count} tables checked)`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="card">
        <div className="row-between">
          <h3 style={{ margin: 0 }}>Fund-Wise Member Status & CSV Export</h3>
          <div className="row-gap">
            <select
              value={selectedFundId}
              onChange={(e) => {
                const v = e.target.value ? Number(e.target.value) : '';
                setSelectedFundId(v);
                if (v !== '') loadFundStatus(v);
              }}
              style={{ width: 240 }}
            >
              <option value="">Select Chit Fund...</option>
              {funds.map((f) => (
                <option key={f.id} value={f.id}>{f.fund_code} — {f.name}</option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={downloadCsv}>Export Payments CSV</button>
          </div>
        </div>
        {fundReport && (
          <table style={{ marginTop: 14 }}>
            <thead>
              <tr>
                <th>Member</th>
                <th className="num">Paid Months</th>
                <th className="num">Pending</th>
                <th className="num">Overdue</th>
                <th className="num">Total Paid</th>
                <th className="num">Remaining</th>
              </tr>
            </thead>
            <tbody>
              {fundReport.members.map((m: any) => (
                <tr key={m.member_id}>
                  <td>{m.member_code} — {m.full_name}</td>
                  <td className="num">{m.paid_months}</td>
                  <td className="num">{m.pending_months}</td>
                  <td className="num">{m.overdue_months}</td>
                  <td className="num">{formatINR(m.total_paid)}</td>
                  <td className="num">{formatINR(m.remaining_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h3>Daily Collection Summary</h3>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th className="num">Transactions</th>
              <th className="num">Total Collected</th>
            </tr>
          </thead>
          <tbody>
            {daily.map((d) => (
              <tr key={d.payment_date}>
                <td>{d.payment_date}</td>
                <td className="num">{d.transaction_count}</td>
                <td className="num">{formatINR(d.total_amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0 }}>Database Storage & Off-Site Backup</h3>
            {storage && (
              <div style={{ fontSize: 13, color: storage.near_limit ? 'var(--danger)' : 'var(--muted)', marginTop: 4 }}>
                Used: <strong>{storage.used_mb} MB</strong> / {storage.limit_mb} MB ({storage.percent_used}%)
                {' · '}Members: {storage.table_counts.members} · Funds: {storage.table_counts.chit_funds} · Payments: {storage.table_counts.payments} · Collection Payments: {storage.table_counts.collection_payments} · Audit Logs: {storage.table_counts.audit_logs}
              </div>
            )}
          </div>
          <div className="row-gap">
            <button className="btn" onClick={downloadHistoryArchive}>
              Download History Archive (for Gmail / Drive)
            </button>
            <button className="btn btn-primary" onClick={createBackup}>Create Backup Snapshot</button>
          </div>
        </div>
        <div className="row-between" style={{ marginBottom: 14, padding: '10px 12px', background: '#f8fafc', borderRadius: 8, border: '1px solid var(--border)' }}>
          <div className="row-gap">
            <strong style={{ fontSize: 13 }}>Inspect Old Backup Archive (.zip):</strong>
            <input
              type="file"
              accept=".zip"
              style={{ maxWidth: 260 }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleInspectArchiveZip(f);
                e.target.value = '';
              }}
            />
          </div>
          {archivePreview && (
            <button
              className="btn btn-danger"
              onClick={() => {
                setArchivePreview(null);
                setArchiveSearch('');
                setMsg('Cleared archive preview. Now viewing live database.');
              }}
            >
              Clear Archive View & Return to Live DB
            </button>
          )}
        </div>

        {archivePreview && (
          <div className="card" style={{ borderColor: 'var(--primary)', background: '#f8fafc' }}>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <div>
                <h4 style={{ margin: 0 }}>Archive Preview: {archivePreview.filename} (Read-Only — Live DB Untouched)</h4>
              </div>
              <input
                placeholder="Search archived records..."
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                style={{ width: 230 }}
              />
            </div>
            <div className="row-gap" style={{ marginBottom: 12 }}>
              <button
                className={`btn ${archiveTab === 'payments' ? 'btn-primary' : ''}`}
                onClick={() => setArchiveTab('payments')}
              >
                Chit Payments ({archivePreview.payments.length})
              </button>
              <button
                className={`btn ${archiveTab === 'collection_payments' ? 'btn-primary' : ''}`}
                onClick={() => setArchiveTab('collection_payments')}
              >
                Collection Payments ({archivePreview.collection_payments.length})
              </button>
              <button
                className={`btn ${archiveTab === 'audit_logs' ? 'btn-primary' : ''}`}
                onClick={() => setArchiveTab('audit_logs')}
              >
                Audit Logs ({archivePreview.audit_logs.length})
              </button>
            </div>
            <table>
              <thead>
                <tr>
                  {archiveTab === 'audit_logs' ? (
                    <>
                      <th>Time</th>
                      <th>Action</th>
                      <th>Entity</th>
                    </>
                  ) : (
                    <>
                      <th>Receipt</th>
                      <th>Date</th>
                      <th>Method</th>
                      <th className="num">Amount</th>
                      <th>Status</th>
                      <th>Notes</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {(archivePreview[archiveTab] ?? [])
                  .filter((row: any) =>
                    !archiveSearch.trim()
                      ? true
                      : JSON.stringify(row).toLowerCase().includes(archiveSearch.trim().toLowerCase()),
                  )
                  .slice(0, 100)
                  .map((row: any, idx: number) =>
                    archiveTab === 'audit_logs' ? (
                      <tr key={idx}>
                        <td>{row.created_at}</td>
                        <td><span className="badge badge-blue">{row.action}</span></td>
                        <td>{row.entity_type} #{row.entity_id}</td>
                      </tr>
                    ) : (
                      <tr key={idx}>
                        <td>{row.receipt_number}</td>
                        <td>{row.payment_date}</td>
                        <td>{row.payment_method}</td>
                        <td className="num">{formatINR(row.amount)}</td>
                        <td>{row.status}</td>
                        <td>{row.notes ?? '—'}</td>
                      </tr>
                    ),
                  )}
              </tbody>
            </table>
          </div>
        )}
        <table>
          <thead>
            <tr>
              <th>Archive</th>
              <th className="num">Size (bytes)</th>
              <th>Created</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {backups.map((b) => (
              <tr key={b.filename}>
                <td>{b.filename}</td>
                <td className="num">{b.size_bytes}</td>
                <td>{new Date(b.created_at).toLocaleString()}</td>
                <td>
                  <button className="btn" onClick={() => verifyBackup(b.filename)}>Verify Restore</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Immutable Audit Log (Latest 50)</h3>
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Actor ID</th>
              <th>Action</th>
              <th>Entity</th>
            </tr>
          </thead>
          <tbody>
            {auditLogs.map((log) => (
              <tr key={log.id}>
                <td>{new Date(log.created_at).toLocaleString()}</td>
                <td>{log.actor_user_id ?? 'System'}</td>
                <td><span className="badge badge-blue">{log.action}</span></td>
                <td>{log.entity_type} #{log.entity_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}


import { useEffect, useState } from 'react';
import { apiFetch, formatINR, getApiBase } from '../api';
import { ChitFund } from '../types';

interface BackupSummary {
  id: number;
  backup_name: string;
  snapshot_type: string;
  record_count: number;
  created_at: string;
}

export function ReportsAndSettingsPage({ token }: { token: string }) {
  const [funds, setFunds] = useState<ChitFund[]>([]);
  const [selectedFundId, setSelectedFundId] = useState<number | ''>('');
  const [fundReport, setFundReport] = useState<any>(null);
  const [daily, setDaily] = useState<Array<{ payment_date: string; transaction_count: number; total_amount: string }>>([]);
  const [backups, setBackups] = useState<BackupSummary[]>([]);
  const [storage, setStorage] = useState<{
    used_mb: number;
    limit_mb: number;
    threshold_mb?: number;
    percent_used: number;
    near_limit: boolean;
    auto_cleaned_rows?: number;
    table_counts: Record<string, number>;
  } | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  // Applied Backup (Read-only check; live operations continue writing to Live DB)
  const [appliedBackup, setAppliedBackup] = useState<{
    id: number;
    backup_name: string;
    payments: any[];
    collection_payments: any[];
  } | null>(null);
  const [archiveTab, setArchiveTab] = useState<'payments' | 'collection_payments'>('payments');
  const [archiveSearch, setArchiveSearch] = useState('');

  const loadAll = async () => {
    try {
      const [f, d, b, s] = await Promise.all([
        apiFetch<ChitFund[]>('/admin/funds', token),
        apiFetch<any[]>('/admin/reports/daily-collections', token),
        apiFetch<BackupSummary[]>('/admin/backups', token),
        apiFetch<any>('/admin/backups/storage-usage', token),
      ]);
      setFunds(f);
      setDaily(d);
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

  const handleApplyBackup = async (b: BackupSummary) => {
    setError('');
    setMsg('');
    try {
      const res = await apiFetch<any>(`/admin/backups/${b.id}`, token);
      setAppliedBackup({
        id: res.id,
        backup_name: res.backup_name,
        payments: res.snapshot_data?.payments ?? [],
        collection_payments: res.snapshot_data?.collection_payments ?? [],
      });
      setArchiveTab('payments');
      setArchiveSearch('');
      setMsg(`Applied backup '${b.backup_name}' for checking. Live database remains active for all new entries.`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleDownloadSnapshot = async (b: BackupSummary) => {
    setError('');
    setMsg('');
    try {
      const res = await apiFetch<any>(`/admin/backups/${b.id}`, token);
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${b.backup_name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMsg(`Downloaded '${b.backup_name}' to your device.`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleDownloadFullArchive = async () => {
    setError('');
    setMsg('');
    const res = await fetch(`${getApiBase()}/admin/backups/export-history-archive`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setError('Failed to download backup archive.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `asuran_db_backup_${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg('Downloaded full DB backup (.zip) to your device.');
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
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0 }}>Cloud & Local DB Backups</h3>
            {storage && (
              <div style={{ fontSize: 13, color: storage.near_limit ? 'var(--danger)' : 'var(--muted)', marginTop: 4 }}>
                Cloud DB (Supabase): <strong>{storage.used_mb} MB</strong> / {storage.limit_mb} MB ({storage.percent_used}%)
                {' · '}Members: {storage.table_counts.members} · Funds: {storage.table_counts.chit_funds} · Payments: {storage.table_counts.payments}
              </div>
            )}
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
              Auto-backup & safe cleanup triggers automatically at 450 MB (keeps Members, Chit Funds, and Payments intact).
            </div>
            {storage?.near_limit && (
              <div className="alert alert-warn" style={{ marginTop: 8, marginBottom: 0 }}>
                Cloud DB reached {storage.threshold_mb ?? 450} MB. Auto-backup created and {storage.auto_cleaned_rows ?? 0} non-essential rows cleaned. Download Local DB (.zip) for off-site archival.
              </div>
            )}
          </div>
          <div className="row-gap">
            <button className="btn btn-primary" onClick={handleDownloadFullArchive}>
              Download Local DB (.zip)
            </button>
            {appliedBackup && (
              <button
                className="btn btn-danger"
                onClick={() => {
                  setAppliedBackup(null);
                  setArchiveSearch('');
                  setMsg('Cleared applied backup. Live database is unaffected.');
                }}
              >
                Clear Applied Backup
              </button>
            )}
          </div>
        </div>

        {appliedBackup && (
          <div className="card" style={{ borderColor: 'var(--primary)', background: '#f8fafc', marginBottom: 16 }}>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <div>
                <h4 style={{ margin: 0 }}>Viewing: {appliedBackup.backup_name}</h4>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  Read-only backup check. Any new payments or edits you make still save directly to the live database.
                </div>
              </div>
              <input
                placeholder="Search backup records..."
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                style={{ width: 220 }}
              />
            </div>
            <div className="row-gap" style={{ marginBottom: 12 }}>
              <button
                className={`btn ${archiveTab === 'payments' ? 'btn-primary' : ''}`}
                onClick={() => setArchiveTab('payments')}
              >
                Chit Payments ({appliedBackup.payments.length})
              </button>
              <button
                className={`btn ${archiveTab === 'collection_payments' ? 'btn-primary' : ''}`}
                onClick={() => setArchiveTab('collection_payments')}
              >
                Collection Payments ({appliedBackup.collection_payments.length})
              </button>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date</th>
                  <th>Method</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {(appliedBackup[archiveTab] ?? [])
                  .filter((row: any) =>
                    !archiveSearch.trim()
                      ? true
                      : JSON.stringify(row).toLowerCase().includes(archiveSearch.trim().toLowerCase()),
                  )
                  .slice(0, 100)
                  .map((row: any, idx: number) => (
                    <tr key={idx}>
                      <td>{row.receipt_number}</td>
                      <td>{row.payment_date}</td>
                      <td>{row.payment_method}</td>
                      <td className="num">{formatINR(row.amount)}</td>
                      <td>{row.status}</td>
                      <td>{row.notes ?? '—'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}

        <table>
          <thead>
            <tr>
              <th>Backup Name (Date & Time)</th>
              <th>Type</th>
              <th className="num">Records</th>
              <th>Created</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {backups.map((b) => (
              <tr key={b.id}>
                <td>{b.backup_name}</td>
                <td><span className="badge badge-blue">{b.snapshot_type}</span></td>
                <td className="num">{b.record_count}</td>
                <td>{new Date(b.created_at).toLocaleString()}</td>
                <td className="row-gap">
                  <button
                    className={`btn ${appliedBackup?.id === b.id ? 'btn-primary' : ''}`}
                    onClick={() => handleApplyBackup(b)}
                  >
                    {appliedBackup?.id === b.id ? 'Applied' : 'Apply / View'}
                  </button>
                  <button className="btn" onClick={() => handleDownloadSnapshot(b)}>
                    Download Local DB (.json)
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

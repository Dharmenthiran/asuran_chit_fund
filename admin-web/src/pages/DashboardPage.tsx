import { useEffect, useState } from 'react';
import { apiFetch, formatINR } from '../api';

interface DashboardData {
  total_active_funds: number;
  total_registered_members: number;
  total_payment_entries: number;
  total_amount_collected: string;
  total_pending_amount: string | null;
  recent_funds: Array<{
    id: number;
    fund_code: string;
    name: string;
    total_value: string;
    status: string;
  }>;
  recent_payments: Array<{
    id: number;
    receipt_number: string;
    fund_name: string | null;
    member_name: string | null;
    payment_date: string;
    amount: string;
    status: string;
  }>;
}

interface DueFundItem {
  fund_id: number;
  fund_code: string;
  fund_name: string;
  month_number: number;
  current_month: number;
  scheduled_amount: string;
  paid_amount: string;
  due_amount: string;
  status: 'OVERDUE' | 'DUE_THIS_MONTH';
}

interface MemberDueReminder {
  member_id: number;
  member_code: string;
  member_name: string;
  member_phone: string;
  pending_funds_count: number;
  total_due_amount: string;
  status: 'OVERDUE' | 'DUE_THIS_MONTH';
  funds: DueFundItem[];
}

const SENT_STORAGE_KEY = 'cf_sent_reminders_v1';

function loadSentMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SENT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function DashboardPage({ token }: { token: string }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [reminders, setReminders] = useState<MemberDueReminder[]>([]);
  const [sentMap, setSentMap] = useState<Record<string, string>>(() => loadSentMap());
  const [selectedReminder, setSelectedReminder] = useState<MemberDueReminder | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<DashboardData>('/admin/dashboard', token)
      .then(setData)
      .catch((e) => setError(e.message));
    apiFetch<MemberDueReminder[]>('/admin/reports/due-reminders', token)
      .then(setReminders)
      .catch(() => {});
  }, [token]);

  const getReminderKey = (r: MemberDueReminder) =>
    `${r.member_id}:${r.funds.map((f) => `${f.fund_id}-${f.month_number}-${f.due_amount}`).join('|')}`;

  const markReminderSent = (r: MemberDueReminder) => {
    const key = getReminderKey(r);
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setSentMap((prev) => {
      const next = { ...prev, [key]: stamp };
      try {
        localStorage.setItem(SENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const buildReminderText = (r: MemberDueReminder) => {
    const lines = r.funds.map(
      (f) => `- ${f.fund_name} (${f.fund_code}, Month ${f.month_number}): ${formatINR(f.due_amount)}`,
    );
    return [
      `Hello ${r.member_name}, payment reminder from Asuran Chits Private Limited:`,
      ...lines,
      `Total Due (${r.pending_funds_count} ${r.pending_funds_count === 1 ? 'Chit' : 'Chits'}): ${formatINR(r.total_due_amount)}`,
      'Please pay at your earliest convenience.',
    ].join('\n');
  };

  const getPhone10 = (phone: string) => {
    const digits = (phone || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : '';
  };

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="card">Loading dashboard...</div>;

  return (
    <div>
      <div className="grid-cards">
        <div className="card">
          <div className="stat-label">Active Chit Funds</div>
          <div className="stat-value">{data.total_active_funds}</div>
        </div>
        <div className="card">
          <div className="stat-label">Registered Members</div>
          <div className="stat-value">{data.total_registered_members}</div>
        </div>
        <div className="card">
          <div className="stat-label">Confirmed Payments</div>
          <div className="stat-value">{data.total_payment_entries}</div>
        </div>
        <div className="card">
          <div className="stat-label">Total Collected</div>
          <div className="stat-value">{formatINR(data.total_amount_collected)}</div>
        </div>
        <div className="card">
          <div className="stat-label">Pending (Configured Schedules)</div>
          <div className="stat-value">
            {data.total_pending_amount !== null ? formatINR(data.total_pending_amount) : 'N/A'}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="row-between" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
          <h3 style={{ margin: 0 }}>Due Reminders ({reminders.length} Members)</h3>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
            Auto-calculated · Tap chit count for full breakdown
          </span>
        </div>
        {reminders.length === 0 ? (
          <p style={{ color: 'var(--muted)', marginBottom: 0 }}>
            All active members are paid up to the current month.
          </p>
        ) : (
          <div style={{ maxHeight: 340, overflowY: 'auto', paddingRight: 4 }}>
            <table className="desktop-only-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Pending Chits</th>
                  <th className="num">Total Due</th>
                  <th>Reminder Status</th>
                  <th>Send Reminder</th>
                </tr>
              </thead>
              <tbody>
                {reminders.map((r) => {
                  const p10 = getPhone10(r.member_phone);
                  const text = buildReminderText(r);
                  const sentAt = sentMap[getReminderKey(r)];
                  return (
                    <tr key={r.member_id}>
                      <td>
                        <div>{r.member_code} — {r.member_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.member_phone}</div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => setSelectedReminder(r)}
                        >
                          {r.pending_funds_count} {r.pending_funds_count === 1 ? 'Chit' : 'Chits'} · View
                        </button>
                      </td>
                      <td className="num"><strong>{formatINR(r.total_due_amount)}</strong></td>
                      <td>
                        {sentAt ? (
                          <span className="badge badge-blue" title={`Sent at ${sentAt}; awaiting payment`}>
                            Sent ({sentAt}) · Not Received
                          </span>
                        ) : (
                          <span className={`badge ${r.status === 'OVERDUE' ? 'badge-red' : 'badge-blue'}`}>
                            {r.status === 'OVERDUE' ? 'Overdue · Not Sent' : 'Due · Not Sent'}
                          </span>
                        )}
                      </td>
                      <td className="row-gap">
                        {p10 ? (
                          <>
                            <a
                              className="btn btn-primary"
                              href={`https://wa.me/91${p10}?text=${encodeURIComponent(text)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => markReminderSent(r)}
                            >
                              WhatsApp
                            </a>
                            <a
                              className="btn"
                              href={`sms:+91${p10}?body=${encodeURIComponent(text)}`}
                              onClick={() => markReminderSent(r)}
                            >
                              SMS
                            </a>
                          </>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>No 10-digit phone</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="mobile-only-cards">
              {reminders.map((r) => {
                const p10 = getPhone10(r.member_phone);
                const text = buildReminderText(r);
                const sentAt = sentMap[getReminderKey(r)];
                return (
                  <div key={r.member_id} className="mobile-list-card">
                    <div
                      className="mobile-list-top"
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedReminder(r)}
                    >
                      <span className="mobile-list-title">{r.member_code} — {r.member_name}</span>
                      <span className="mobile-list-amount">{formatINR(r.total_due_amount)}</span>
                    </div>
                    <div className="mobile-list-meta" style={{ marginBottom: 6 }}>
                      <span>{r.member_phone} · {r.pending_funds_count} {r.pending_funds_count === 1 ? 'Chit' : 'Chits'}</span>
                      {sentAt ? (
                        <span className="badge badge-blue">Sent ({sentAt}) · Not Received</span>
                      ) : (
                        <span className={`badge ${r.status === 'OVERDUE' ? 'badge-red' : 'badge-blue'}`}>
                          {r.status === 'OVERDUE' ? 'Overdue · Not Sent' : 'Due · Not Sent'}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text)', marginBottom: 8 }}>
                      {r.funds.map((f) => (
                        <div key={`${f.fund_id}-${f.month_number}`} className="row-between" style={{ padding: '2px 0' }}>
                          <span>{f.fund_code} (M{f.month_number})</span>
                          <strong>{formatINR(f.due_amount)}</strong>
                        </div>
                      ))}
                    </div>
                    <div className="row-gap" style={{ flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setSelectedReminder(r)}
                      >
                        View Popup ({r.pending_funds_count})
                      </button>
                      {p10 && (
                        <>
                          <a
                            className="btn btn-primary"
                            href={`https://wa.me/91${p10}?text=${encodeURIComponent(text)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => markReminderSent(r)}
                          >
                            WhatsApp
                          </a>
                          <a
                            className="btn"
                            href={`sms:+91${p10}?body=${encodeURIComponent(text)}`}
                            onClick={() => markReminderSent(r)}
                          >
                            SMS
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h3>Recently Added Funds</h3>
        {data.recent_funds.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>No chit funds created yet.</p>
        ) : (
          <>
            <table className="desktop-only-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th className="num">Total Value</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_funds.map((f) => (
                  <tr key={f.id}>
                    <td>{f.fund_code}</td>
                    <td>{f.name}</td>
                    <td className="num">{formatINR(f.total_value)}</td>
                    <td><span className="badge badge-blue">{f.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mobile-only-cards">
              {data.recent_funds.map((f) => (
                <div key={f.id} className="mobile-list-card">
                  <div className="mobile-list-top">
                    <span className="mobile-list-title">{f.fund_code}</span>
                    <span className="mobile-list-amount">{formatINR(f.total_value)}</span>
                  </div>
                  <div className="mobile-list-meta">
                    <span>{f.name}</span>
                    <span className="badge badge-blue">{f.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h3>Recent Payment Entries</h3>
        {data.recent_payments.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>No payments recorded yet.</p>
        ) : (
          <>
            <table className="desktop-only-table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Member</th>
                  <th>Fund</th>
                  <th>Date</th>
                  <th className="num">Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.receipt_number}</td>
                    <td>{p.member_name ?? '—'}</td>
                    <td>{p.fund_name ?? '—'}</td>
                    <td>{p.payment_date}</td>
                    <td className="num">{formatINR(p.amount)}</td>
                    <td>
                      <span className={`badge ${p.status === 'CONFIRMED' ? 'badge-green' : 'badge-red'}`}>
                        {p.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mobile-only-cards">
              {data.recent_payments.map((p) => (
                <div key={p.id} className="mobile-list-card">
                  <div className="mobile-list-top">
                    <span className="mobile-list-title">{p.member_name ?? '—'}</span>
                    <span className="mobile-list-amount">{formatINR(p.amount)}</span>
                  </div>
                  <div className="mobile-list-meta">
                    <span>{p.fund_name ?? '—'} · {p.payment_date}</span>
                    <span className={`badge ${p.status === 'CONFIRMED' ? 'badge-green' : 'badge-red'}`}>
                      {p.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {selectedReminder && (
        <div className="modal-backdrop" onClick={() => setSelectedReminder(null)}>
          <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>{selectedReminder.member_code} — {selectedReminder.member_name}</h3>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  Mobile: {selectedReminder.member_phone} · {selectedReminder.pending_funds_count} Pending {selectedReminder.pending_funds_count === 1 ? 'Chit' : 'Chits'}
                </div>
              </div>
              <button type="button" className="btn" onClick={() => setSelectedReminder(null)}>Close</button>
            </div>

            <div style={{ maxHeight: 300, overflowY: 'auto', marginBottom: 12 }}>
              {selectedReminder.funds.map((f) => (
                <div
                  key={`${f.fund_id}-${f.month_number}`}
                  className="row-between"
                  style={{
                    padding: '10px 12px',
                    border: '1px solid var(--border, #e2e8f0)',
                    borderRadius: 8,
                    marginBottom: 8,
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{f.fund_code} — {f.fund_name}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Month {f.month_number} · Scheduled: {formatINR(f.scheduled_amount)} · Paid: {formatINR(f.paid_amount)}
                    </div>
                  </div>
                  <div className="row-gap" style={{ alignItems: 'center' }}>
                    <strong>{formatINR(f.due_amount)}</strong>
                    <span className={`badge ${f.status === 'OVERDUE' ? 'badge-red' : 'badge-blue'}`}>
                      {f.status === 'OVERDUE' ? 'OVERDUE' : 'DUE'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>Total Pending Amount</div>
                <strong style={{ fontSize: 18 }}>{formatINR(selectedReminder.total_due_amount)}</strong>
              </div>
              {getPhone10(selectedReminder.member_phone) && (
                <div className="row-gap">
                  <a
                    className="btn btn-primary"
                    href={`https://wa.me/91${getPhone10(selectedReminder.member_phone)}?text=${encodeURIComponent(buildReminderText(selectedReminder))}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => markReminderSent(selectedReminder)}
                  >
                    Send All on WhatsApp
                  </a>
                  <a
                    className="btn"
                    href={`sms:+91${getPhone10(selectedReminder.member_phone)}?body=${encodeURIComponent(buildReminderText(selectedReminder))}`}
                    onClick={() => markReminderSent(selectedReminder)}
                  >
                    Send SMS
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

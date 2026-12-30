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

interface DueReminder {
  fund_id: number;
  fund_code: string;
  fund_name: string;
  member_id: number;
  member_code: string;
  member_name: string;
  member_phone: string;
  month_number: number;
  current_month: number;
  scheduled_amount: string;
  paid_amount: string;
  due_amount: string;
  status: 'OVERDUE' | 'DUE_THIS_MONTH';
}

export function DashboardPage({ token }: { token: string }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [reminders, setReminders] = useState<DueReminder[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<DashboardData>('/admin/dashboard', token)
      .then(setData)
      .catch((e) => setError(e.message));
    apiFetch<DueReminder[]>('/admin/reports/due-reminders', token)
      .then(setReminders)
      .catch(() => {});
  }, [token]);

  const buildReminderText = (r: DueReminder) =>
    `Hello ${r.member_name}, payment reminder for ${r.fund_name} (${r.fund_code}) - Month ${r.month_number}: Due amount ${formatINR(r.due_amount)}. Please pay at your earliest convenience. - Asuran Chits Private Limited`;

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
        <div className="row-between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Monthly Due Reminders ({reminders.length})</h3>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>Auto-calculated from fund start dates & payments</span>
        </div>
        {reminders.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>All active members are paid up to the current month.</p>
        ) : (
          <>
            <table className="desktop-only-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Fund</th>
                  <th>Due Month</th>
                  <th className="num">Due Amount</th>
                  <th>Status</th>
                  <th>Send Reminder</th>
                </tr>
              </thead>
              <tbody>
                {reminders.map((r) => {
                  const p10 = getPhone10(r.member_phone);
                  const text = buildReminderText(r);
                  return (
                    <tr key={`${r.fund_id}-${r.member_id}-${r.month_number}`}>
                      <td>{r.member_code} — {r.member_name}</td>
                      <td>{r.fund_code}</td>
                      <td>M{r.month_number}</td>
                      <td className="num">{formatINR(r.due_amount)}</td>
                      <td>
                        <span className={`badge ${r.status === 'OVERDUE' ? 'badge-red' : 'badge-blue'}`}>
                          {r.status === 'OVERDUE' ? 'OVERDUE' : 'DUE THIS MONTH'}
                        </span>
                      </td>
                      <td className="row-gap">
                        {p10 ? (
                          <>
                            <a
                              className="btn btn-primary"
                              href={`https://wa.me/91${p10}?text=${encodeURIComponent(text)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              WhatsApp
                            </a>
                            <a
                              className="btn"
                              href={`sms:+91${p10}?body=${encodeURIComponent(text)}`}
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
                return (
                  <div key={`${r.fund_id}-${r.member_id}-${r.month_number}`} className="mobile-list-card">
                    <div className="mobile-list-top">
                      <span className="mobile-list-title">{r.member_name} · {r.fund_code} (M{r.month_number})</span>
                      <span className="mobile-list-amount">{formatINR(r.due_amount)}</span>
                    </div>
                    <div className="mobile-list-meta" style={{ marginBottom: 8 }}>
                      <span>{r.member_phone}</span>
                      <span className={`badge ${r.status === 'OVERDUE' ? 'badge-red' : 'badge-blue'}`}>
                        {r.status === 'OVERDUE' ? 'OVERDUE' : 'DUE THIS MONTH'}
                      </span>
                    </div>
                    {p10 && (
                      <div className="row-gap">
                        <a
                          className="btn btn-primary"
                          href={`https://wa.me/91${p10}?text=${encodeURIComponent(text)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          WhatsApp Reminder
                        </a>
                        <a className="btn" href={`sms:+91${p10}?body=${encodeURIComponent(text)}`}>
                          SMS
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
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
    </div>
  );
}


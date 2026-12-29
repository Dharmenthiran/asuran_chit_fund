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

export function DashboardPage({ token }: { token: string }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<DashboardData>('/admin/dashboard', token)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [token]);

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


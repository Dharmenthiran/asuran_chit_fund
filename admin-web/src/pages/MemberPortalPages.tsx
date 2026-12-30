import { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch, formatINR } from '../api';
import { downloadPaymentReceiptPdf } from '../utils/receiptPdf';

interface MemberPaymentRow {
  id: number;
  receipt_number: string;
  fund_id: number;
  fund_code: string | null;
  fund_name: string | null;
  month_number: number | null;
  payment_date: string;
  amount: string;
  payment_method: string;
  reference_number: string | null;
  notes: string | null;
  received_by?: string | null;
  signature_data?: string | null;
  status: string;
  created_at: string;
}

export function MemberDashboardPage({ token }: { token: string }) {
  const [data, setData] = useState<any>(null);
  const [selectedFund, setSelectedFund] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/member/dashboard', token)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [token]);

  const openFund = async (fundId: number) => {
    setError('');
    try {
      const detail = await apiFetch(`/member/funds/${fundId}`, token);
      setSelectedFund(detail);
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="card">Loading your dashboard...</div>;

  return (
    <div>
      <div className="card">
        <h2 style={{ margin: '0 0 4px' }}>Welcome, {data.member_name}</h2>
        <div style={{ color: 'var(--muted)', fontSize: 13 }}>Member ID: {data.member_code} (Read-Only Portal)</div>
      </div>

      <div className="grid-cards">
        <div className="card">
          <div className="stat-label">Active Chit Funds</div>
          <div className="stat-value">{data.active_funds_count}</div>
        </div>
        <div className="card">
          <div className="stat-label">Total Amount Paid</div>
          <div className="stat-value">{formatINR(data.total_amount_paid)}</div>
        </div>
      </div>

      <div className="card" style={{ borderLeft: '4px solid #2563eb' }}>
        <div className="row-between" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>This Month Payment Due Checklist</h3>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>Auto-calculated</span>
        </div>
        {(data.upcoming_dues ?? []).length === 0 ? (
          <div className="alert alert-info" style={{ marginBottom: 0 }}>
            All installments up to the current month are paid!
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {data.upcoming_dues.map((d: any, idx: number) => (
              <div
                key={`${d.fund_id}-${d.month_number}-${idx}`}
                className="row-between"
                style={{
                  padding: '10px 12px',
                  border: '1px solid var(--border, #e2e8f0)',
                  borderRadius: 8,
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>
                    ☐ {d.fund_code ? `${d.fund_code} — ` : ''}{d.fund_name} · Month {d.month_number}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    Scheduled: {formatINR(d.scheduled_amount ?? d.remaining_amount)} · Paid: {formatINR(d.paid_amount ?? '0')}
                  </div>
                </div>
                <div className="row-gap" style={{ alignItems: 'center' }}>
                  <strong style={{ fontSize: 15 }}>Due: {formatINR(d.remaining_amount)}</strong>
                  <span className={`badge ${d.status === 'OVERDUE' ? 'badge-red' : 'badge-blue'}`}>
                    {d.status === 'OVERDUE' ? 'OVERDUE' : 'DUE NOW'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h3>My Chit Funds</h3>
        {(data.funds ?? []).length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>No chit funds assigned yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Fund Name</th>
                <th className="num">Chit Value</th>
                <th className="num">Paid Months</th>
                <th className="num">Total Paid</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.funds.map((f: any) => (
                <tr key={f.id}>
                  <td>{f.fund_code}</td>
                  <td>{f.name}</td>
                  <td className="num">{formatINR(f.total_value)}</td>
                  <td className="num">{f.paid_installments} / {f.total_installments}</td>
                  <td className="num">{formatINR(f.total_paid)}</td>
                  <td>
                    <button className="btn" onClick={() => openFund(f.id)}>View Schedule</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selectedFund && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div>
              <h3 style={{ margin: 0 }}>{selectedFund.fund.fund_code} — {selectedFund.fund.name}</h3>
              <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                Paid: {formatINR(selectedFund.summary.total_paid)} · Remaining: {formatINR(selectedFund.summary.total_remaining)}
              </div>
            </div>
            <button className="btn" onClick={() => setSelectedFund(null)}>Close</button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>Due Date</th>
                <th className="num">Scheduled</th>
                <th className="num">Paid</th>
                <th className="num">Remaining</th>
                <th>Receipt</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {selectedFund.installments.map((inst: any) => (
                <tr key={inst.installment_id}>
                  <td>M{inst.month_number}</td>
                  <td>{inst.due_date ?? '—'}</td>
                  <td className="num">{formatINR(inst.scheduled_amount)}</td>
                  <td className="num">{formatINR(inst.amount_paid)}</td>
                  <td className="num">{formatINR(inst.remaining_amount)}</td>
                  <td>{inst.receipt_number ?? '—'}</td>
                  <td>
                    <span
                      className={`badge ${
                        inst.status === 'PAID'
                          ? 'badge-green'
                          : inst.status === 'PARTIALLY_PAID'
                            ? 'badge-amber'
                            : inst.status === 'OVERDUE'
                              ? 'badge-red'
                              : 'badge-blue'
                      }`}
                    >
                      {inst.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function MemberPaymentsPage({ token, memberName }: { token: string; memberName: string }) {
  const [payments, setPayments] = useState<MemberPaymentRow[]>([]);
  const [search, setSearch] = useState('');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterFund, setFilterFund] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<MemberPaymentRow[]>('/member/payments', token)
      .then(setPayments)
      .catch((e) => setError(e.message));
  }, [token]);

  const fundOptions = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of payments) {
      if (!map.has(p.fund_id)) {
        map.set(p.fund_id, `${p.fund_code ?? ''} — ${p.fund_name ?? ''}`);
      }
    }
    return Array.from(map.entries());
  }, [payments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const mDigits = filterMonth.trim().replace(/^m/i, '');
    return payments.filter((p) => {
      if (filterFund && String(p.fund_id) !== filterFund) return false;
      if (mDigits && String(p.month_number ?? '') !== mDigits) return false;
      if (q) {
        const hay = `${p.receipt_number} ${p.fund_code ?? ''} ${p.fund_name ?? ''} M${p.month_number ?? ''} ${p.amount} ${p.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payments, search, filterMonth, filterFund]);

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const total = filtered.reduce((acc, p) => acc + Number(p.amount || 0), 0);
    doc.setFontSize(15);
    doc.text(`Asuran Chit Fund - My Payment History (${memberName})`, 40, 40);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(
      `Generated: ${new Date().toLocaleString()}   |   Records: ${filtered.length}   |   Total Paid: Rs. ${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      40,
      58,
    );
    autoTable(doc, {
      startY: 72,
      head: [['Receipt', 'Date & Time', 'Fund', 'Month', 'Method', 'Amount (INR)', 'Notes']],
      body: filtered.map((p) => [
        p.receipt_number,
        `${p.payment_date} ${p.created_at ? new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}`,
        `${p.fund_code ?? ''} - ${p.fund_name ?? ''}`,
        `M${p.month_number ?? ''}`,
        p.payment_method,
        Number(p.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        p.notes ?? '-',
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
    doc.save(`my_payments_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  if (error) return <div className="alert alert-error">{error}</div>;

  return (
    <div>
      <div className="row-between" style={{ marginBottom: 14 }}>
        <h3 style={{ margin: 0 }}>My Payments ({filtered.length})</h3>
        <button className="btn btn-primary" onClick={handleExportPdf}>Export PDF</button>
      </div>

      <div className="card">
        <div className="form-grid" style={{ marginBottom: 14 }}>
          <div>
            <label>Search</label>
            <input placeholder="Receipt, fund, amount, notes..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div>
            <label>Filter by Fund</label>
            <select value={filterFund} onChange={(e) => setFilterFund(e.target.value)}>
              <option value="">All My Funds</option>
              {fundOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </div>
          <div>
            <label>Filter by Month (M1 or 1)</label>
            <input placeholder="M1, 1, 2..." value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} />
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date & Time</th>
              <th>Fund</th>
              <th>Month</th>
              <th>Method</th>
              <th className="num">Amount</th>
              <th>Signature</th>
              <th>Notes</th>
              <th>Receipt PDF</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--muted)' }}>No payments found.</td></tr>
            ) : (
              filtered.map((p) => (
                <tr key={p.id}>
                  <td>{p.receipt_number}</td>
                  <td>
                    <div>{p.payment_date}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {p.created_at ? new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}
                    </div>
                  </td>
                  <td>{p.fund_code} — {p.fund_name}</td>
                  <td>M{p.month_number}</td>
                  <td>{p.payment_method}</td>
                  <td className="num">{formatINR(p.amount)}</td>
                  <td>
                    {p.signature_data ? (
                      <div>
                        <img src={p.signature_data} alt="Signature" style={{ height: 26, maxWidth: 80, objectFit: 'contain', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 4 }} />
                        {p.received_by && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{p.received_by}</div>}
                      </div>
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{p.received_by || '—'}</span>
                    )}
                  </td>
                  <td>{p.notes ?? '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        downloadPaymentReceiptPdf({
                          receipt_number: p.receipt_number,
                          payment_date: p.payment_date,
                          created_at: p.created_at,
                          member_name: 'Member Receipt',
                          category_label: `${p.fund_code ?? ''} ${p.fund_name ?? ''} (Month ${p.month_number ?? ''})`.trim(),
                          amount: p.amount,
                          payment_method: p.payment_method,
                          reference_number: p.reference_number,
                          notes: p.notes,
                          received_by: p.received_by,
                          signature_data: p.signature_data,
                        })
                      }
                    >
                      PDF
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}


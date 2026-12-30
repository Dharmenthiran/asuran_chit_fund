import { FormEvent, useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch, formatINR, suggestNextCode } from '../api';
import { SignaturePad } from '../components/SignaturePad';
import { downloadPaymentReceiptPdf, ReceiptPayload, sendPaymentReceiptWhatsApp } from '../utils/receiptPdf';

interface CollectionMember {
  id: number;
  member_code: string;
  full_name: string;
  phone: string;
  address: string | null;
  collection_plan: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  target_amount: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
}

interface CollectionPayment {
  id: number;
  receipt_number: string;
  collection_member_id: number;
  member_code: string | null;
  member_name: string | null;
  payment_date: string;
  amount: string;
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER';
  reference_number: string | null;
  notes: string | null;
  received_by?: string | null;
  signature_data?: string | null;
  status: 'CONFIRMED' | 'REVERSED';
  created_at: string;
}

export function CollectionDashboardPage({ token }: { token: string }) {
  const [data, setData] = useState<{
    active_collection_members: number;
    total_collection_entries: number;
    total_collected: string;
    today_collected: string;
    recent_payments: CollectionPayment[];
  } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch<any>('/admin/collections/dashboard', token)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [token]);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!data) return <div className="card">Loading collection dashboard...</div>;

  return (
    <div>
      <div className="grid-cards">
        <div className="card">
          <div className="stat-label">Collection Members</div>
          <div className="stat-value">{data.active_collection_members}</div>
        </div>
        <div className="card">
          <div className="stat-label">Collection Entries</div>
          <div className="stat-value">{data.total_collection_entries}</div>
        </div>
        <div className="card">
          <div className="stat-label">Today&apos;s Collection</div>
          <div className="stat-value">{formatINR(data.today_collected)}</div>
        </div>
        <div className="card">
          <div className="stat-label">Total Collected</div>
          <div className="stat-value">{formatINR(data.total_collected)}</div>
        </div>
      </div>

      <div className="card">
        <h3>Recent Collection Payments</h3>
        {data.recent_payments.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>No collection payments recorded yet.</p>
        ) : (
          <>
            <table className="desktop-only-table">
              <thead>
                <tr>
                  <th>Receipt</th>
                  <th>Date & Time</th>
                  <th>Member</th>
                  <th>Method</th>
                  <th className="num">Amount</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.receipt_number}</td>
                    <td>
                      {p.payment_date}{' '}
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </td>
                    <td>{p.member_code} — {p.member_name}</td>
                    <td>{p.payment_method}</td>
                    <td className="num">{formatINR(p.amount)}</td>
                    <td>{p.notes ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mobile-only-cards">
              {data.recent_payments.map((p) => (
                <div key={p.id} className="mobile-list-card">
                  <div className="mobile-list-top">
                    <span className="mobile-list-title">{p.member_code} — {p.member_name}</span>
                    <span className="mobile-list-amount">{formatINR(p.amount)}</span>
                  </div>
                  <div className="mobile-list-meta">
                    <span>
                      {p.payment_date} {new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {p.payment_method}
                    </span>
                    <span>{p.receipt_number}</span>
                  </div>
                  {p.notes && <div style={{ fontSize: 12, marginTop: 4, color: 'var(--text)' }}>{p.notes}</div>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function CollectionMembersPage({ token }: { token: string }) {
  const [members, setMembers] = useState<CollectionMember[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CollectionMember | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [plan, setPlan] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('DAILY');
  const [targetAmount, setTargetAmount] = useState('');

  const load = () => {
    const q = search ? `?search=${encodeURIComponent(search)}` : '';
    apiFetch<CollectionMember[]>(`/admin/collections/members${q}`, token)
      .then(setMembers)
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    load();
  }, [token]);

  const openAdd = () => {
    setError('');
    setEditing(null);
    setCode(suggestNextCode(members.map((m) => m.member_code), 'CM'));
    setName('');
    setPhone('');
    setAddress('');
    setPlan('DAILY');
    setTargetAmount('');
    setModalOpen(true);
  };

  const openEdit = (m: CollectionMember) => {
    setError('');
    setEditing(m);
    setCode(m.member_code);
    setName(m.full_name);
    setPhone(m.phone);
    setAddress(m.address ?? '');
    setPlan(m.collection_plan);
    setTargetAmount(m.target_amount ?? '');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!/^\d{10}$/.test(phone)) {
      setError('Mobile number must be exactly 10 digits.');
      return;
    }
    try {
      if (editing) {
        const updated = await apiFetch<CollectionMember>(`/admin/collections/members/${editing.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: name,
            phone,
            address: address || null,
            collection_plan: plan,
            target_amount: targetAmount || null,
          }),
        });
        setMembers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        setMsg(`Collection member '${name}' updated.`);
      } else {
        const created = await apiFetch<CollectionMember>('/admin/collections/members', token, {
          method: 'POST',
          body: JSON.stringify({
            member_code: code,
            full_name: name,
            phone,
            address: address || null,
            collection_plan: plan,
            target_amount: targetAmount || null,
          }),
        });
        setMembers((prev) => [created, ...prev]);
        setMsg(`Collection member '${name}' added.`);
      }
      setModalOpen(false);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (m: CollectionMember) => {
    if (!window.confirm(`Delete collection member ${m.member_code} — ${m.full_name}?`)) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/admin/collections/members/${m.id}`, token, { method: 'DELETE' });
      setMembers((prev) => prev.filter((x) => x.id !== m.id));
      setMsg(`Collection member '${m.full_name}' deleted.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const toggleStatus = async (m: CollectionMember) => {
    const next = m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (!window.confirm(`Change ${m.full_name} status to ${next}?`)) return;
    const updated = await apiFetch<CollectionMember>(`/admin/collections/members/${m.id}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    setMembers((prev) => prev.map((x) => (x.id === m.id ? updated : x)));
  };

  return (
    <div>
      {!modalOpen && error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div className="row-gap">
            <h3 style={{ margin: 0 }}>Collection Members</h3>
            <button className="btn btn-primary" onClick={openAdd}>+ Add Collection Member</button>
          </div>
          <div className="row-gap">
            <input
              placeholder="Search name, phone, code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 240 }}
            />
            <button className="btn" onClick={load}>Search</button>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Phone</th>
              <th>Plan</th>
              <th className="num">Target Amount</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  No collection members yet. Click "+ Add Collection Member" to add one.
                </td>
              </tr>
            ) : (
              members.map((m) => (
                <tr key={m.id}>
                  <td>{m.member_code}</td>
                  <td>{m.full_name}</td>
                  <td>{m.phone}</td>
                  <td><span className="badge badge-blue">{m.collection_plan}</span></td>
                  <td className="num">{formatINR(m.target_amount)}</td>
                  <td>
                    <span className={`badge ${m.status === 'ACTIVE' ? 'badge-green' : 'badge-red'}`}>
                      {m.status}
                    </span>
                  </td>
                  <td className="row-gap">
                    <button className="btn" onClick={() => openEdit(m)}>Edit</button>
                    <button className="btn btn-danger" onClick={() => handleDelete(m)}>Delete</button>
                    <button className="btn" onClick={() => toggleStatus(m)}>
                      {m.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>
                {editing ? `Edit Collection Member — ${editing.member_code}` : 'Add Collection Member'}
              </h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleSave}>
              <div className="form-grid">
                <div>
                  <label>Member Code *</label>
                  <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="COL001" disabled={Boolean(editing)} required />
                </div>
                <div>
                  <label>Full Name *</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <div>
                  <label>Phone (10 digits) *</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    placeholder="10-digit mobile no"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    required
                  />
                </div>
                <div>
                  <label>Address</label>
                  <input value={address} onChange={(e) => setAddress(e.target.value)} />
                </div>
                <div>
                  <label>Collection Plan</label>
                  <select value={plan} onChange={(e) => setPlan(e.target.value as any)}>
                    <option value="DAILY">DAILY</option>
                    <option value="WEEKLY">WEEKLY</option>
                    <option value="MONTHLY">MONTHLY</option>
                  </select>
                </div>
                <div>
                  <label>Target / Regular Amount (₹)</label>
                  <input type="number" step="0.01" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} />
                </div>
              </div>
              <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" type="button" onClick={() => setModalOpen(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit">{editing ? 'Save Changes' : 'Add Member'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function CollectionPaymentsPage({ token }: { token: string }) {
  const [payments, setPayments] = useState<CollectionPayment[]>([]);
  const [members, setMembers] = useState<CollectionMember[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [lastRecorded, setLastRecorded] = useState<CollectionPayment | null>(null);

  // Filters
  const [filterSearch, setFilterSearch] = useState('');
  const [filterMemberId, setFilterMemberId] = useState('');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterAmount, setFilterAmount] = useState('');

  // Record modal
  const [modalOpen, setModalOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER'>('CASH');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [signatureData, setSignatureData] = useState<string | null>(null);

  const load = () => {
    apiFetch<CollectionPayment[]>('/admin/collections/payments?status=CONFIRMED', token)
      .then(setPayments)
      .catch((e) => setError(e.message));
    apiFetch<CollectionMember[]>('/admin/collections/members?status=ACTIVE', token)
      .then(setMembers)
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [token]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.member_code.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q),
    );
  }, [members, memberSearch]);

  const filteredPayments = useMemo(() => {
    const q = filterSearch.trim().toLowerCase();
    const amt = filterAmount.trim();
    return payments.filter((p) => {
      if (filterMemberId && String(p.collection_member_id) !== filterMemberId) return false;
      if (filterMonth && !p.payment_date.startsWith(filterMonth)) return false;
      if (amt && !String(p.amount).includes(amt)) return false;
      if (q) {
        const hay = `${p.receipt_number} ${p.member_code ?? ''} ${p.member_name ?? ''} ${p.amount} ${p.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payments, filterSearch, filterMemberId, filterMonth, filterAmount]);

  const clearFilters = () => {
    setFilterSearch('');
    setFilterMemberId('');
    setFilterMonth('');
    setFilterAmount('');
  };

  const openModal = () => {
    setError('');
    setMemberSearch('');
    setSelectedMemberId('');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setAmount('');
    setRefNo('');
    setNotes('');
    setReceivedBy('');
    setSignatureData(null);
    setModalOpen(true);
  };

  const onSelectMember = (id: string) => {
    setSelectedMemberId(id);
    const m = members.find((x) => String(x.id) === id);
    if (m?.target_amount) setAmount(m.target_amount);
  };

  const handleRecord = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!window.confirm(`Confirm recording ${formatINR(amount)} (${method}) on ${paymentDate}?`)) return;
    try {
      const created = await apiFetch<CollectionPayment>('/admin/collections/payments', token, {
        method: 'POST',
        body: JSON.stringify({
          collection_member_id: Number(selectedMemberId),
          payment_date: paymentDate,
          amount,
          payment_method: method,
          reference_number: refNo || null,
          notes: notes || null,
          received_by: receivedBy.trim() || null,
          signature_data: signatureData,
        }),
      });
      setPayments((prev) => [created, ...prev]);
      setLastRecorded(created);
      setModalOpen(false);
      const shareMsg = await sendPaymentReceiptWhatsApp(toReceiptPayload(created));
      setMsg(`Collection payment recorded (${created.receipt_number}). ${shareMsg}`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const toReceiptPayload = (p: CollectionPayment): ReceiptPayload => {
    const memberPhone = members.find((m) => m.id === p.collection_member_id)?.phone ?? null;
    return {
      receipt_number: p.receipt_number,
      payment_date: p.payment_date,
      created_at: p.created_at,
      member_name: p.member_name ? `${p.member_code ?? ''} — ${p.member_name}` : `Member #${p.collection_member_id}`,
      member_phone: memberPhone,
      category_label: 'Collection Payment',
      amount: p.amount,
      payment_method: p.payment_method,
      reference_number: p.reference_number,
      notes: p.notes,
      received_by: p.received_by,
      signature_data: p.signature_data,
    };
  };

  const handleSendWhatsApp = async (p: CollectionPayment) => {
    const statusText = await sendPaymentReceiptWhatsApp(toReceiptPayload(p));
    setMsg(statusText);
  };

  const handleEditNotes = async (p: CollectionPayment) => {
    const nextNotes = window.prompt(`Update notes for ${p.receipt_number}:`, p.notes ?? '');
    if (nextNotes === null) return;
    const updated = await apiFetch<CollectionPayment>(`/admin/collections/payments/${p.id}/notes`, token, {
      method: 'PATCH',
      body: JSON.stringify({ notes: nextNotes || null }),
    });
    setPayments((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
    setMsg(`Notes updated for ${p.receipt_number}.`);
  };

  const handleDelete = async (p: CollectionPayment) => {
    if (!window.confirm(`Delete collection payment ${p.receipt_number} (${formatINR(p.amount)})?`)) return;
    const reason = window.prompt(`Reason for deleting ${p.receipt_number}:`, 'Deleted by admin') || 'Deleted by admin';
    await apiFetch(`/admin/collections/payments/${p.id}/reverse`, token, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    setPayments((prev) => prev.filter((x) => x.id !== p.id));
    setMsg(`Collection payment ${p.receipt_number} deleted.`);
  };

  const safeCsv = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    const neutralized = /^[=+\-@]/.test(s) && !/^-\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const handleExportExcel = () => {
    const headers = ['Receipt', 'Payment Date', 'Recorded Time', 'Member Code', 'Member Name', 'Method', 'Amount (INR)', 'Notes'];
    const lines = [
      headers.map(safeCsv).join(','),
      ...filteredPayments.map((p) =>
        [
          p.receipt_number,
          p.payment_date,
          new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          p.member_code ?? '',
          p.member_name ?? '',
          p.payment_method,
          p.amount,
          p.notes ?? '',
        ]
          .map(safeCsv)
          .join(','),
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collection_payments_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const total = filteredPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0);
    doc.setFontSize(15);
    doc.text('Asuran Collection - Payments Report', 40, 40);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(
      `Generated: ${new Date().toLocaleString()}   |   Records: ${filteredPayments.length}   |   Total: Rs. ${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      40,
      58,
    );
    autoTable(doc, {
      startY: 72,
      head: [['Receipt', 'Date & Time', 'Member', 'Method', 'Amount (INR)', 'Notes']],
      body: filteredPayments.map((p) => [
        p.receipt_number,
        `${p.payment_date} ${new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        `${p.member_code ?? ''} - ${p.member_name ?? ''}`,
        p.payment_method,
        Number(p.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        p.notes ?? '-',
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
    doc.save(`collection_payments_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div>
      {!modalOpen && error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="row-between" style={{ marginBottom: 16 }}>
        <div className="row-gap mobile-actions-bar">
          <button className="btn btn-primary" onClick={openModal}>+ Record Collection</button>
          <button className="btn" onClick={handleExportExcel}>Export Excel (CSV)</button>
          <button className="btn" onClick={handleExportPdf}>Export PDF</button>
        </div>
      </div>

      <div className="card">
        {lastRecorded && (
          <div className="alert alert-info row-between" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
            <span>
              Receipt ready for <strong>{lastRecorded.member_name}</strong> ({lastRecorded.receipt_number}) — {formatINR(lastRecorded.amount)}
            </span>
            <div className="row-gap">
              <button type="button" className="btn btn-primary" onClick={() => handleSendWhatsApp(lastRecorded)}>
                Send Receipt (WhatsApp / Share)
              </button>
              <button type="button" className="btn" onClick={() => downloadPaymentReceiptPdf(toReceiptPayload(lastRecorded))}>
                Download Receipt PDF
              </button>
              <button type="button" className="btn" onClick={() => setLastRecorded(null)}>Dismiss</button>
            </div>
          </div>
        )}
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>
            Collection Payments ({filteredPayments.length}{filteredPayments.length !== payments.length ? ` of ${payments.length}` : ''})
          </h3>
          {(filterSearch || filterMemberId || filterMonth || filterAmount) && (
            <button className="btn" onClick={clearFilters}>Clear Filters</button>
          )}
        </div>
        <div className="form-grid filter-grid-mobile" style={{ marginBottom: 14 }}>
          <div>
            <label>Search</label>
            <input placeholder="Receipt, member, notes..." value={filterSearch} onChange={(e) => setFilterSearch(e.target.value)} />
          </div>
          <div>
            <label>Filter by Member</label>
            <select value={filterMemberId} onChange={(e) => setFilterMemberId(e.target.value)}>
              <option value="">All Collection Members</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.member_code} — {m.full_name}</option>)}
            </select>
          </div>
          <div>
            <label>Filter by Month (YYYY-MM)</label>
            <input type="month" value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} />
          </div>
          <div>
            <label>Filter by Amount (₹)</label>
            <input placeholder="e.g. 500" value={filterAmount} onChange={(e) => setFilterAmount(e.target.value)} />
          </div>
        </div>

        <table className="desktop-only-table">
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date & Time</th>
              <th>Member</th>
              <th>Method</th>
              <th className="num">Amount</th>
              <th>Signature</th>
              <th>Notes</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredPayments.length === 0 ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)' }}>No collection payments match.</td></tr>
            ) : (
              filteredPayments.map((p) => (
                <tr key={p.id}>
                  <td>{p.receipt_number}</td>
                  <td>
                    <div>{p.payment_date}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </div>
                  </td>
                  <td>{p.member_code} — {p.member_name}</td>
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
                  <td className="row-gap">
                    <button className="btn" onClick={() => downloadPaymentReceiptPdf(toReceiptPayload(p))}>PDF</button>
                    <button className="btn btn-primary" onClick={() => handleSendWhatsApp(p)}>WhatsApp</button>
                    <button className="btn" onClick={() => handleEditNotes(p)}>Edit Notes</button>
                    <button className="btn btn-danger" onClick={() => handleDelete(p)}>Delete</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <div className="mobile-only-cards">
          {filteredPayments.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--muted)' }}>No collection payments match.</p>
          ) : (
            filteredPayments.map((p) => (
              <div key={p.id} className="mobile-list-card">
                <div className="mobile-list-top">
                  <span className="mobile-list-title">{p.member_code} — {p.member_name}</span>
                  <span className="mobile-list-amount">{formatINR(p.amount)}</span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 6 }}>
                  <span>
                    {p.payment_date} {new Date(p.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {p.payment_method}
                  </span>
                  <span>{p.receipt_number}</span>
                </div>
                {p.notes && <div style={{ fontSize: 12, marginBottom: 8 }}>{p.notes}</div>}
                {(p.signature_data || p.received_by) && (
                  <div className="row-gap" style={{ marginBottom: 8, alignItems: 'center' }}>
                    {p.signature_data && (
                      <img
                        src={p.signature_data}
                        alt="Signature"
                        style={{ height: 32, maxWidth: 110, objectFit: 'contain', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 4, padding: 2 }}
                      />
                    )}
                    {p.received_by && (
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>Received by: {p.received_by}</span>
                    )}
                  </div>
                )}
                <div className="row-gap">
                  <button className="btn" onClick={() => downloadPaymentReceiptPdf(toReceiptPayload(p))}>PDF</button>
                  <button className="btn btn-primary" onClick={() => handleSendWhatsApp(p)}>WhatsApp</button>
                  <button className="btn" onClick={() => handleEditNotes(p)}>Edit Notes</button>
                  <button className="btn btn-danger" onClick={() => handleDelete(p)}>Delete</button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Record Collection Payment</h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleRecord}>
              <div className="form-grid">
                <div>
                  <label>Search Member</label>
                  <input placeholder="Filter name, code, phone..." value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} />
                </div>
                <div>
                  <label>Collection Member *</label>
                  <select value={selectedMemberId} onChange={(e) => onSelectMember(e.target.value)} required>
                    <option value="">Choose Member ({filteredMembers.length})...</option>
                    {filteredMembers.map((m) => (
                      <option key={m.id} value={m.id}>{m.member_code} — {m.full_name} ({m.phone})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label>Amount Received (₹) *</label>
                  <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
                </div>
                <div>
                  <label>Payment Date *</label>
                  <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required />
                </div>
                <div>
                  <label>Method *</label>
                  <select value={method} onChange={(e) => setMethod(e.target.value as any)}>
                    <option value="CASH">CASH</option>
                    <option value="UPI">UPI</option>
                    <option value="BANK_TRANSFER">BANK TRANSFER</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                </div>
                <div>
                  <label>Reference Number</label>
                  <input value={refNo} onChange={(e) => setRefNo(e.target.value)} />
                </div>
                <div>
                  <label>Notes</label>
                  <input value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
                <div>
                  <label>Received By</label>
                  <input placeholder="Receiver name" value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} />
                </div>
              </div>
              <div style={{ marginBottom: 14 }}>
                <label>Receiver Signature</label>
                <SignaturePad value={signatureData} onChange={setSignatureData} />
              </div>
              <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" type="button" onClick={() => setModalOpen(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit">Record Payment</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


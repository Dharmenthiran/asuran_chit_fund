import { FormEvent, useEffect, useMemo, useState } from 'react';
import { MessageCircle, MessageSquare } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch, formatINR, suggestNextCode } from '../api';
import { PhotoCapturePad } from '../components/PhotoCapturePad';
import { SignaturePad } from '../components/SignaturePad';
import { buildSmsHref, buildWhatsAppHref, downloadPaymentReceiptPdf, formatISTDate, formatISTTime, ReceiptPayload, sendPaymentReceiptWhatsApp, to10Digits } from '../utils/receiptPdf';
import { UserSummary } from '../types';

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

interface CollectionPlan {
  id: number;
  collection_member_id: number;
  member_code: string | null;
  member_name: string | null;
  member_phone: string | null;
  total_cash_given: string;
  collection_plan: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  installment_amount: string;
  total_collected: string;
  remaining_amount: string;
  payment_count: number;
  start_date: string;
  notes: string | null;
  status: 'ACTIVE' | 'COMPLETED';
  created_at: string;
}

interface CollectionPayment {
  id: number;
  receipt_number: string;
  collection_member_id: number;
  collection_plan_id?: number | null;
  plan_label?: string | null;
  member_code: string | null;
  member_name: string | null;
  payment_date: string;
  amount: string;
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER';
  reference_number: string | null;
  notes: string | null;
  received_by?: string | null;
  signature_data?: string | null;
  proof_photo_data?: string | null;
  receipt_pdf_url?: string | null;
  status: 'CONFIRMED' | 'REVERSED';
  created_at: string;
}

interface TodayPendingItem {
  plan_id: number;
  collection_member_id: number;
  member_code: string;
  member_name: string;
  member_phone: string;
  collection_plan: string;
  installment_amount: string;
  remaining_amount: string;
}

export function CollectionDashboardPage({ token }: { token: string }) {
  const [data, setData] = useState<{
    active_collection_members: number;
    total_collection_entries: number;
    total_collected: string;
    today_collected: string;
    today_pending?: TodayPendingItem[];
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

  const pendingList = data.today_pending ?? [];
  const buildPendingText = (item: TodayPendingItem) =>
    `Hello ${item.member_name}, gentle reminder from Asuran Chits for your ${item.collection_plan} collection due today: ${formatINR(item.installment_amount)} (Remaining balance: ${formatINR(item.remaining_amount)}). Please pay today. Thank you!`;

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
        <div className="row-between" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Today Pending Collection ({pendingList.length})</h3>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>Auto-clears when paid today</span>
        </div>
        {pendingList.length === 0 ? (
          <p style={{ color: 'var(--muted)', margin: 0 }}>All active collection members have paid today.</p>
        ) : (
          <div style={{ maxHeight: 280, overflowY: 'auto' }}>
            <table className="desktop-only-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Plan</th>
                  <th className="num">Installment</th>
                  <th className="num">Remaining</th>
                  <th>Remind</th>
                </tr>
              </thead>
              <tbody>
                {pendingList.map((item) => {
                  const p10 = to10Digits(item.member_phone);
                  const txt = buildPendingText(item);
                  return (
                    <tr key={item.plan_id}>
                      <td><strong>{item.member_code}</strong> — {item.member_name}</td>
                      <td><span className="badge badge-active">{item.collection_plan}</span></td>
                      <td className="num">{formatINR(item.installment_amount)}</td>
                      <td className="num">{formatINR(item.remaining_amount)}</td>
                      <td className="row-gap">
                        {p10 ? (
                          <>
                            <a
                              className="btn btn-primary"
                              href={`https://wa.me/91${p10}?text=${encodeURIComponent(txt)}`}
                              target="_blank"
                              rel="noreferrer"
                              title="Send WhatsApp Reminder"
                              style={{ padding: '5px 8px', display: 'inline-flex', alignItems: 'center' }}
                            >
                              <MessageCircle size={15} />
                            </a>
                            <a
                              className="btn"
                              href={`sms:+91${p10}?body=${encodeURIComponent(txt)}`}
                              title="Send SMS Reminder"
                              style={{ padding: '5px 8px', display: 'inline-flex', alignItems: 'center' }}
                            >
                              <MessageSquare size={15} />
                            </a>
                          </>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>No phone</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mobile-only-cards">
              {pendingList.map((item) => {
                const p10 = to10Digits(item.member_phone);
                const txt = buildPendingText(item);
                return (
                  <div key={item.plan_id} className="mobile-list-card">
                    <div className="mobile-list-top">
                      <span className="mobile-list-title">{item.member_code} — {item.member_name}</span>
                      <span className="mobile-list-amount">{formatINR(item.installment_amount)}</span>
                    </div>
                    <div className="mobile-list-meta" style={{ marginBottom: 6 }}>
                      <span>{item.collection_plan}</span>
                      <span>Rem: {formatINR(item.remaining_amount)}</span>
                    </div>
                    {p10 && (
                      <div className="row-gap">
                        <a
                          className="btn btn-primary"
                          href={`https://wa.me/91${p10}?text=${encodeURIComponent(txt)}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Send WhatsApp Reminder"
                          style={{ padding: '6px 10px', display: 'inline-flex', alignItems: 'center' }}
                        >
                          <MessageCircle size={16} />
                        </a>
                        <a
                          className="btn"
                          href={`sms:+91${p10}?body=${encodeURIComponent(txt)}`}
                          title="Send SMS Reminder"
                          style={{ padding: '6px 10px', display: 'inline-flex', alignItems: 'center' }}
                        >
                          <MessageSquare size={16} />
                        </a>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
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
  const [pendingSharePayment, setPendingSharePayment] = useState<CollectionPayment | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CollectionMember | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');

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
    setModalOpen(true);
  };

  const openEdit = (m: CollectionMember) => {
    setError('');
    setEditing(m);
    setCode(m.member_code);
    setName(m.full_name);
    setPhone(m.phone);
    setAddress(m.address ?? '');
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
              <th>Address</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  No collection members yet. Click "+ Add Collection Member" to add one.
                </td>
              </tr>
            ) : (
              members.map((m) => (
                <tr key={m.id}>
                  <td>{m.member_code}</td>
                  <td>{m.full_name}</td>
                  <td>{m.phone}</td>
                  <td>{m.address ?? '—'}</td>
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

      {previewPhoto && (
        <div className="modal-backdrop" onClick={() => setPreviewPhoto(null)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Reference Photo — {previewPhoto.title}</h3>
              <button className="btn" type="button" onClick={() => setPreviewPhoto(null)}>Close</button>
            </div>
            <img src={previewPhoto.src} alt="Reference" style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 8, background: '#f8fafc' }} />
          </div>
        </div>
      )}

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
                  <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="CM001" disabled={Boolean(editing)} required />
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

export function CollectionPlansPage({ token }: { token: string }) {
  const [plans, setPlans] = useState<CollectionPlan[]>([]);
  const [members, setMembers] = useState<CollectionMember[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pendingSharePayment, setPendingSharePayment] = useState<CollectionPayment | null>(null);

  // Create plan modal
  const [modalOpen, setModalOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberId, setMemberId] = useState('');
  const [totalCash, setTotalCash] = useState('');
  const [planType, setPlanType] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY'>('MONTHLY');
  const [installmentAmt, setInstallmentAmt] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Detail popup
  const [detail, setDetail] = useState<{ plan: CollectionPlan; payments: CollectionPayment[] } | null>(null);

  const load = () => {
    apiFetch<CollectionPlan[]>('/admin/collections/plans', token)
      .then(setPlans)
      .catch((e) => setError(e.message));
    apiFetch<CollectionMember[]>('/admin/collections/members?status=ACTIVE', token)
      .then(setMembers)
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [token]);

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return plans;
    return plans.filter((p) =>
      `${p.member_code ?? ''} ${p.member_name ?? ''} ${p.member_phone ?? ''} ${p.collection_plan}`.toLowerCase().includes(q),
    );
  }, [plans, search]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      `${m.member_code} ${m.full_name} ${m.phone}`.toLowerCase().includes(q),
    );
  }, [members, memberSearch]);

  const openAdd = () => {
    setError('');
    setMemberSearch('');
    setMemberId('');
    setTotalCash('');
    setPlanType('MONTHLY');
    setInstallmentAmt('');
    setStartDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setModalOpen(true);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    setMsg('');
    setSaving(true);
    try {
      const created = await apiFetch<CollectionPlan>('/admin/collections/plans', token, {
        method: 'POST',
        body: JSON.stringify({
          collection_member_id: Number(memberId),
          total_cash_given: totalCash,
          collection_plan: planType,
          installment_amount: installmentAmt,
          start_date: startDate,
          notes: notes || null,
        }),
      });
      setPlans((prev) => [created, ...prev]);
      setMsg(`Registered ${created.collection_plan} collection plan (${formatINR(created.total_cash_given)}) for ${created.member_name}.`);
      setModalOpen(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (planId: number) => {
    setError('');
    try {
      const res = await apiFetch<{ plan: CollectionPlan; payments: CollectionPayment[] }>(`/admin/collections/plans/${planId}`, token);
      setDetail(res);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (p: CollectionPlan) => {
    if (!window.confirm(`Delete collection plan for ${p.member_name} (${formatINR(p.total_cash_given)})?`)) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/admin/collections/plans/${p.id}`, token, { method: 'DELETE' });
      setPlans((prev) => prev.filter((x) => x.id !== p.id));
      setMsg('Collection plan deleted.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div>
      {!modalOpen && error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <div className="row-gap">
            <h3 style={{ margin: 0 }}>Collection Plans ({filteredPlans.length})</h3>
            <button className="btn btn-primary" onClick={openAdd}>+ Register Collection Plan</button>
          </div>
          <input
            placeholder="Search member, code, plan..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 240 }}
          />
        </div>

        <table className="desktop-only-table">
          <thead>
            <tr>
              <th>Member</th>
              <th>Plan</th>
              <th className="num">Total Cash Given</th>
              <th className="num">Collected</th>
              <th className="num">Remaining</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredPlans.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  No collection plans registered yet. Click "+ Register Collection Plan" to add one.
                </td>
              </tr>
            ) : (
              filteredPlans.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div>{p.member_code} — {p.member_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{p.member_phone}</div>
                  </td>
                  <td>
                    <span className="badge badge-blue">{p.collection_plan}</span>{' '}
                    <span>{formatINR(p.installment_amount)}</span>
                  </td>
                  <td className="num">{formatINR(p.total_cash_given)}</td>
                  <td className="num">{formatINR(p.total_collected)}</td>
                  <td className="num"><strong>{formatINR(p.remaining_amount)}</strong></td>
                  <td>
                    <span className={`badge ${p.status === 'COMPLETED' ? 'badge-green' : 'badge-blue'}`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="row-gap">
                    <button className="btn" onClick={() => openDetail(p.id)}>Details ({p.payment_count})</button>
                    {p.payment_count === 0 && (
                      <button className="btn btn-danger" onClick={() => handleDelete(p)}>Delete</button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <div className="mobile-only-cards">
          {filteredPlans.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--muted)' }}>No collection plans registered yet.</p>
          ) : (
            filteredPlans.map((p) => (
              <div key={p.id} className="mobile-list-card">
                <div className="mobile-list-top" style={{ cursor: 'pointer' }} onClick={() => openDetail(p.id)}>
                  <span className="mobile-list-title">{p.member_code} — {p.member_name}</span>
                  <span className="mobile-list-amount">Rem: {formatINR(p.remaining_amount)}</span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 6 }}>
                  <span>{p.collection_plan} · {formatINR(p.installment_amount)}</span>
                  <span className={`badge ${p.status === 'COMPLETED' ? 'badge-green' : 'badge-blue'}`}>{p.status}</span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 8 }}>
                  <span>Given: {formatINR(p.total_cash_given)}</span>
                  <span>Collected: {formatINR(p.total_collected)}</span>
                </div>
                <div className="row-gap">
                  <button className="btn" onClick={() => openDetail(p.id)}>View Details ({p.payment_count})</button>
                  {p.payment_count === 0 && (
                    <button className="btn btn-danger" onClick={() => handleDelete(p)}>Delete</button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {previewPhoto && (
        <div className="modal-backdrop" onClick={() => setPreviewPhoto(null)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Reference Photo — {previewPhoto.title}</h3>
              <button className="btn" type="button" onClick={() => setPreviewPhoto(null)}>Close</button>
            </div>
            <img src={previewPhoto.src} alt="Reference" style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 8, background: '#f8fafc' }} />
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Register Collection Plan</h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleCreate}>
              <div className="form-grid">
                <div>
                  <label>Search Member</label>
                  <input placeholder="Filter name, code, phone..." value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} />
                </div>
                <div>
                  <label>Collection Member *</label>
                  <select value={memberId} onChange={(e) => setMemberId(e.target.value)} required>
                    <option value="">Choose Member ({filteredMembers.length})...</option>
                    {filteredMembers.map((m) => (
                      <option key={m.id} value={m.id}>{m.member_code} — {m.full_name} ({m.phone})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label>Total Cash Given (₹) *</label>
                  <input type="number" step="0.01" min="1" value={totalCash} onChange={(e) => setTotalCash(e.target.value)} placeholder="e.g. 10000" required />
                </div>
                <div>
                  <label>Collection Plan *</label>
                  <select value={planType} onChange={(e) => setPlanType(e.target.value as any)}>
                    <option value="DAILY">DAILY</option>
                    <option value="WEEKLY">WEEKLY</option>
                    <option value="MONTHLY">MONTHLY</option>
                  </select>
                </div>
                <div>
                  <label>Per-Period Amount (₹) *</label>
                  <input type="number" step="0.01" min="1" value={installmentAmt} onChange={(e) => setInstallmentAmt(e.target.value)} placeholder="e.g. 1000" required />
                </div>
                <div>
                  <label>Start Date *</label>
                  <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label>Notes</label>
                  <input value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>
              <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" type="button" onClick={() => setModalOpen(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Collection Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detail && (
        <div className="modal-backdrop" onClick={() => setDetail(null)}>
          <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>{detail.plan.member_code} — {detail.plan.member_name}</h3>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {detail.plan.member_phone} · {detail.plan.collection_plan} ({formatINR(detail.plan.installment_amount)}) · Start: {detail.plan.start_date}
                </div>
              </div>
              <button className="btn" type="button" onClick={() => setDetail(null)}>Close</button>
            </div>

            <div className="grid-cards" style={{ marginBottom: 14 }}>
              <div className="card" style={{ marginBottom: 0 }}>
                <div className="stat-label">Total Cash Given</div>
                <div className="stat-value" style={{ fontSize: 18 }}>{formatINR(detail.plan.total_cash_given)}</div>
              </div>
              <div className="card" style={{ marginBottom: 0 }}>
                <div className="stat-label">Total Collected</div>
                <div className="stat-value" style={{ fontSize: 18 }}>{formatINR(detail.plan.total_collected)}</div>
              </div>
              <div className="card" style={{ marginBottom: 0 }}>
                <div className="stat-label">Remaining to Pay</div>
                <div className="stat-value" style={{ fontSize: 18 }}>{formatINR(detail.plan.remaining_amount)}</div>
              </div>
            </div>

            <h4 style={{ margin: '0 0 8px' }}>Payments History ({detail.payments.length})</h4>
            {detail.payments.length === 0 ? (
              <p style={{ color: 'var(--muted)', marginBottom: 0 }}>No payments recorded for this plan yet.</p>
            ) : (
              <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                {detail.payments.map((pay) => (
                  <div key={pay.id} className="mobile-list-card">
                    <div className="mobile-list-top">
                      <span className="mobile-list-title">{pay.receipt_number}</span>
                      <span className="mobile-list-amount">{formatINR(pay.amount)}</span>
                    </div>
                    <div className="mobile-list-meta">
                      <span>{pay.payment_date} · {pay.payment_method}</span>
                      <span>{pay.received_by ? `By: ${pay.received_by}` : ''}</span>
                    </div>
                    {pay.signature_data && (
                      <img
                        src={pay.signature_data}
                        alt="Signature"
                        style={{ marginTop: 6, height: 28, maxWidth: 100, objectFit: 'contain', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 4 }}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function CollectionPaymentsPage({ token, currentUser }: { token: string; currentUser?: UserSummary }) {
  const isStaffUser = Boolean(currentUser?.allowed_pages && currentUser.allowed_pages.length > 0);
  const [staffUsers, setStaffUsers] = useState<UserSummary[]>([]);
  const [payments, setPayments] = useState<CollectionPayment[]>([]);
  const [members, setMembers] = useState<CollectionMember[]>([]);
  const [plans, setPlans] = useState<CollectionPlan[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pendingSharePayment, setPendingSharePayment] = useState<CollectionPayment | null>(null);

  // Filters
  const [filterSearch, setFilterSearch] = useState('');
  const [filterMemberId, setFilterMemberId] = useState('');
  const [filterMonth, setFilterMonth] = useState('');
  const [filterAmount, setFilterAmount] = useState('');

  // Record modal
  const [modalOpen, setModalOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER'>('CASH');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [proofPhotoData, setProofPhotoData] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; title: string } | null>(null);

  const load = () => {
    apiFetch<CollectionPayment[]>('/admin/collections/payments?status=CONFIRMED', token)
      .then(setPayments)
      .catch((e) => setError(e.message));
    apiFetch<CollectionMember[]>('/admin/collections/members?status=ACTIVE', token)
      .then(setMembers)
      .catch(() => {});
    apiFetch<CollectionPlan[]>('/admin/collections/plans', token)
      .then(setPlans)
      .catch(() => {});
    apiFetch<UserSummary[]>('/admin/users?role=ADMIN', token).then(setStaffUsers).catch(() => {});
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

  const memberPlans = useMemo(
    () => plans.filter((pl) => String(pl.collection_member_id) === selectedMemberId && pl.status === 'ACTIVE'),
    [plans, selectedMemberId],
  );

  const selectedPlanObj = useMemo(
    () => memberPlans.find((pl) => String(pl.id) === selectedPlanId) ?? null,
    [memberPlans, selectedPlanId],
  );

  const openModal = () => {
    setError('');
    setMemberSearch('');
    setSelectedMemberId('');
    setSelectedPlanId('');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setAmount('');
    setRefNo('');
    setNotes('');
    setReceivedBy(isStaffUser ? (currentUser?.full_name || currentUser?.username || '') : '');
    setSignatureData(null);
    setProofPhotoData(null);
    setModalOpen(true);
  };

  const onSelectMember = (id: string) => {
    setSelectedMemberId(id);
    const activeForMember = plans.filter((pl) => String(pl.collection_member_id) === id && pl.status === 'ACTIVE');
    if (activeForMember.length > 0) {
      const first = activeForMember[0];
      setSelectedPlanId(String(first.id));
      const suggested = Math.min(Number(first.installment_amount), Number(first.remaining_amount));
      setAmount(String(suggested > 0 ? suggested : first.installment_amount));
    } else {
      setSelectedPlanId('');
      setAmount('');
    }
  };

  const onSelectPlan = (planId: string) => {
    setSelectedPlanId(planId);
    const pl = memberPlans.find((x) => String(x.id) === planId);
    if (pl) {
      const suggested = Math.min(Number(pl.installment_amount), Number(pl.remaining_amount));
      setAmount(String(suggested > 0 ? suggested : pl.installment_amount));
    }
  };

  const handleRecord = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    const cleanReceiver = receivedBy.trim();
    if (!cleanReceiver) {
      setError('Receiver Name is mandatory.');
      return;
    }
    if (!signatureData) {
      setError('Receiver Signature is mandatory. Please sign before saving.');
      return;
    }
    if (!proofPhotoData) {
      setError('Proof Photo is mandatory. Please upload or capture a photo before saving.');
      return;
    }
    const matchedStaff = !isStaffUser
      ? staffUsers.find((u) => (u.full_name || u.username).toLowerCase() === cleanReceiver.toLowerCase())
      : currentUser;
    if (!window.confirm(`Confirm recording ${formatINR(amount)} (${method}) on ${paymentDate}?`)) return;
    try {
      const created = await apiFetch<CollectionPayment>('/admin/collections/payments', token, {
        method: 'POST',
        body: JSON.stringify({
          collection_member_id: Number(selectedMemberId),
          collection_plan_id: selectedPlanId ? Number(selectedPlanId) : null,
          payment_date: paymentDate,
          amount,
          payment_method: method,
          reference_number: refNo || null,
          notes: notes || null,
          received_by_user_id: matchedStaff?.id ?? null,
          received_by: cleanReceiver,
          signature_data: signatureData,
          proof_photo_data: proofPhotoData,
        }),
      });
      setPayments((prev) => [created, ...prev]);
      setModalOpen(false);
      const matchedPlan = created.collection_plan_id
        ? plans.find((pl) => pl.id === created.collection_plan_id)
        : null;
      const remainingAfter = matchedPlan
        ? String(Math.max(Number(matchedPlan.remaining_amount) - Number(created.amount), 0))
        : null;
      if (created.collection_plan_id) {
        apiFetch<CollectionPlan[]>('/admin/collections/plans', token).then(setPlans).catch(() => {});
      }
      const shareRes = await sendPaymentReceiptWhatsApp(toReceiptPayload(created, remainingAfter));
      setPendingSharePayment(shareRes.needsTapToShare ? created : null);
      setMsg(`Collection payment recorded (${created.receipt_number}). ${shareRes.message}`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const adminPhone = useMemo(
    () => staffUsers.find((u) => !u.allowed_pages && u.role === 'ADMIN')?.phone ?? null,
    [staffUsers],
  );

  const getPlanRemaining = (p: CollectionPayment): string | null => {
    if (!p.collection_plan_id) return null;
    const pl = plans.find((x) => x.id === p.collection_plan_id);
    return pl ? pl.remaining_amount : null;
  };

  const toReceiptPayload = (p: CollectionPayment, remainingOverride?: string | null): ReceiptPayload => {
    const memberPhone = members.find((m) => m.id === p.collection_member_id)?.phone ?? null;
    const rem = remainingOverride !== undefined ? remainingOverride : getPlanRemaining(p);
    return {
      receipt_number: p.receipt_number,
      payment_date: p.payment_date,
      created_at: p.created_at,
      member_name: p.member_name ? `${p.member_code ?? ''} — ${p.member_name}` : `Member #${p.collection_member_id}`,
      member_phone: memberPhone,
      admin_phone: adminPhone,
      category_label: p.plan_label ? `Collection (${p.plan_label})` : 'Collection Payment',
      amount: p.amount,
      payment_method: p.payment_method,
      reference_number: p.reference_number,
      notes: p.notes,
      remaining_amount: rem,
      received_by: p.received_by,
      signature_data: p.signature_data,
      proof_photo_data: p.proof_photo_data,
      receipt_pdf_url: p.receipt_pdf_url,
    };
  };

  const handleSendWhatsApp = async (p: CollectionPayment) => {
    const res = await sendPaymentReceiptWhatsApp(toReceiptPayload(p));
    setMsg(res.message);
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
    const headers = ['Receipt', 'Payment Date', 'Recorded Time', 'Member Code', 'Member Name', 'Method', 'Amount (INR)', 'Remaining (INR)', 'Notes'];
    const lines = [
      headers.map(safeCsv).join(','),
      ...filteredPayments.map((p) =>
        [
          p.receipt_number,
          formatISTDate(p.payment_date),
          formatISTTime(p.created_at),
          p.member_code ?? '',
          p.member_name ?? '',
          p.payment_method,
          p.amount,
          getPlanRemaining(p) ?? '',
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
      head: [['Receipt', 'Date & Time', 'Member', 'Method', 'Amount (INR)', 'Remaining (INR)', 'Notes']],
      body: filteredPayments.map((p) => {
        const rem = getPlanRemaining(p);
        return [
          p.receipt_number,
          `${formatISTDate(p.payment_date)} ${formatISTTime(p.created_at)}`,
          `${p.member_code ?? ''} - ${p.member_name ?? ''}`,
          p.payment_method,
          Number(p.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
          rem !== null ? Number(rem).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-',
          p.notes ?? '-',
        ];
      }),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
    doc.save(`collection_payments_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div>
      {!modalOpen && error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}
      {pendingSharePayment && (() => {
        const rp = toReceiptPayload(pendingSharePayment);
        const admWa = buildWhatsAppHref(rp, adminPhone);
        return (
          <div className="alert alert-info row-between" style={{ marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
            <span>Open Admin WhatsApp chat for <strong>{pendingSharePayment.member_name}</strong> ({pendingSharePayment.receipt_number}):</span>
            <div className="row-gap">
              {admWa && (
                <a
                  className="btn btn-primary"
                  href={admWa}
                  target="_blank"
                  rel="noreferrer"
                  style={{ textDecoration: 'none' }}
                  onClick={() => setPendingSharePayment(null)}
                >
                  Open Admin WhatsApp ({adminPhone})
                </a>
              )}
              <button type="button" className="btn" onClick={() => setPendingSharePayment(null)}>Close</button>
            </div>
          </div>
        );
      })()}

      <div className="row-between" style={{ marginBottom: 16 }}>
        <div className="row-gap mobile-actions-bar">
          <button className="btn btn-primary" onClick={openModal}>+ Record Collection</button>
          <button className="btn" onClick={handleExportExcel}>Export Excel (CSV)</button>
          <button className="btn" onClick={handleExportPdf}>Export PDF</button>
        </div>
      </div>

      <div className="card">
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
              <th>Reference</th>
              <th>Signature</th>
              <th>Notes</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredPayments.length === 0 ? (
              <tr><td colSpan={9} style={{ textAlign: 'center', color: 'var(--muted)' }}>No collection payments match.</td></tr>
            ) : (
              filteredPayments.map((p) => (
                <tr key={p.id}>
                  <td>{p.receipt_number}</td>
                  <td>
                    <div>{formatISTDate(p.payment_date)}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {formatISTTime(p.created_at)}
                    </div>
                  </td>
                  <td>{p.member_code} — {p.member_name}</td>
                  <td>{p.payment_method}</td>
                  <td className="num">{formatINR(p.amount)}</td>
                  <td>
                    {p.proof_photo_data ? (
                      <img
                        src={p.proof_photo_data}
                        alt="Reference"
                        onClick={() => setPreviewPhoto({ src: p.proof_photo_data!, title: `${p.member_name ?? ''} · ${p.receipt_number}` })}
                        style={{ height: 38, width: 52, objectFit: 'cover', borderRadius: 6, border: '1px solid #cbd5e1', cursor: 'pointer', display: 'block' }}
                        title="Tap to view Reference photo"
                      />
                    ) : (
                      <span style={{ color: 'var(--muted)' }}>—</span>
                    )}
                  </td>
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
                    {(() => {
                      const rp = toReceiptPayload(p);
                      const waHref = buildWhatsAppHref(rp, rp.member_phone);
                      const smsHref = buildSmsHref(rp, rp.member_phone);
                      return (
                        <>
                          {waHref && (
                            <a
                              className="btn btn-primary"
                              href={waHref}
                              target="_blank"
                              rel="noreferrer"
                              title="Send Member WhatsApp"
                              style={{ padding: '5px 8px', display: 'inline-flex', alignItems: 'center' }}
                            >
                              <MessageCircle size={15} />
                            </a>
                          )}
                          {smsHref && (
                            <a
                              className="btn"
                              href={smsHref}
                              title="Send Member SMS"
                              style={{ padding: '5px 8px', display: 'inline-flex', alignItems: 'center' }}
                            >
                              <MessageSquare size={15} />
                            </a>
                          )}
                          <button className="btn" onClick={() => downloadPaymentReceiptPdf(rp)}>PDF</button>
                          <button className="btn" onClick={() => handleEditNotes(p)}>Edit Notes</button>
                          <button className="btn btn-danger" onClick={() => handleDelete(p)}>Delete</button>
                        </>
                      );
                    })()}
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
                    {formatISTDate(p.payment_date)} {formatISTTime(p.created_at)} · {p.payment_method}
                  </span>
                  <span>{p.receipt_number}</span>
                </div>
                {p.notes && <div style={{ fontSize: 12, marginBottom: 8 }}>{p.notes}</div>}
                {(p.signature_data || p.proof_photo_data || p.received_by) && (
                  <div className="row-gap" style={{ marginBottom: 8, alignItems: 'center' }}>
                    {p.proof_photo_data && (
                      <img
                        src={p.proof_photo_data}
                        alt="Reference"
                        onClick={() => setPreviewPhoto({ src: p.proof_photo_data!, title: `${p.member_name ?? ''} · ${p.receipt_number}` })}
                        style={{ height: 38, width: 52, objectFit: 'cover', border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }}
                      />
                    )}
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
                  {(() => {
                    const rp = toReceiptPayload(p);
                    const waHref = buildWhatsAppHref(rp, rp.member_phone);
                    const smsHref = buildSmsHref(rp, rp.member_phone);
                    return (
                      <>
                        {waHref && (
                          <a
                            className="btn btn-primary"
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            title="Send Member WhatsApp"
                            style={{ padding: '6px 10px', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <MessageCircle size={16} />
                          </a>
                        )}
                        {smsHref && (
                          <a
                            className="btn"
                            href={smsHref}
                            title="Send Member SMS"
                            style={{ padding: '6px 10px', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <MessageSquare size={16} />
                          </a>
                        )}
                        <button className="btn" onClick={() => downloadPaymentReceiptPdf(rp)}>PDF</button>
                        <button className="btn" onClick={() => handleEditNotes(p)}>Edit Notes</button>
                        <button className="btn btn-danger" onClick={() => handleDelete(p)}>Delete</button>
                      </>
                    );
                  })()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {previewPhoto && (
        <div className="modal-backdrop" onClick={() => setPreviewPhoto(null)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Reference Photo — {previewPhoto.title}</h3>
              <button className="btn" type="button" onClick={() => setPreviewPhoto(null)}>Close</button>
            </div>
            <img src={previewPhoto.src} alt="Reference" style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 8, background: '#f8fafc' }} />
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-card compact-modal" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Record Collection Payment</h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleRecord}>
              <div className="compact-grid">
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
                {selectedMemberId && (
                  <div>
                    <label>Collection Plan ({memberPlans.length} active)</label>
                    <select value={selectedPlanId} onChange={(e) => onSelectPlan(e.target.value)}>
                      <option value="">{memberPlans.length === 0 ? 'No active plan (General collection)' : 'Select Plan...'}</option>
                      {memberPlans.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.collection_plan} · {formatINR(pl.installment_amount)} (Rem: {formatINR(pl.remaining_amount)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {selectedPlanObj && (
                  <div style={{ gridColumn: '1 / -1', fontSize: 12, padding: '8px 10px', background: '#f8fafc', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                    <strong>Plan:</strong> {selectedPlanObj.collection_plan} ({formatINR(selectedPlanObj.installment_amount)}) ·{' '}
                    <strong>Given:</strong> {formatINR(selectedPlanObj.total_cash_given)} ·{' '}
                    <strong>Collected:</strong> {formatINR(selectedPlanObj.total_collected)} ·{' '}
                    <strong>Remaining:</strong> {formatINR(selectedPlanObj.remaining_amount)}
                    {amount && !Number.isNaN(Number(amount)) && (
                      <span> · <strong>After this payment:</strong> {formatINR(Math.max(Number(selectedPlanObj.remaining_amount) - Number(amount), 0))}</span>
                    )}
                  </div>
                )}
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
                  <label>Received By (Name) *</label>
                  <input
                    list="col-staff-receivers"
                    placeholder="Enter receiver name (mandatory)"
                    value={receivedBy}
                    onChange={(e) => setReceivedBy(e.target.value)}
                    readOnly={isStaffUser}
                    required
                  />
                  {!isStaffUser && (
                    <datalist id="col-staff-receivers">
                      {staffUsers.filter((u) => u.is_active).map((u) => (
                        <option key={u.id} value={u.full_name || u.username} />
                      ))}
                    </datalist>
                  )}
                </div>
              </div>
              <div style={{ marginBottom: 10 }}>
                <label>Proof Photo (Cash / GPay / Receipt) *</label>
                <PhotoCapturePad value={proofPhotoData} onChange={setProofPhotoData} />
              </div>

              <div style={{ marginBottom: 10 }}>
                <label>Receiver Signature *</label>
                <SignaturePad value={signatureData} onChange={setSignatureData} height={105} />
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


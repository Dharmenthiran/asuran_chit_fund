import { FormEvent, useEffect, useMemo, useState } from 'react';
import { MessageCircle, MessageSquare } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiFetch, fetchPrivateImageUrl, formatINR } from '../api';
import { PhotoCapturePad } from '../components/PhotoCapturePad';
import { SignaturePad } from '../components/SignaturePad';
import { buildSmsHref, buildWhatsAppHref, downloadPaymentReceiptPdf, formatISTDate, formatISTTime, ReceiptPayload, sendPaymentReceiptWhatsApp } from '../utils/receiptPdf';
import { ChitFund, Installment, Member, Payment, UserSummary } from '../types';

interface LedgerReviewRow {
  month_number: number;
  payment_date: string;
  amount: string;
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER';
  reference_number: string;
  selected: boolean;
}

interface MemberScheduleRow {
  installment_id: number;
  month_number: number;
  due_date: string | null;
  scheduled_amount: string;
  amount_paid: string;
  remaining_amount: string;
  status: string;
}

interface MemberFundScheduleResponse {
  member_id: number;
  fund_id: number;
  recommended_installment_id: number | null;
  pending_months: Array<{
    installment_id: number;
    month_number: number;
    remaining_amount: string;
    status: string;
  }>;
  installments: MemberScheduleRow[];
}

export function PaymentsPage({ token, currentUser }: { token: string; currentUser?: UserSummary }) {
  const isStaffUser = Boolean(currentUser?.allowed_pages && currentUser.allowed_pages.length > 0);
  const [staffUsers, setStaffUsers] = useState<UserSummary[]>([]);
  const [tab, setTab] = useState<'list' | 'photo'>('list');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [funds, setFunds] = useState<ChitFund[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingSharePayment, setPendingSharePayment] = useState<Payment | null>(null);

  // Table Filters (Search, Member, Installment Month e.g. M1/1, Fund, Amount)
  const [filterSearch, setFilterSearch] = useState('');
  const [filterMemberId, setFilterMemberId] = useState('');
  const [filterInstallmentMonth, setFilterInstallmentMonth] = useState('');
  const [filterFundId, setFilterFundId] = useState('');
  const [filterAmount, setFilterAmount] = useState('');

  // Popup Modal for Manual Payment Entry
  const [modalOpen, setModalOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberId, setMemberId] = useState<string>('');
  const [fundId, setFundId] = useState<string>('');
  const [scheduleData, setScheduleData] = useState<MemberFundScheduleResponse | null>(null);
  const [installmentId, setInstallmentId] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER'>('CASH');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [proofPhotoData, setProofPhotoData] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; title: string } | null>(null);

  // Photo ledger review
  const [photoFundId, setPhotoFundId] = useState<string>('');
  const [photoMemberId, setPhotoMemberId] = useState<string>('');
  const [photoInstallments, setPhotoInstallments] = useState<Installment[]>([]);
  const [batch, setBatch] = useState<any>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [ledgerRows, setLedgerRows] = useState<LedgerReviewRow[]>([]);

  const load = () => {
    apiFetch<Payment[]>('/admin/payments?status=CONFIRMED', token).then(setPayments).catch((e) => setError(e.message));
    apiFetch<ChitFund[]>('/admin/funds', token).then(setFunds).catch(() => {});
    apiFetch<Member[]>('/admin/members?status=ACTIVE', token).then(setMembers).catch(() => {});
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
    const monthDigits = filterInstallmentMonth.trim().replace(/^m/i, '');
    const amtFilter = filterAmount.trim();
    return payments.filter((p) => {
      if (filterMemberId && String(p.member_id) !== filterMemberId) return false;
      if (filterFundId && String(p.fund_id) !== filterFundId) return false;
      if (monthDigits && String(p.month_number ?? '') !== monthDigits) return false;
      if (amtFilter && !String(p.amount).includes(amtFilter)) return false;
      if (q) {
        const hay = `${p.receipt_number} ${p.member_name ?? ''} ${p.fund_name ?? ''} M${p.month_number ?? ''} ${p.amount} ${p.reference_number ?? ''} ${p.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payments, filterSearch, filterMemberId, filterFundId, filterInstallmentMonth, filterAmount]);

  const clearFilters = () => {
    setFilterSearch('');
    setFilterMemberId('');
    setFilterInstallmentMonth('');
    setFilterFundId('');
    setFilterAmount('');
  };

  const safeCsv = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    const neutralized = /^[=+\-@]/.test(s) && !/^-\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };

  const handleExportExcel = () => {
    const headers = ['Receipt Number', 'Payment Date', 'Recorded Time', 'Member', 'Fund', 'Month', 'Method', 'Amount (INR)', 'Notes'];
    const lines = [
      headers.map(safeCsv).join(','),
      ...filteredPayments.map((p) =>
        [
          p.receipt_number,
          formatISTDate(p.payment_date),
          p.created_at ? formatISTTime(p.created_at) : '',
          p.member_name ?? '',
          p.fund_name ?? '',
          `M${p.month_number ?? ''}`,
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
    a.download = `chitfund_payments_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const total = filteredPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0);

    doc.setFontSize(15);
    doc.text('Asuran Chit Fund - Payments Report', 40, 40);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(
      `Generated: ${new Date().toLocaleString()}   |   Records: ${filteredPayments.length}   |   Total: Rs. ${total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      40,
      58,
    );

    autoTable(doc, {
      startY: 72,
      head: [['Receipt', 'Date & Time', 'Member', 'Fund', 'Month', 'Method', 'Amount (INR)', 'Notes']],
      body: filteredPayments.map((p) => [
        p.receipt_number,
        `${formatISTDate(p.payment_date)} ${p.created_at ? formatISTTime(p.created_at) : ''}`,
        p.member_name ?? '',
        p.fund_name ?? '',
        `M${p.month_number ?? ''}`,
        p.payment_method,
        Number(p.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        p.notes ?? '-',
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [29, 78, 216] },
    });

    doc.save(`chitfund_payments_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const selectedMember = useMemo(
    () => members.find((m) => String(m.id) === memberId) ?? null,
    [members, memberId],
  );

  const memberFunds = useMemo(() => selectedMember?.assigned_funds ?? [], [selectedMember]);

  const selectedScheduleRow = useMemo(() => {
    if (!scheduleData || !installmentId) return null;
    return scheduleData.installments.find((i) => String(i.installment_id) === installmentId) ?? null;
  }, [scheduleData, installmentId]);

  const pendingAfterPayment = useMemo(() => {
    if (!selectedScheduleRow) return null;
    const remBefore = Number(selectedScheduleRow.remaining_amount);
    const rec = Number(amount || 0);
    if (Number.isNaN(remBefore) || Number.isNaN(rec)) return null;
    return Math.max(remBefore - rec, 0);
  }, [selectedScheduleRow, amount]);

  const openPaymentModal = () => {
    setError('');
    setMemberSearch('');
    setMemberId('');
    setFundId('');
    setScheduleData(null);
    setInstallmentId('');
    setAmount('');
    setRefNo('');
    setNotes('');
    setReceivedBy(isStaffUser ? (currentUser?.full_name || currentUser?.username || '') : '');
    setSignatureData(null);
    setProofPhotoData(null);
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setModalOpen(true);
  };

  const fetchMemberFundSchedule = async (mId: string, fId: string) => {
    setScheduleData(null);
    setInstallmentId('');
    setAmount('');
    if (!mId || !fId) return;
    try {
      const res = await apiFetch<MemberFundScheduleResponse>(
        `/admin/payments/member-fund-schedule?member_id=${mId}&fund_id=${fId}`,
        token,
      );
      setScheduleData(res);
      const recId = res.recommended_installment_id ?? res.installments[0]?.installment_id ?? null;
      if (recId !== null) {
        setInstallmentId(String(recId));
        const row = res.installments.find((i) => i.installment_id === recId);
        if (row && Number(row.remaining_amount) > 0) {
          setAmount(row.remaining_amount);
        }
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  const onSelectMember = (mId: string) => {
    setError('');
    setMemberId(mId);
    setFundId('');
    setScheduleData(null);
    setInstallmentId('');
    setAmount('');
    const m = members.find((x) => String(x.id) === mId);
    if (m && (m.assigned_funds ?? []).length === 1) {
      const onlyFundId = String(m.assigned_funds![0].fund_id);
      setFundId(onlyFundId);
      fetchMemberFundSchedule(mId, onlyFundId);
    }
  };

  const onSelectFund = (fId: string) => {
    setError('');
    setFundId(fId);
    fetchMemberFundSchedule(memberId, fId);
  };

  const onSelectInstallment = (instId: string) => {
    setInstallmentId(instId);
    const row = scheduleData?.installments.find((i) => String(i.installment_id) === instId);
    if (row && Number(row.remaining_amount) > 0) {
      setAmount(row.remaining_amount);
    } else {
      setAmount('');
    }
  };

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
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
    setSaving(true);
    try {
      const created = await apiFetch<Payment>('/admin/payments', token, {
        method: 'POST',
        body: JSON.stringify({
          fund_id: Number(fundId),
          member_id: Number(memberId),
          installment_id: Number(installmentId),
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
      const shareRes = await sendPaymentReceiptWhatsApp(toReceiptPayload(created));
      setPendingSharePayment(shareRes.needsTapToShare ? created : null);
      setMsg(`Payment recorded (${created.receipt_number}). ${shareRes.message}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleEditNotes = async (p: Payment) => {
    const nextNotes = window.prompt(`Update notes for receipt ${p.receipt_number}:`, p.notes ?? '');
    if (nextNotes === null) return;
    setError('');
    setMsg('');
    try {
      const updated = await apiFetch<Payment>(`/admin/payments/${p.id}/notes`, token, {
        method: 'PATCH',
        body: JSON.stringify({ notes: nextNotes || null }),
      });
      setPayments((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
      setMsg(`Notes updated for ${p.receipt_number}.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeletePayment = async (p: Payment) => {
    if (!window.confirm(`Delete payment ${p.receipt_number} (${formatINR(p.amount)})?`)) return;
    const reason = window.prompt(`Reason for deleting ${p.receipt_number}:`, 'Deleted by admin') || 'Deleted by admin';
    setError('');
    setMsg('');
    try {
      await apiFetch(`/admin/payments/${p.id}/reverse`, token, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setPayments((prev) => prev.filter((x) => x.id !== p.id));
      setMsg(`Payment ${p.receipt_number} deleted.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const adminPhone = useMemo(
    () => staffUsers.find((u) => !u.allowed_pages && u.role === 'ADMIN')?.phone ?? null,
    [staffUsers],
  );

  const toReceiptPayload = (p: Payment): ReceiptPayload => {
    const memberPhone = members.find((m) => m.id === p.member_id)?.phone ?? null;
    return {
      receipt_number: p.receipt_number,
      payment_date: p.payment_date,
      created_at: p.created_at,
      member_name: p.member_name ?? `Member #${p.member_id}`,
      member_phone: memberPhone,
      admin_phone: adminPhone,
      category_label: `${p.fund_name ?? `Fund #${p.fund_id}`} (Month ${p.month_number ?? ''})`,
      amount: p.amount,
      payment_method: p.payment_method,
      reference_number: p.reference_number,
      notes: p.notes,
      received_by: p.received_by,
      signature_data: p.signature_data,
      proof_photo_data: p.proof_photo_data,
      receipt_pdf_url: p.receipt_pdf_url,
    };
  };

  const handleSendWhatsApp = async (p: Payment) => {
    const res = await sendPaymentReceiptWhatsApp(toReceiptPayload(p));
    setMsg(res.message);
  };

  const onSelectPhotoFund = async (fid: string) => {
    setPhotoFundId(fid);
    if (!fid) {
      setPhotoInstallments([]);
      return;
    }
    const d = await apiFetch<any>(`/admin/funds/${fid}`, token);
    setPhotoInstallments(d.installments ?? []);
  };

  const handleUploadLedger = async (file: File) => {
    setError('');
    setMsg('');
    const fd = new FormData();
    fd.append('file', file);
    if (photoFundId) fd.append('fund_id', photoFundId);
    if (photoMemberId) fd.append('member_id', photoMemberId);
    try {
      const b = await apiFetch<any>('/admin/imports/payment-ledger', token, { method: 'POST', body: fd });
      setBatch(b);
      setPreviewUrl(await fetchPrivateImageUrl(b.source_document_id, token));
      const rows = (b.extracted_data?.rows ?? []).map((r: any, idx: number) => ({
        month_number: r.month_number ?? idx + 1,
        payment_date: r.payment_date ?? '',
        amount: String(r.amount ?? ''),
        payment_method: r.payment_method ?? 'CASH',
        reference_number: '',
        selected: Boolean(r.selected),
      }));
      setLedgerRows(rows);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmLedger = async (e: FormEvent) => {
    e.preventDefault();
    if (!batch) return;
    setError('');
    setMsg('');
    try {
      const res = await apiFetch<{ message: string }>(`/admin/imports/${batch.id}/confirm-ledger`, token, {
        method: 'POST',
        body: JSON.stringify({
          fund_id: Number(photoFundId),
          member_id: Number(photoMemberId),
          rows: ledgerRows.filter((r) => r.selected),
        }),
      });
      setMsg(res.message);
      setBatch(null);
      setTab('list');
      load();
    } catch (err: any) {
      setError(err.message);
    }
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
          <button className="btn btn-primary" onClick={openPaymentModal}>
            + Record Payment
          </button>
          <button
            className={`btn ${tab === 'photo' ? 'btn-primary' : ''}`}
            onClick={() => setTab(tab === 'photo' ? 'list' : 'photo')}
          >
            {tab === 'photo' ? 'Close Photo Upload' : 'Ledger Photo'}
          </button>
          <button className="btn" onClick={handleExportExcel}>Export Excel (CSV)</button>
          <button className="btn" onClick={handleExportPdf}>Export PDF</button>
        </div>
      </div>

      {tab === 'photo' && (
        <div className="card">
          <h3>Handwritten Ledger Photo Review</h3>
          <div className="form-grid" style={{ maxWidth: 680 }}>
            <div>
              <label>Chit Fund *</label>
              <select value={photoFundId} onChange={(e) => onSelectPhotoFund(e.target.value)}>
                <option value="">Select Fund...</option>
                {funds.map((f) => <option key={f.id} value={f.id}>{f.fund_code} — {f.name}</option>)}
              </select>
            </div>
            <div>
              <label>Member *</label>
              <select value={photoMemberId} onChange={(e) => setPhotoMemberId(e.target.value)}>
                <option value="">Select Member...</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.member_code} — {m.full_name}</option>)}
              </select>
            </div>
            <div>
              <label>Ledger Image *</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadLedger(f); }}
              />
            </div>
          </div>
          {photoInstallments.length > 0 && (
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>
              Loaded {photoInstallments.length} installment month(s) for selected fund.
            </p>
          )}

          {batch && (
            <div className="split-review">
              <div>
                <h4>Original Ledger Image</h4>
                {previewUrl && <img className="doc-preview" src={previewUrl} alt="Ledger source" />}
                {(batch.extracted_data?.warnings ?? []).map((w: string, i: number) => (
                  <div key={i} className="alert alert-warn" style={{ marginTop: 10 }}>{w}</div>
                ))}
              </div>
              <form onSubmit={handleConfirmLedger}>
                <h4>Verify Checked Rows Before Saving</h4>
                <table>
                  <thead>
                    <tr>
                      <th>Save?</th>
                      <th>Month #</th>
                      <th>Payment Date</th>
                      <th>Amount (₹)</th>
                      <th>Method</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledgerRows.map((r, idx) => (
                      <tr key={idx}>
                        <td>
                          <input
                            type="checkbox"
                            checked={r.selected}
                            onChange={(e) => {
                              const c = [...ledgerRows]; c[idx].selected = e.target.checked; setLedgerRows(c);
                            }}
                          />
                        </td>
                        <td>
                          <input type="number" value={r.month_number} onChange={(e) => {
                            const c = [...ledgerRows]; c[idx].month_number = Number(e.target.value); setLedgerRows(c);
                          }} />
                        </td>
                        <td>
                          <input type="date" value={r.payment_date} onChange={(e) => {
                            const c = [...ledgerRows]; c[idx].payment_date = e.target.value; setLedgerRows(c);
                          }} />
                        </td>
                        <td>
                          <input type="number" step="0.01" value={r.amount} onChange={(e) => {
                            const c = [...ledgerRows]; c[idx].amount = e.target.value; setLedgerRows(c);
                          }} />
                        </td>
                        <td>
                          <select value={r.payment_method} onChange={(e) => {
                            const c = [...ledgerRows]; c[idx].payment_method = e.target.value as any; setLedgerRows(c);
                          }}>
                            <option value="CASH">CASH</option>
                            <option value="UPI">UPI</option>
                            <option value="BANK_TRANSFER">BANK_TRANSFER</option>
                            <option value="OTHER">OTHER</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="row-gap" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setLedgerRows([...ledgerRows, { month_number: ledgerRows.length + 1, payment_date: '', amount: '', payment_method: 'CASH', reference_number: '', selected: false }])}
                  >
                    + Add Row
                  </button>
                  <button type="submit" className="btn btn-primary">Confirm Selected Payments</button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>
            Payments ({filteredPayments.length}{filteredPayments.length !== payments.length ? ` of ${payments.length}` : ''})
          </h3>
          {(filterSearch || filterMemberId || filterInstallmentMonth || filterFundId || filterAmount) && (
            <button className="btn" onClick={clearFilters}>Clear Filters</button>
          )}
        </div>
        <div className="form-grid filter-grid-mobile" style={{ marginBottom: 14 }}>
          <div>
            <label>Search</label>
            <input
              placeholder="Receipt, member, fund, notes..."
              value={filterSearch}
              onChange={(e) => setFilterSearch(e.target.value)}
            />
          </div>
          <div>
            <label>Filter by Member</label>
            <select value={filterMemberId} onChange={(e) => setFilterMemberId(e.target.value)}>
              <option value="">All Members</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>{m.member_code} — {m.full_name}</option>
              ))}
            </select>
          </div>
          <div>
            <label>Filter by Payment Month (e.g. M1 or 1)</label>
            <input
              placeholder="M1, 1, 2..."
              value={filterInstallmentMonth}
              onChange={(e) => setFilterInstallmentMonth(e.target.value)}
            />
          </div>
          <div>
            <label>Filter by Fund</label>
            <select value={filterFundId} onChange={(e) => setFilterFundId(e.target.value)}>
              <option value="">All Funds</option>
              {funds.map((f) => (
                <option key={f.id} value={f.id}>{f.fund_code} — {f.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label>Filter by Amount Received (₹)</label>
            <input
              placeholder="e.g. 5000"
              value={filterAmount}
              onChange={(e) => setFilterAmount(e.target.value)}
            />
          </div>
        </div>
        <table className="desktop-only-table">
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date & Time</th>
              <th>Member</th>
              <th>Fund</th>
              <th>Month</th>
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
              <tr>
                <td colSpan={11} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  No payments match the selected filters.
                </td>
              </tr>
            ) : (
              filteredPayments.map((p) => (
                <tr key={p.id}>
                  <td>{p.receipt_number}</td>
                  <td>
                    <div>{formatISTDate(p.payment_date)}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {p.created_at ? formatISTTime(p.created_at) : ''}
                    </div>
                  </td>
                  <td>{p.member_name}</td>
                  <td>{p.fund_name}</td>
                  <td>M{p.month_number}</td>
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
                  <td>{p.notes ?? <span style={{ color: 'var(--muted)' }}>—</span>}</td>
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
                          <button className="btn btn-danger" onClick={() => handleDeletePayment(p)}>Delete</button>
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
            <p style={{ textAlign: 'center', color: 'var(--muted)' }}>No payments match the selected filters.</p>
          ) : (
            filteredPayments.map((p) => (
              <div key={p.id} className="mobile-list-card">
                <div className="mobile-list-top">
                  <span className="mobile-list-title">{p.member_name} · M{p.month_number}</span>
                  <span className="mobile-list-amount">{formatINR(p.amount)}</span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 6 }}>
                  <span>{p.fund_name}</span>
                  <span>{p.payment_method}</span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 8 }}>
                  <span>
                    {formatISTDate(p.payment_date)} {p.created_at ? formatISTTime(p.created_at) : ''}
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
                        <button className="btn btn-danger" onClick={() => handleDeletePayment(p)}>Delete</button>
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
              <h3 style={{ margin: 0 }}>Record Payment</h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleRecordPayment}>
              <div className="compact-grid">
                <div>
                  <label>Search Member</label>
                  <input
                    placeholder="Filter by name, code, phone..."
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                  />
                </div>
                <div>
                  <label>Member *</label>
                  <select value={memberId} onChange={(e) => onSelectMember(e.target.value)} required>
                    <option value="">Choose Member ({filteredMembers.length})...</option>
                    {filteredMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.member_code} — {m.full_name} ({m.phone})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label>Chit Fund (Filtered by Member) *</label>
                  <select
                    value={fundId}
                    onChange={(e) => onSelectFund(e.target.value)}
                    disabled={!memberId}
                    required
                  >
                    <option value="">
                      {!memberId
                        ? 'Select a member first...'
                        : memberFunds.length === 0
                          ? 'No funds assigned to this member'
                          : 'Choose Chit Fund...'}
                    </option>
                    {memberFunds.map((f) => (
                      <option key={f.fund_id} value={f.fund_id}>
                        {f.fund_code} — {f.fund_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label>Installment Month (Auto-selected) *</label>
                  <select
                    value={installmentId}
                    onChange={(e) => onSelectInstallment(e.target.value)}
                    disabled={!scheduleData}
                    required
                  >
                    <option value="">Select Month...</option>
                    {(scheduleData?.installments ?? []).map((inst) => (
                      <option key={inst.installment_id} value={inst.installment_id}>
                        Month {inst.month_number} — {inst.status} (Remaining {formatINR(inst.remaining_amount)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {scheduleData && scheduleData.pending_months.length > 0 && (
                <div className="alert alert-warn">
                  <strong>Pending Months for this Member:</strong>{' '}
                  {scheduleData.pending_months
                    .slice(0, 4)
                    .map((pm) => `M${pm.month_number} (${formatINR(pm.remaining_amount)})`)
                    .join(', ')}
                  {scheduleData.pending_months.length > 4 ? ` +${scheduleData.pending_months.length - 4} more` : ''}
                </div>
              )}

              {selectedScheduleRow && (
                <div
                  className="grid-cards"
                  style={{ gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 14 }}
                >
                  <div className="card" style={{ marginBottom: 0, padding: 10 }}>
                    <div className="stat-label">Month {selectedScheduleRow.month_number} Installment</div>
                    <div style={{ fontWeight: 700, marginTop: 4 }}>{formatINR(selectedScheduleRow.scheduled_amount)}</div>
                  </div>
                  <div className="card" style={{ marginBottom: 0, padding: 10 }}>
                    <div className="stat-label">Already Paid</div>
                    <div style={{ fontWeight: 700, marginTop: 4 }}>{formatINR(selectedScheduleRow.amount_paid)}</div>
                  </div>
                  <div className="card" style={{ marginBottom: 0, padding: 10 }}>
                    <div className="stat-label">Pending Before</div>
                    <div style={{ fontWeight: 700, marginTop: 4 }}>{formatINR(selectedScheduleRow.remaining_amount)}</div>
                  </div>
                  <div className="card" style={{ marginBottom: 0, padding: 10 }}>
                    <div className="stat-label">Pending After</div>
                    <div style={{ fontWeight: 700, marginTop: 4, color: pendingAfterPayment === 0 ? 'var(--success)' : 'var(--warn)' }}>
                      {pendingAfterPayment !== null ? formatINR(pendingAfterPayment) : '—'}
                    </div>
                  </div>
                </div>
              )}

              <div className="compact-grid">
                <div>
                  <label>Actual Amount Received (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label>Payment Date *</label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    required
                  />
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
                    list="chit-staff-receivers"
                    placeholder="Enter receiver name (mandatory)"
                    value={receivedBy}
                    onChange={(e) => setReceivedBy(e.target.value)}
                    readOnly={isStaffUser}
                    required
                  />
                  {!isStaffUser && (
                    <datalist id="chit-staff-receivers">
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
                <button className="btn btn-primary" type="submit" disabled={!installmentId || saving}>
                  {saving ? 'Saving...' : 'Record Confirmed Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

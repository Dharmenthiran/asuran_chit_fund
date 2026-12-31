import { FormEvent, useEffect, useMemo, useState } from 'react';
import { apiFetch, formatINR } from '../api';
import { PhotoCapturePad } from '../components/PhotoCapturePad';
import { SignaturePad } from '../components/SignaturePad';
import { formatISTDate, formatISTTime } from '../utils/receiptPdf';
import { ChitFund, UserSummary } from '../types';

interface PreDepositRecord {
  id: number;
  receipt_number: string;
  fund_id: number;
  fund_code: string | null;
  fund_name: string | null;
  fund_total_value: string | null;
  member_id: number;
  member_code: string | null;
  member_name: string | null;
  deposit_date: string;
  amount: string;
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER';
  notes: string | null;
  given_by_user_id?: number | null;
  given_by?: string | null;
  signature_data?: string | null;
  proof_photo_data?: string | null;
  created_at: string;
}

interface FundPreDepositMember {
  member_id: number;
  member_code: string;
  full_name: string;
  phone: string;
  already_collected: string;
  remaining_allowed: string;
}

export function PreDepositsPage({ token, currentUser }: { token: string; currentUser?: UserSummary }) {
  const isStaffUser = Boolean(currentUser?.allowed_pages && currentUser.allowed_pages.length > 0);
  const [staffUsers, setStaffUsers] = useState<UserSummary[]>([]);
  const [records, setRecords] = useState<PreDepositRecord[]>([]);
  const [funds, setFunds] = useState<ChitFund[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  // Table filters
  const [filterSearch, setFilterSearch] = useState('');
  const [filterFundId, setFilterFundId] = useState('');

  // Add Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fundId, setFundId] = useState('');
  const [fundTotalValue, setFundTotalValue] = useState<string>('0');
  const [fundMembers, setFundMembers] = useState<FundPreDepositMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [amount, setAmount] = useState('');
  const [depositDate, setDepositDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER' | 'UPI' | 'OTHER'>('CASH');
  const [notes, setNotes] = useState('');
  const [givenBy, setGivenBy] = useState('');
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [proofPhotoData, setProofPhotoData] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; title: string } | null>(null);

  const load = () => {
    apiFetch<PreDepositRecord[]>('/admin/pre-deposits', token)
      .then(setRecords)
      .catch((e) => setError(e.message));
    apiFetch<ChitFund[]>('/admin/funds', token)
      .then(setFunds)
      .catch(() => {});
    apiFetch<UserSummary[]>('/admin/users?role=ADMIN', token)
      .then(setStaffUsers)
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [token]);

  const filteredRecords = useMemo(() => {
    const q = filterSearch.trim().toLowerCase();
    return records.filter((r) => {
      if (filterFundId && String(r.fund_id) !== filterFundId) return false;
      if (q) {
        const hay = `${r.receipt_number} ${r.fund_code ?? ''} ${r.fund_name ?? ''} ${r.member_code ?? ''} ${r.member_name ?? ''} ${r.amount} ${r.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, filterSearch, filterFundId]);

  const totalPreAmount = useMemo(
    () => filteredRecords.reduce((acc, r) => acc + Number(r.amount || 0), 0),
    [filteredRecords],
  );

  const openModal = () => {
    setError('');
    setMsg('');
    setFundId('');
    setFundTotalValue('0');
    setFundMembers([]);
    setMemberId('');
    setAmount('');
    setDepositDate(new Date().toISOString().slice(0, 10));
    setMethod('CASH');
    setNotes('');
    setGivenBy(isStaffUser ? (currentUser?.full_name || currentUser?.username || '') : '');
    setSignatureData(null);
    setProofPhotoData(null);
    setModalOpen(true);
  };

  const onSelectFund = async (fid: string) => {
    setError('');
    setFundId(fid);
    setMemberId('');
    setAmount('');
    setFundMembers([]);
    setFundTotalValue('0');
    if (!fid) return;
    setLoadingMembers(true);
    try {
      const res = await apiFetch<{
        fund_total_value: string;
        members: FundPreDepositMember[];
      }>(`/admin/pre-deposits/fund-members?fund_id=${fid}`, token);
      setFundTotalValue(res.fund_total_value);
      setFundMembers(res.members);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoadingMembers(false);
    }
  };

  const selectedMemberInfo = useMemo(
    () => fundMembers.find((m) => String(m.member_id) === memberId) ?? null,
    [fundMembers, memberId],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    setMsg('');

    const numAmt = Number(amount);
    if (!fundId || !memberId) {
      setError('Please select both Chit Fund and Member.');
      return;
    }
    if (!numAmt || numAmt <= 0) {
      setError('Enter a valid pre-amount greater than 0.');
      return;
    }
    const cleanGivenBy = givenBy.trim();
    if (!cleanGivenBy) {
      setError('Given By (Name) is mandatory.');
      return;
    }
    if (!signatureData) {
      setError('Signature is mandatory. Please sign before saving.');
      return;
    }
    if (!proofPhotoData) {
      setError('Proof Photo is mandatory. Please upload or capture a photo before saving.');
      return;
    }
    const matchedStaff = !isStaffUser
      ? staffUsers.find((u) => (u.full_name || u.username).toLowerCase() === cleanGivenBy.toLowerCase())
      : currentUser;
    if (selectedMemberInfo && numAmt > Number(selectedMemberInfo.remaining_allowed)) {
      setError(
        `Amount ${formatINR(numAmt)} exceeds remaining allowed ${formatINR(selectedMemberInfo.remaining_allowed)} (Fund total: ${formatINR(fundTotalValue)}, already collected: ${formatINR(selectedMemberInfo.already_collected)}).`,
      );
      return;
    }

    setSaving(true);
    try {
      const created = await apiFetch<PreDepositRecord>('/admin/pre-deposits', token, {
        method: 'POST',
        body: JSON.stringify({
          fund_id: Number(fundId),
          member_id: Number(memberId),
          deposit_date: depositDate,
          amount,
          payment_method: method,
          notes: notes.trim() || null,
          given_by_user_id: matchedStaff?.id ?? null,
          given_by: cleanGivenBy,
          signature_data: signatureData,
          proof_photo_data: proofPhotoData,
        }),
      });
      setRecords((prev) => [created, ...prev]);
      setModalOpen(false);
      setMsg(`Credit recorded (${created.receipt_number}) for ${created.member_name} — ${formatINR(created.amount)}.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (r: PreDepositRecord) => {
    if (!window.confirm(`Delete credit ${r.receipt_number} (${formatINR(r.amount)} for ${r.member_name})?`)) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/admin/pre-deposits/${r.id}`, token, { method: 'DELETE' });
      setRecords((prev) => prev.filter((x) => x.id !== r.id));
      setMsg(`Credit ${r.receipt_number} deleted.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div>
      {!modalOpen && error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="row-between" style={{ marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <button className="btn btn-primary" onClick={openModal}>+ Add Credit</button>
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>
          Showing <strong>{filteredRecords.length}</strong> entries · Total Credited: <strong>{formatINR(totalPreAmount)}</strong>
        </div>
      </div>

      <div className="card">
        <div className="form-grid filter-grid-mobile" style={{ marginBottom: 14 }}>
          <div>
            <label>Search</label>
            <input
              placeholder="Receipt, fund, member, notes..."
              value={filterSearch}
              onChange={(e) => setFilterSearch(e.target.value)}
            />
          </div>
          <div>
            <label>Filter by Chit Fund</label>
            <select value={filterFundId} onChange={(e) => setFilterFundId(e.target.value)}>
              <option value="">All Chit Funds</option>
              {funds.map((f) => (
                <option key={f.id} value={f.id}>{f.fund_code} — {f.name}</option>
              ))}
            </select>
          </div>
        </div>

        <table className="desktop-only-table">
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date & Time</th>
              <th>Chit Fund</th>
              <th>Member</th>
              <th>Method</th>
              <th className="num">Credit Amount</th>
              <th>Reference</th>
              <th>Signature</th>
              <th>Notes</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredRecords.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  No credit records found.
                </td>
              </tr>
            ) : (
              filteredRecords.map((r) => (
                <tr key={r.id}>
                  <td>{r.receipt_number}</td>
                  <td>
                    <div>{formatISTDate(r.deposit_date)}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{formatISTTime(r.created_at)}</div>
                  </td>
                  <td>{r.fund_code} — {r.fund_name}</td>
                  <td>{r.member_code} — {r.member_name}</td>
                  <td>{r.payment_method}</td>
                  <td className="num"><strong>{formatINR(r.amount)}</strong></td>
                  <td>
                    {r.proof_photo_data ? (
                      <img
                        src={r.proof_photo_data}
                        alt="Reference"
                        onClick={() => setPreviewPhoto({ src: r.proof_photo_data!, title: `${r.member_name ?? ''} · ${r.receipt_number}` })}
                        style={{ height: 38, width: 52, objectFit: 'cover', borderRadius: 6, border: '1px solid #cbd5e1', cursor: 'pointer', display: 'block' }}
                        title="Tap to view Reference photo"
                      />
                    ) : (
                      <span style={{ color: 'var(--muted)' }}>—</span>
                    )}
                  </td>
                  <td>
                    {r.signature_data ? (
                      <div>
                        <img
                          src={r.signature_data}
                          alt="Signature"
                          style={{ height: 26, maxWidth: 80, objectFit: 'contain', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 4 }}
                        />
                        {r.given_by && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{r.given_by}</div>}
                      </div>
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{r.given_by || '—'}</span>
                    )}
                  </td>
                  <td>{r.notes ?? '—'}</td>
                  <td>
                    <button className="btn btn-danger" onClick={() => handleDelete(r)}>Delete</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <div className="mobile-only-cards">
          {filteredRecords.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--muted)' }}>No credit records found.</p>
          ) : (
            filteredRecords.map((r) => (
              <div key={r.id} className="mobile-list-card">
                <div className="mobile-list-top">
                  <span className="mobile-list-title">{r.member_code} — {r.member_name}</span>
                  <span className="mobile-list-amount">{formatINR(r.amount)}</span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 4 }}>
                  <span>{r.fund_code} — {r.fund_name}</span>
                  <span>{r.payment_method}</span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 8 }}>
                  <span>{formatISTDate(r.deposit_date)} {formatISTTime(r.created_at)}</span>
                  <span>{r.receipt_number}</span>
                </div>
                {r.notes && <div style={{ fontSize: 12, marginBottom: 8 }}>{r.notes}</div>}
                {(r.signature_data || r.proof_photo_data || r.given_by) && (
                  <div className="row-gap" style={{ marginBottom: 8, alignItems: 'center' }}>
                    {r.proof_photo_data && (
                      <img
                        src={r.proof_photo_data}
                        alt="Reference"
                        onClick={() => setPreviewPhoto({ src: r.proof_photo_data!, title: `${r.member_name ?? ''} · ${r.receipt_number}` })}
                        style={{ height: 38, width: 52, objectFit: 'cover', border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }}
                      />
                    )}
                    {r.signature_data && (
                      <img
                        src={r.signature_data}
                        alt="Signature"
                        style={{ height: 32, maxWidth: 110, objectFit: 'contain', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 4, padding: 2 }}
                      />
                    )}
                    {r.given_by && (
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>Given by: {r.given_by}</span>
                    )}
                  </div>
                )}
                <button className="btn btn-danger" onClick={() => handleDelete(r)}>Delete</button>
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
              <h3 style={{ margin: 0 }}>Add Credit (Cash Given to Member)</h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleSubmit}>
              <div className="compact-grid">
                <div>
                  <label>1. Choose Chit Fund *</label>
                  <select value={fundId} onChange={(e) => onSelectFund(e.target.value)} required>
                    <option value="">Choose Chit Fund...</option>
                    {funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.fund_code} — {f.name} ({formatINR(f.total_value)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label>2. Fund Member *</label>
                  <select
                    value={memberId}
                    onChange={(e) => setMemberId(e.target.value)}
                    disabled={!fundId || loadingMembers}
                    required
                  >
                    <option value="">
                      {!fundId
                        ? 'Choose a fund first...'
                        : loadingMembers
                          ? 'Loading members...'
                          : fundMembers.length === 0
                            ? 'No active members in fund'
                            : `Choose Member (${fundMembers.length})...`}
                    </option>
                    {fundMembers.map((m) => (
                      <option key={m.member_id} value={m.member_id}>
                        {m.member_code} — {m.full_name} (Rem: {formatINR(m.remaining_allowed)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label>Credit Amount (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={selectedMemberInfo ? selectedMemberInfo.remaining_allowed : undefined}
                    placeholder="e.g. 10000"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                  />
                </div>
              </div>

              {selectedMemberInfo && (
                <div
                  style={{
                    fontSize: 12,
                    padding: '8px 10px',
                    background: Number(selectedMemberInfo.remaining_allowed) <= 0 ? '#fef2f2' : '#f8fafc',
                    borderRadius: 6,
                    border: `1px solid ${Number(selectedMemberInfo.remaining_allowed) <= 0 ? '#fca5a5' : '#cbd5e1'}`,
                    marginBottom: 10,
                  }}
                >
                  <strong>Fund Limit:</strong> {formatINR(fundTotalValue)} ·{' '}
                  <strong>Already Collected:</strong> {formatINR(selectedMemberInfo.already_collected)} ·{' '}
                  <strong>Remaining Allowed:</strong>{' '}
                  <span style={{ color: Number(selectedMemberInfo.remaining_allowed) <= 0 ? 'var(--danger)' : 'var(--success)', fontWeight: 700 }}>
                    {formatINR(selectedMemberInfo.remaining_allowed)}
                  </span>
                </div>
              )}

              <div className="compact-grid">
                <div>
                  <label>Date *</label>
                  <input type="date" value={depositDate} onChange={(e) => setDepositDate(e.target.value)} required />
                </div>
                <div>
                  <label>Method *</label>
                  <select value={method} onChange={(e) => setMethod(e.target.value as any)}>
                    <option value="CASH">CASH</option>
                    <option value="BANK_TRANSFER">BANK TRANSFER</option>
                    <option value="UPI">UPI</option>
                    <option value="OTHER">OTHER</option>
                  </select>
                </div>
                <div>
                  <label>Given By (Name) *</label>
                  <input
                    list="credit-staff-givers"
                    placeholder="Who gave cash (mandatory)"
                    value={givenBy}
                    onChange={(e) => setGivenBy(e.target.value)}
                    readOnly={isStaffUser}
                    required
                  />
                  {!isStaffUser && (
                    <datalist id="credit-staff-givers">
                      {staffUsers.filter((u) => u.is_active).map((u) => (
                        <option key={u.id} value={u.full_name || u.username} />
                      ))}
                    </datalist>
                  )}
                </div>
                <div>
                  <label>Notes</label>
                  <input placeholder="Optional notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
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
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={saving || (selectedMemberInfo !== null && Number(selectedMemberInfo.remaining_allowed) <= 0)}
                >
                  {saving ? 'Saving...' : 'Save Credit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


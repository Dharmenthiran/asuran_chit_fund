import { FormEvent, useEffect, useState } from 'react';
import { apiFetch, fetchPrivateImageUrl, formatINR } from '../api';
import { ChitFund, Installment, Member } from '../types';

export function FundsPage({ token }: { token: string }) {
  const [funds, setFunds] = useState<ChitFund[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Manual fund creation
  const [mode, setMode] = useState<'list' | 'create' | 'photo' | 'detail'>('list');
  const [fundCode, setFundCode] = useState('');
  const [name, setName] = useState('');
  const [totalValue, setTotalValue] = useState('');
  const [durationMonths, setDurationMonths] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [status, setStatus] = useState<'DRAFT' | 'ACTIVE'>('ACTIVE');
  const [description, setDescription] = useState('');
  const [rows, setRows] = useState<Installment[]>([]);

  const resetFundForm = (defaultRows: Installment[] = []) => {
    setFundCode('');
    setName('');
    setTotalValue('');
    setDurationMonths('');
    setDescription('');
    setRows(defaultRows);
  };

  const renumberAndSetRows = (nextRows: Installment[]) => {
    const arranged = nextRows.map((r, i) => ({ ...r, month_number: i + 1 }));
    setRows(arranged);
    setDurationMonths(arranged.length > 0 ? String(arranged.length) : '');
  };

  const insertRowAt = (index: number) => {
    const blank: Installment = {
      month_number: index + 1,
      due_date: null,
      installment_amount: '',
      discount_amount: null,
      prize_amount: null,
    };
    const next = [...rows.slice(0, index), blank, ...rows.slice(index)];
    renumberAndSetRows(next);
  };

  const removeRowAt = (index: number) => {
    const next = rows.filter((_, i) => i !== index);
    renumberAndSetRows(next);
  };

  const downscaleImageForUpload = (file: File, maxDim = 800): Promise<File> =>
    new Promise((resolve) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h || Math.max(w, h) <= maxDim) {
          resolve(file);
          return;
        }
        const scale = maxDim / Math.max(w, h);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'schedule';
            resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          0.85,
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });

  // Detail view
  const [detail, setDetail] = useState<any>(null);
  const [assignMemberId, setAssignMemberId] = useState<string>('');

  // Photo import review
  const [importBatch, setImportBatch] = useState<any>(null);
  const [extractedFunds, setExtractedFunds] = useState<any[]>([]);
  const [activeFundIdx, setActiveFundIdx] = useState(0);
  const [savedFundIndices, setSavedFundIndices] = useState<number[]>([]);
  const [batchConfirmed, setBatchConfirmed] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>('');

  const load = () => {
    const q = search ? `?search=${encodeURIComponent(search)}` : '';
    apiFetch<ChitFund[]>(`/admin/funds${q}`, token).then(setFunds).catch((e) => setError(e.message));
    apiFetch<Member[]>('/admin/members?status=ACTIVE', token).then(setMembers).catch(() => {});
  };

  useEffect(() => {
    load();
  }, [token]);

  const openDetail = async (id: number) => {
    setError('');
    try {
      const d = await apiFetch<any>(`/admin/funds/${id}`, token);
      setDetail(d);
      setMode('detail');
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleCreateManual = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    setMsg('');
    setSaving(true);
    try {
      const cleanRows = rows
        .filter((r) => r.installment_amount !== '')
        .map((r) => ({
          month_number: Number(r.month_number),
          due_date: r.due_date || null,
          installment_amount: r.installment_amount,
          discount_amount: r.discount_amount || null,
          prize_amount: r.prize_amount || null,
        }));
      const effectiveDuration = Math.max(1, Number(durationMonths) || cleanRows.length || 1);
      const created = await apiFetch<ChitFund>('/admin/funds', token, {
        method: 'POST',
        body: JSON.stringify({
          fund_code: fundCode,
          name,
          total_value: totalValue,
          member_limit: effectiveDuration,
          duration_months: effectiveDuration,
          start_date: startDate,
          status,
          description: description || null,
          installments: cleanRows,
        }),
      });
      setFunds((prev) => [created, ...prev]);
      setMsg('Chit fund created.');
      setMode('list');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const applyExtractedFund = (fundObj: any) => {
    const extractedRows = Array.isArray(fundObj?.installments) ? fundObj.installments : [];
    const mappedRows: Installment[] = extractedRows.map((r: any) => ({
      month_number: r.month_number,
      due_date: r.due_date ?? null,
      installment_amount: String(r.installment_amount ?? ''),
      discount_amount: r.discount_amount ? String(r.discount_amount) : null,
      prize_amount: r.prize_amount ? String(r.prize_amount) : null,
    }));
    setFundCode(fundObj?.fund_code ?? '');
    setName(fundObj?.name ?? '');
    setTotalValue(fundObj?.total_value ?? '');
    const detectedDuration = fundObj?.duration_months || (mappedRows.length > 0 ? mappedRows.length : '');
    setDurationMonths(detectedDuration ? String(detectedDuration) : '');
    setRows(mappedRows);
  };

  const switchExtractedFund = (nextIdx: number) => {
    if (nextIdx === activeFundIdx) return;
    const updated = [...extractedFunds];
    updated[activeFundIdx] = {
      ...updated[activeFundIdx],
      fund_code: fundCode,
      name,
      total_value: totalValue,
      duration_months: Number(durationMonths) || rows.length || null,
      installments: rows,
    };
    setExtractedFunds(updated);
    setActiveFundIdx(nextIdx);
    applyExtractedFund(updated[nextIdx]);
  };

  const handleUploadSchedulePhoto = async (file: File) => {
    setError('');
    setMsg('');
    setImportBatch(null);
    setExtractedFunds([]);
    setActiveFundIdx(0);
    setSavedFundIndices([]);
    setBatchConfirmed(false);
    setPreviewUrl('');
    resetFundForm([]);
    setUploadingPhoto(true);
    try {
      const optimized = await downscaleImageForUpload(file, 800);
      const fd = new FormData();
      fd.append('file', optimized);
      const batch = await apiFetch<any>('/admin/imports/fund-schedule', token, {
        method: 'POST',
        body: fd,
      });
      setImportBatch(batch);
      const url = await fetchPrivateImageUrl(batch.source_document_id, token);
      setPreviewUrl(url);
      const ex = batch.extracted_data || {};
      const fundList = Array.isArray(ex.funds) && ex.funds.length > 0 ? ex.funds : [ex];
      setExtractedFunds(fundList);
      setActiveFundIdx(0);
      applyExtractedFund(fundList[0]);
    } catch (err: any) {
      setError(err.message || 'Failed to upload or scan schedule photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleConfirmScheduleImport = async (e: FormEvent) => {
    e.preventDefault();
    if (!importBatch) return;
    setError('');
    setMsg('');
    try {
      const effectiveDuration = Math.max(1, Number(durationMonths) || rows.length || 1);
      const payload = {
        fund_code: fundCode,
        name,
        total_value: totalValue,
        member_limit: effectiveDuration,
        duration_months: effectiveDuration,
        start_date: startDate,
        status: 'ACTIVE',
        installments: rows.map((r) => ({
          month_number: Number(r.month_number),
          due_date: r.due_date || null,
          installment_amount: r.installment_amount,
          discount_amount: r.discount_amount || null,
          prize_amount: r.prize_amount || null,
        })),
      };
      if (!batchConfirmed) {
        await apiFetch(`/admin/imports/${importBatch.id}/confirm-schedule`, token, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setBatchConfirmed(true);
      } else {
        await apiFetch('/admin/funds', token, {
          method: 'POST',
          body: JSON.stringify({ ...payload, description: null }),
        });
      }

      const nextSaved = savedFundIndices.includes(activeFundIdx)
        ? savedFundIndices
        : [...savedFundIndices, activeFundIdx];
      setSavedFundIndices(nextSaved);
      load();

      if (extractedFunds.length > 1 && nextSaved.length < extractedFunds.length) {
        const nextUnsaved = extractedFunds.findIndex((_, i) => !nextSaved.includes(i));
        setMsg(`Saved ${fundCode}. Now review & save the next fund.`);
        if (nextUnsaved !== -1) {
          switchExtractedFund(nextUnsaved);
        }
        return;
      }

      setMsg(extractedFunds.length > 1 ? 'All funds from schedule photo created.' : 'Schedule confirmed and fund created.');
      setImportBatch(null);
      setExtractedFunds([]);
      setMode('list');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const assignMember = async () => {
    if (!detail || !assignMemberId) return;
    setError('');
    try {
      await apiFetch(`/admin/funds/${detail.fund.id}/members`, token, {
        method: 'POST',
        body: JSON.stringify({ member_id: Number(assignMemberId) }),
      });
      setAssignMemberId('');
      openDetail(detail.fund.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const removeMember = async (memberId: number) => {
    if (!detail) return;
    if (!window.confirm('Remove this member assignment? Historical payments will be preserved.')) return;
    try {
      await apiFetch(`/admin/funds/${detail.fund.id}/members/${memberId}`, token, { method: 'DELETE' });
      openDetail(detail.fund.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const archiveFund = async (fundId: number) => {
    if (!window.confirm('Archive this chit fund?')) return;
    setError('');
    setMsg('');
    try {
      const updated = await apiFetch<ChitFund>(`/admin/funds/${fundId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ARCHIVED' }),
      });
      setFunds((prev) => prev.map((f) => (f.id === fundId ? updated : f)));
      setDetail((prev: any) => (prev && prev.fund?.id === fundId ? { ...prev, fund: updated } : prev));
      setMsg(`Chit fund '${updated.fund_code}' archived.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const deleteFund = async (fundId: number, fundCode: string) => {
    setError('');
    setMsg('');
    if (!window.confirm(`Delete chit fund ${fundCode}? This removes its schedule and member assignments.`)) return;
    try {
      await apiFetch(`/admin/funds/${fundId}`, token, { method: 'DELETE' });
      setFunds((prev) => prev.filter((f) => f.id !== fundId));
      setMsg(`Chit fund '${fundCode}' deleted.`);
      if (mode === 'detail') setMode('list');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="row-between" style={{ marginBottom: 16 }}>
        <div className="row-gap">
          <button className={`btn ${mode === 'list' ? 'btn-primary' : ''}`} onClick={() => setMode('list')}>
            All Funds
          </button>
          <button
            className={`btn ${mode === 'create' ? 'btn-primary' : ''}`}
            onClick={() => {
              resetFundForm([]);
              setMode('create');
            }}
          >
            + Manual Fund
          </button>
          <button
            className={`btn ${mode === 'photo' ? 'btn-primary' : ''}`}
            onClick={() => {
              setImportBatch(null);
              setPreviewUrl('');
              resetFundForm([]);
              setMode('photo');
            }}
          >
            Create from Schedule Photo
          </button>
        </div>
        {mode === 'list' && (
          <div className="row-gap">
            <input
              placeholder="Search fund name or code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 220 }}
            />
            <button className="btn" onClick={load}>Search</button>
          </div>
        )}
      </div>

      {mode === 'list' && (
        <div className="card">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Fund Name</th>
                <th className="num">Total Value</th>
                <th className="num">Members</th>
                <th className="num">Duration</th>
                <th>Start Date</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {funds.map((f) => (
                <tr key={f.id}>
                  <td>{f.fund_code}</td>
                  <td>{f.name}</td>
                  <td className="num">{formatINR(f.total_value)}</td>
                  <td className="num">{f.assigned_member_count}</td>
                  <td className="num">{f.duration_months} mo</td>
                  <td>{f.start_date}</td>
                  <td><span className="badge badge-blue">{f.status}</span></td>
                  <td className="row-gap">
                    <button className="btn" onClick={() => openDetail(f.id)}>Open</button>
                    <button className="btn btn-danger" onClick={() => deleteFund(f.id, f.fund_code)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {mode === 'create' && (
        <div className="card">
          <h3>Create Chit Fund Manually</h3>
          <form onSubmit={handleCreateManual}>
            <div className="form-grid">
              <div><label>Fund Code *</label><input value={fundCode} onChange={(e) => setFundCode(e.target.value)} required /></div>
              <div><label>Fund Name *</label><input value={name} onChange={(e) => setName(e.target.value)} required /></div>
              <div><label>Total Chit Value (₹) *</label><input type="number" step="0.01" value={totalValue} onChange={(e) => setTotalValue(e.target.value)} required /></div>
              <div><label>Duration (Months) *</label><input type="number" value={durationMonths} onChange={(e) => setDurationMonths(e.target.value)} required /></div>
              <div><label>Start Date *</label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required /></div>
              <div>
                <label>Status</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as any)}>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="DRAFT">DRAFT</option>
                </select>
              </div>
              <div><label>Description</label><input value={description} onChange={(e) => setDescription(e.target.value)} /></div>
            </div>

            <div className="row-between" style={{ marginTop: 10 }}>
              <h4 style={{ margin: 0 }}>Monthly Schedule Rows (தவணை அட்டவணை)</h4>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const n = Math.max(1, Math.min(240, Number(durationMonths) || 1));
                  setRows(
                    Array.from({ length: n }, (_, i) => ({
                      month_number: i + 1,
                      due_date: rows[i]?.due_date ?? null,
                      installment_amount: rows[i]?.installment_amount ?? '',
                      discount_amount: rows[i]?.discount_amount ?? null,
                      prize_amount: rows[i]?.prize_amount ?? null,
                    })),
                  );
                }}
              >
                Generate {Number(durationMonths) || 1} Rows
              </button>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Month (தவணை எண்)</th>
                  <th>Installment (தவணை தொகை ₹)</th>
                  <th>Discount / Kasar (கசர் ₹)</th>
                  <th>Prize / Payout (பட்டுவாடா ₹)</th>
                  <th>Due Date</th>
                  <th>Row Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={idx}>
                    <td><input type="number" value={r.month_number} onChange={(e) => {
                      const copy = [...rows];
                      copy[idx].month_number = Number(e.target.value);
                      setRows(copy);
                    }} /></td>
                    <td><input type="number" step="0.01" value={r.installment_amount} onChange={(e) => {
                      const copy = [...rows];
                      copy[idx].installment_amount = e.target.value;
                      setRows(copy);
                    }} /></td>
                    <td><input type="number" step="0.01" value={r.discount_amount ?? ''} onChange={(e) => {
                      const copy = [...rows];
                      copy[idx].discount_amount = e.target.value || null;
                      setRows(copy);
                    }} /></td>
                    <td><input type="number" step="0.01" value={r.prize_amount ?? ''} onChange={(e) => {
                      const copy = [...rows];
                      copy[idx].prize_amount = e.target.value || null;
                      setRows(copy);
                    }} /></td>
                    <td><input type="date" value={r.due_date ?? ''} onChange={(e) => {
                      const copy = [...rows];
                      copy[idx].due_date = e.target.value || null;
                      setRows(copy);
                    }} /></td>
                    <td className="row-gap">
                      <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => insertRowAt(idx)} title="Insert row above">+ Above</button>
                      <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => insertRowAt(idx + 1)} title="Insert row below">+ Below</button>
                      <button type="button" className="btn btn-danger" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => removeRowAt(idx)} title="Remove row">×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row-gap" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn"
                onClick={() => setRows([...rows, { month_number: rows.length + 1, due_date: null, installment_amount: '', discount_amount: null, prize_amount: null }])}
              >
                + Add Month Row
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Chit Fund'}
              </button>
            </div>
          </form>
        </div>
      )}

      {mode === 'photo' && (
        <div className="card">
          <h3>Create Fund from Printed Schedule Photograph</h3>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            OCR output is never saved automatically. Review every extracted row beside the original photo and confirm explicitly.
          </p>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={uploadingPhoto}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) handleUploadSchedulePhoto(f);
            }}
            style={{ maxWidth: 340, marginBottom: 16 }}
          />
          {uploadingPhoto && (
            <div className="alert alert-warn" style={{ marginBottom: 12 }}>
              Uploading & scanning schedule photo... please wait.
            </div>
          )}

          {importBatch && (
            <div className="split-review">
              <div>
                <h4>Original Schedule Image</h4>
                {previewUrl && <img className="doc-preview" src={previewUrl} alt="Schedule source" />}
                {(importBatch.extracted_data?.warnings ?? []).map((w: string, i: number) => (
                  <div key={i} className="alert alert-warn" style={{ marginTop: 10 }}>{w}</div>
                ))}
              </div>
              <form onSubmit={handleConfirmScheduleImport}>
                <h4>Verify & Confirm Fund Details</h4>
                {extractedFunds.length > 1 && (
                  <div className="row-gap" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
                    {extractedFunds.map((ef, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`btn ${activeFundIdx === idx ? 'btn-primary' : ''}`}
                        onClick={() => switchExtractedFund(idx)}
                      >
                        Fund {idx + 1}: {ef.fund_code || `Table ${idx + 1}`}
                        {savedFundIndices.includes(idx) ? ' ✓' : ''}
                      </button>
                    ))}
                  </div>
                )}
                {funds.some(
                  (f) =>
                    f.fund_code.toUpperCase() === fundCode.trim().toUpperCase() ||
                    f.name.toLowerCase() === name.trim().toLowerCase(),
                ) && (
                  <div className="alert alert-error">
                    Duplicate fund detected: a chit fund with this Fund Code or Fund Name already exists. Duplicate funds are not allowed.
                  </div>
                )}
                <div className="form-grid">
                  <div><label>Fund Code *</label><input value={fundCode} onChange={(e) => setFundCode(e.target.value)} required /></div>
                  <div><label>Fund Name *</label><input value={name} onChange={(e) => setName(e.target.value)} required /></div>
                  <div><label>Total Value (₹) *</label><input type="number" step="0.01" value={totalValue} onChange={(e) => setTotalValue(e.target.value)} required /></div>
                  <div><label>Duration (Months) *</label><input type="number" value={durationMonths} onChange={(e) => setDurationMonths(e.target.value)} required /></div>
                  <div><label>Start Date *</label><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required /></div>
                </div>
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                    Month 1 payout (“பதிவிற்காக”) can be left blank.
                  </span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const n = Math.max(1, Math.min(240, Number(durationMonths) || 1));
                      setRows(
                        Array.from({ length: n }, (_, i) => ({
                          month_number: i + 1,
                          due_date: rows[i]?.due_date ?? null,
                          installment_amount: rows[i]?.installment_amount ?? '',
                          discount_amount: rows[i]?.discount_amount ?? null,
                          prize_amount: rows[i]?.prize_amount ?? null,
                        })),
                      );
                    }}
                  >
                    Generate {Number(durationMonths) || 1} Rows
                  </button>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>Month (தவணை எண்)</th>
                      <th>Installment (தவணை தொகை ₹)</th>
                      <th>Discount / Kasar (கசர் ₹)</th>
                      <th>Prize / Payout (பட்டுவாடா ₹)</th>
                      <th>Row Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, idx) => (
                      <tr key={idx}>
                        <td><input type="number" value={r.month_number} onChange={(e) => {
                          const c = [...rows]; c[idx].month_number = Number(e.target.value); setRows(c);
                        }} /></td>
                        <td><input type="number" step="0.01" value={r.installment_amount} required onChange={(e) => {
                          const c = [...rows]; c[idx].installment_amount = e.target.value; setRows(c);
                        }} /></td>
                        <td><input type="number" step="0.01" value={r.discount_amount ?? ''} onChange={(e) => {
                          const c = [...rows]; c[idx].discount_amount = e.target.value || null; setRows(c);
                        }} /></td>
                        <td><input type="number" step="0.01" value={r.prize_amount ?? ''} onChange={(e) => {
                          const c = [...rows]; c[idx].prize_amount = e.target.value || null; setRows(c);
                        }} /></td>
                        <td className="row-gap">
                          <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => insertRowAt(idx)} title="Insert row above">+ Above</button>
                          <button type="button" className="btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => insertRowAt(idx + 1)} title="Insert row below">+ Below</button>
                          <button type="button" className="btn btn-danger" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => removeRowAt(idx)} title="Remove row">×</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="row-gap" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setRows([...rows, { month_number: rows.length + 1, due_date: null, installment_amount: '', discount_amount: null, prize_amount: null }])}
                  >
                    + Add Row
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'Saving...' : 'Confirm & Save Fund'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {mode === 'detail' && detail && (
        <div>
          <div className="card">
            <div className="row-between">
              <div>
                <h2 style={{ margin: 0 }}>{detail.fund.fund_code} — {detail.fund.name}</h2>
                <p style={{ color: 'var(--muted)', margin: '4px 0 0' }}>
                  Total Value: {formatINR(detail.fund.total_value)} · Members: {detail.fund.assigned_member_count} · Collected: {formatINR(detail.total_collected)}
                </p>
              </div>
              <div className="row-gap">
                <span className="badge badge-blue">{detail.fund.status}</span>
                {detail.fund.status !== 'ARCHIVED' && (
                  <button className="btn" onClick={() => archiveFund(detail.fund.id)}>Archive</button>
                )}
                <button className="btn btn-danger" onClick={() => deleteFund(detail.fund.id, detail.fund.fund_code)}>
                  Delete
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Assigned Members</h3>
              <div className="row-gap">
                <select value={assignMemberId} onChange={(e) => setAssignMemberId(e.target.value)} style={{ width: 240 }}>
                  <option value="">Select member to assign...</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>{m.member_code} — {m.full_name}</option>
                  ))}
                </select>
                <button className="btn btn-primary" onClick={assignMember}>Assign</button>
              </div>
            </div>
            <table>
              <thead>
                <tr><th>Code</th><th>Name</th><th>Phone</th><th>Action</th></tr>
              </thead>
              <tbody>
                {detail.assigned_members.map((m: any) => (
                  <tr key={m.member_id}>
                    <td>{m.member_code}</td>
                    <td>{m.full_name}</td>
                    <td>{m.phone}</td>
                    <td><button className="btn" onClick={() => removeMember(m.member_id)}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h3>Installment Schedule</h3>
            <table>
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Due Date</th>
                  <th className="num">Installment</th>
                  <th className="num">Discount</th>
                  <th className="num">Prize</th>
                </tr>
              </thead>
              <tbody>
                {detail.installments.map((inst: any) => (
                  <tr key={inst.id}>
                    <td>Month {inst.month_number}</td>
                    <td>{inst.due_date ?? '—'}</td>
                    <td className="num">{formatINR(inst.installment_amount)}</td>
                    <td className="num">{formatINR(inst.discount_amount)}</td>
                    <td className="num">{formatINR(inst.prize_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}


import { FormEvent, useEffect, useState } from 'react';
import { apiFetch, suggestNextCode } from '../api';
import { ChitFund, Member, UserSummary } from '../types';

export function MembersPage({ token }: { token: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [funds, setFunds] = useState<ChitFund[]>([]);
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  // Add / Edit Member Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [selectedFundIds, setSelectedFundIds] = useState<number[]>([]);
  const [memberUsername, setMemberUsername] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [showMemberPassword, setShowMemberPassword] = useState(true);

  // Login provisioning / reset password modal
  const [loginTarget, setLoginTarget] = useState<Member | null>(null);
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(true);
  const [sessionPasswords, setSessionPasswords] = useState<Record<number, string>>({});
  const [revealedRows, setRevealedRows] = useState<Record<number, boolean>>({});

  const load = () => {
    const q = search ? `?search=${encodeURIComponent(search)}` : '';
    apiFetch<Member[]>(`/admin/members${q}`, token)
      .then(setMembers)
      .catch((e) => setError(e.message));
    apiFetch<ChitFund[]>('/admin/funds', token)
      .then(setFunds)
      .catch(() => {});
    apiFetch<UserSummary[]>('/admin/users', token)
      .then(setUsers)
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [token]);

  const openAddModal = () => {
    setError('');
    setEditingMember(null);
    setCode(suggestNextCode(members.map((m) => m.member_code), 'MEM'));
    setName('');
    setPhone('');
    setAddress('');
    setSelectedFundIds([]);
    setMemberUsername('');
    setMemberPassword('');
    setModalOpen(true);
  };

  const openEditModal = (m: Member) => {
    setError('');
    setEditingMember(m);
    setCode(m.member_code);
    setName(m.full_name);
    setPhone(m.phone);
    setAddress(m.address ?? '');
    setSelectedFundIds((m.assigned_funds ?? []).map((f) => f.fund_id));
    setMemberUsername(m.username ?? '');
    setMemberPassword(m.password ?? sessionPasswords[m.id] ?? '');
    setModalOpen(true);
  };

  const toggleFundSelection = (fundId: number) => {
    setSelectedFundIds((prev) =>
      prev.includes(fundId) ? prev.filter((id) => id !== fundId) : [...prev, fundId],
    );
  };

  const handleSaveMember = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    setMsg('');
    if (!/^\d{10}$/.test(phone)) {
      setError('Mobile number must be exactly 10 digits.');
      return;
    }
    setSaving(true);
    try {
      if (editingMember) {
        const updated = await apiFetch<Member>(`/admin/members/${editingMember.id}`, token, {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: name,
            phone,
            address: address || null,
            fund_ids: selectedFundIds,
            username: memberUsername.trim() || null,
            password: memberPassword || null,
          }),
        });
        const nextPwd = updated.password ?? (memberPassword || sessionPasswords[updated.id] || null);
        setMembers((prev) => prev.map((x) => (x.id === updated.id ? { ...updated, password: nextPwd } : x)));
        if (nextPwd) {
          setSessionPasswords((prev) => ({ ...prev, [updated.id]: nextPwd }));
          setRevealedRows((prev) => ({ ...prev, [updated.id]: true }));
        }
        setMsg(
          memberPassword
            ? `Member '${name}' updated. Username: ${memberUsername.trim().toLowerCase()} | Password: ${memberPassword}`
            : `Member '${name}' updated.`,
        );
      } else {
        const created = await apiFetch<Member>('/admin/members', token, {
          method: 'POST',
          body: JSON.stringify({
            member_code: code,
            full_name: name,
            phone,
            address: address || null,
            fund_ids: selectedFundIds,
            username: memberUsername.trim() || null,
            password: memberPassword || null,
          }),
        });
        const nextPwd = created.password ?? (memberPassword || null);
        setMembers((prev) => [{ ...created, password: nextPwd }, ...prev]);
        if (nextPwd) {
          setSessionPasswords((prev) => ({ ...prev, [created.id]: nextPwd }));
          setRevealedRows((prev) => ({ ...prev, [created.id]: true }));
        }
        setMsg(
          memberUsername.trim()
            ? `Member '${name}' added. Login created — Username: ${memberUsername.trim().toLowerCase()} | Password: ${memberPassword}`
            : `Member '${name}' added.`,
        );
      }
      setModalOpen(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMember = async (m: Member) => {
    setError('');
    setMsg('');
    if (!window.confirm(`Delete member ${m.member_code} — ${m.full_name}?`)) return;
    try {
      await apiFetch(`/admin/members/${m.id}`, token, { method: 'DELETE' });
      setMembers((prev) => prev.filter((x) => x.id !== m.id));
      setMsg(`Member '${m.full_name}' deleted.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (m: Member) => {
    setError('');
    const next = m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (!window.confirm(`Change ${m.full_name} status to ${next}?`)) return;
    try {
      const updated = await apiFetch<Member>(`/admin/members/${m.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      setMembers((prev) => prev.map((x) => (x.id === m.id ? updated : x)));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openResetPasswordModal = (m: Member) => {
    const linked = users.find((u) => u.member_id === m.id);
    setLoginTarget(m);
    setResetUserId(linked ? linked.id : null);
    setNewUsername(m.username ?? '');
    setNewPassword('');
  };

  const handleProvisionOrResetLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginTarget) return;
    setError('');
    setMsg('');
    try {
      if (resetUserId !== null) {
        await apiFetch(`/admin/users/${resetUserId}/reset-password`, token, {
          method: 'POST',
          body: JSON.stringify({ new_password: newPassword }),
        });
        setSessionPasswords((prev) => ({ ...prev, [loginTarget.id]: newPassword }));
        setRevealedRows((prev) => ({ ...prev, [loginTarget.id]: true }));
        setMsg(`Password updated for ${loginTarget.username} — New Password: ${newPassword}`);
      } else {
        await apiFetch('/admin/users', token, {
          method: 'POST',
          body: JSON.stringify({
            username: newUsername,
            password: newPassword,
            role: 'MEMBER',
            member_id: loginTarget.id,
          }),
        });
        setSessionPasswords((prev) => ({ ...prev, [loginTarget.id]: newPassword }));
        setRevealedRows((prev) => ({ ...prev, [loginTarget.id]: true }));
        setMsg(`Login created — Username: ${newUsername.trim().toLowerCase()} | Password: ${newPassword}`);
      }
      setLoginTarget(null);
      setResetUserId(null);
      setNewUsername('');
      setNewPassword('');
      load();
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

      <div className="card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div className="row-gap">
            <h3 style={{ margin: 0 }}>Members</h3>
            <button className="btn btn-primary" onClick={openAddModal}>+ Add Member</button>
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
              <th>Fund Codes</th>
              <th>Username</th>
              <th>Password</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  No members registered yet. Click "+ Add Member" to add one.
                </td>
              </tr>
            ) : (
              members.map((m) => (
                <tr key={m.id}>
                  <td>{m.member_code}</td>
                  <td>{m.full_name}</td>
                  <td>{m.phone}</td>
                  <td>
                    {(m.assigned_funds ?? []).length === 0 ? (
                      <span style={{ color: 'var(--muted)' }}>None</span>
                    ) : (
                      <div className="row-gap">
                        {(m.assigned_funds ?? []).map((f) => (
                          <span key={f.fund_id} className="badge badge-blue">{f.fund_code}</span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>{m.username ?? <span style={{ color: 'var(--muted)' }}>Not linked</span>}</td>
                  <td>
                    {m.username ? (
                      (m.password || sessionPasswords[m.id]) ? (
                        <div className="row-gap">
                          <span style={{ fontFamily: 'monospace' }}>
                            {revealedRows[m.id] ? (m.password || sessionPasswords[m.id]) : '••••••••'}
                          </span>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '3px 8px', fontSize: 11 }}
                            onClick={() =>
                              setRevealedRows((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                            }
                          >
                            {revealedRows[m.id] ? 'Hide' : 'Show'}
                          </button>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--muted)' }}>
                          Not set (Edit to set)
                        </span>
                      )
                    ) : (
                      <span style={{ color: 'var(--muted)' }}>Not set</span>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${m.status === 'ACTIVE' ? 'badge-green' : 'badge-red'}`}>
                      {m.status}
                    </span>
                  </td>
                  <td className="row-gap">
                    <button className="btn" onClick={() => openEditModal(m)}>Edit</button>
                    <button className="btn btn-danger" onClick={() => handleDeleteMember(m)}>Delete</button>
                    <button className="btn" onClick={() => openResetPasswordModal(m)}>
                      {m.username ? 'Reset Password' : 'Create Login'}
                    </button>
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
                {editingMember ? `Edit Member — ${editingMember.member_code}` : 'Add New Member'}
              </h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleSaveMember}>
              <div className="form-grid">
                <div>
                  <label>Member Code *</label>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="MEM001"
                    disabled={Boolean(editingMember)}
                    required
                  />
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
                  <label>Login Username {editingMember ? '' : '*'}</label>
                  <input
                    value={memberUsername}
                    onChange={(e) => setMemberUsername(e.target.value)}
                    placeholder="e.g. gokul"
                    minLength={3}
                    required={!editingMember}
                  />
                </div>
                <div>
                  <label>
                    {editingMember ? 'New Password (blank = keep current)' : 'Login Password (min 5 chars) *'}
                  </label>
                  <div className="row-gap" style={{ flexWrap: 'nowrap' }}>
                    <input
                      type={showMemberPassword ? 'text' : 'password'}
                      value={memberPassword}
                      onChange={(e) => setMemberPassword(e.target.value)}
                      placeholder="e.g. 12345"
                      minLength={editingMember && !memberPassword ? undefined : 5}
                      required={!editingMember}
                    />
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setShowMemberPassword((v) => !v)}
                    >
                      {showMemberPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label>Choose Fund Code(s) — Single or Multiple</label>
                <div className="fund-check-grid">
                  {funds.filter((f) => f.status !== 'ARCHIVED').map((f) => (
                    <label key={f.id} className="fund-check-item">
                      <input
                        type="checkbox"
                        checked={selectedFundIds.includes(f.id)}
                        onChange={() => toggleFundSelection(f.id)}
                      />
                      <span>
                        {f.fund_code} ({f.assigned_member_count})
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" type="button" onClick={() => setModalOpen(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit" disabled={saving}>
                  {saving ? 'Saving...' : editingMember ? 'Save Changes' : 'Add Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {loginTarget && (
        <div className="modal-backdrop" onClick={() => setLoginTarget(null)}>
          <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>
              {resetUserId !== null
                ? `Reset Password for ${loginTarget.full_name}`
                : `Create Mobile Login for ${loginTarget.full_name}`}
            </h3>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleProvisionOrResetLogin}>
              <div style={{ marginBottom: 12 }}>
                <label>Username *</label>
                <input
                  placeholder="Username"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  disabled={resetUserId !== null}
                  required
                />
              </div>
              <div style={{ marginBottom: 16 }}>
                <label>{resetUserId !== null ? 'New Password (min 5 chars) *' : 'Initial Password (min 5 chars) *'}</label>
                <div className="row-gap" style={{ flexWrap: 'nowrap' }}>
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    placeholder="Password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={5}
                    required
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowResetPassword((v) => !v)}
                  >
                    {showResetPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" type="button" onClick={() => setLoginTarget(null)}>Cancel</button>
                <button className="btn btn-primary" type="submit">
                  {resetUserId !== null ? 'Update Password' : 'Create Login'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

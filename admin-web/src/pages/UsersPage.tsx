import { FormEvent, useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { apiFetch } from '../api';
import { UserSummary } from '../types';

export const AVAILABLE_ADMIN_PAGES: Array<{ key: string; label: string; group: string }> = [
  { key: 'dashboard', label: 'Chit Dashboard', group: 'Chit' },
  { key: 'funds', label: 'Chit Funds', group: 'Chit' },
  { key: 'members', label: 'Chit Members', group: 'Chit' },
  { key: 'payments', label: 'Chit Payments', group: 'Chit' },
  { key: 'pre_deposits', label: 'Chit Pre-Deposits', group: 'Chit' },
  { key: 'reports', label: 'Reports & Backups', group: 'Chit' },
  { key: 'collection_dashboard', label: 'Collection Dashboard', group: 'Collection' },
  { key: 'collection_members', label: 'Collection Members', group: 'Collection' },
  { key: 'collection_plans', label: 'Collection Plans & Cash Given', group: 'Collection' },
  { key: 'collection_payments', label: 'Collection Payments', group: 'Collection' },
  { key: 'users', label: 'Users & Permissions', group: 'Admin' },
];

const PAGE_LABEL_MAP = Object.fromEntries(AVAILABLE_ADMIN_PAGES.map((p) => [p.key, p.label]));

export function UsersPage({ token, currentUser }: { token: string; currentUser: UserSummary }) {
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserSummary | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [allowedPages, setAllowedPages] = useState<string[]>(['payments', 'collection_payments']);
  const [visiblePasswords, setVisiblePasswords] = useState<Record<number, boolean>>({});

  const load = () => {
    apiFetch<UserSummary[]>('/admin/users?role=ADMIN', token)
      .then(setUsers)
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    load();
  }, [token]);

  const openCreate = () => {
    setError('');
    setMsg('');
    setEditingUser(null);
    setFullName('');
    setUsername('');
    setPhone('');
    setPassword('');
    setShowPwd(false);
    setAllowedPages(['payments', 'collection_payments']);
    setModalOpen(true);
  };

  const openEdit = (u: UserSummary) => {
    setError('');
    setMsg('');
    setEditingUser(u);
    const isSuper = u.allowed_pages === null || u.allowed_pages === undefined;
    setFullName(u.full_name ?? (isSuper ? 'Admin' : ''));
    setUsername(u.username);
    setPhone(u.phone ?? '');
    setPassword(u.password ?? (isSuper ? '12345' : ''));
    setShowPwd(false);
    setAllowedPages(u.allowed_pages ?? AVAILABLE_ADMIN_PAGES.map((p) => p.key));
    setModalOpen(true);
  };

  const togglePage = (key: string) => {
    setAllowedPages((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    setMsg('');

    const cleanName = fullName.trim();
    const cleanUsername = username.trim().toLowerCase();
    const cleanPhone = phone.replace(/\D/g, '');
    const isEditingSuper = Boolean(editingUser && (editingUser.allowed_pages === null || editingUser.allowed_pages === undefined));

    if (!isEditingSuper) {
      if (!cleanName) {
        setError('Name is required.');
        return;
      }
      if (!cleanUsername || cleanUsername.length < 3) {
        setError('Username must be at least 3 characters.');
        return;
      }
      if (!editingUser && (!password || password.length < 5)) {
        setError('Password must be at least 5 characters.');
        return;
      }
      if (editingUser && password && password.length < 5) {
        setError('Password must be at least 5 characters.');
        return;
      }
      if (allowedPages.length === 0) {
        setError('Select at least one page this user can access.');
        return;
      }
    }
    if (cleanPhone && cleanPhone.length !== 10) {
      setError('Phone number must be exactly 10 digits (or leave blank).');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        const updated = await apiFetch<UserSummary>(`/admin/users/${editingUser.id}`, token, {
          method: 'PUT',
          body: JSON.stringify(
            isEditingSuper
              ? { phone: cleanPhone || null }
              : {
                  full_name: cleanName,
                  username: cleanUsername,
                  phone: cleanPhone || null,
                  password: password.trim() ? password : null,
                  allowed_pages: allowedPages,
                },
          ),
        });
        setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
        setMsg(`User "${updated.full_name || updated.username}" updated.`);
      } else {
        const created = await apiFetch<UserSummary>('/admin/users', token, {
          method: 'POST',
          body: JSON.stringify({
            full_name: cleanName,
            username: cleanUsername,
            phone: cleanPhone || null,
            password,
            role: 'ADMIN',
            allowed_pages: allowedPages,
          }),
        });
        setUsers((prev) => [...prev, created]);
        setMsg(`User "${created.full_name || created.username}" created.`);
      }
      setModalOpen(false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: UserSummary) => {
    setError('');
    setMsg('');
    try {
      const updated = await apiFetch<UserSummary>(`/admin/users/${u.id}/toggle-active`, token, {
        method: 'POST',
      });
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? { ...x, is_active: updated.is_active } : x)));
      setMsg(`User "${u.username}" ${updated.is_active ? 'activated' : 'deactivated'}.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (u: UserSummary) => {
    if (!window.confirm(`Delete user "${u.full_name || u.username}" (${u.username})?`)) return;
    setError('');
    setMsg('');
    try {
      await apiFetch(`/admin/users/${u.id}`, token, { method: 'DELETE' });
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      setMsg(`User "${u.username}" deleted.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div>
      {!modalOpen && error && <div className="alert alert-error">{error}</div>}
      {msg && <div className="alert alert-info">{msg}</div>}

      <div className="row-between" style={{ marginBottom: 16 }}>
        <h3 style={{ margin: 0 }}>Staff & Admin Users ({users.length})</h3>
        <button className="btn btn-primary" onClick={openCreate}>+ Add User</button>
      </div>

      <div className="card">
        <table className="desktop-only-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Phone Number</th>
              <th>Password</th>
              <th>Allowed Pages</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isSuper = u.allowed_pages === null || u.allowed_pages === undefined;
              const isVis = !!visiblePasswords[u.id];
              return (
                <tr key={u.id}>
                  <td><strong>{u.full_name || (isSuper ? 'Admin' : u.username)}</strong></td>
                  <td><code>{u.username}</code></td>
                  <td>{u.phone ? u.phone : <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                  <td>
                    {u.password || isSuper ? (
                      <div className="row-gap">
                        <span style={{ fontFamily: 'monospace' }}>{isVis ? (u.password || '12345') : '••••••'}</span>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '2px 6px' }}
                          onClick={() => setVisiblePasswords((p) => ({ ...p, [u.id]: !p[u.id] }))}
                        >
                          {isVis ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                      </div>
                    ) : (
                      <span style={{ color: 'var(--muted)', fontSize: 12 }}>Hashed</span>
                    )}
                  </td>
                  <td>
                    {isSuper ? (
                      <span className="badge badge-active">All Pages (Super Admin)</span>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {u.allowed_pages!.map((k) => (
                          <span key={k} className="badge badge-draft" style={{ fontSize: 11 }}>
                            {PAGE_LABEL_MAP[k] || k}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${u.is_active ? 'badge-active' : 'badge-inactive'}`}>
                      {u.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                  <td className="row-gap">
                    <button className="btn" onClick={() => openEdit(u)}>Edit</button>
                    {u.id !== currentUser.id && (
                      <>
                        <button className="btn" onClick={() => handleToggleActive(u)}>
                          {u.is_active ? 'Deactivate' : 'Activate'}
                        </button>
                        {!isSuper && (
                          <button className="btn btn-danger" onClick={() => handleDelete(u)}>Delete</button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="mobile-only-cards">
          {users.map((u) => {
            const isSuper = u.allowed_pages === null || u.allowed_pages === undefined;
            const isVis = !!visiblePasswords[u.id];
            return (
              <div key={u.id} className="mobile-list-card">
                <div className="mobile-list-top">
                  <span className="mobile-list-title">{u.full_name || (isSuper ? 'Admin' : u.username)} ({u.username})</span>
                  <span className={`badge ${u.is_active ? 'badge-active' : 'badge-inactive'}`}>
                    {u.is_active ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </div>
                <div className="mobile-list-meta" style={{ marginBottom: 6 }}>
                  <span>Phone: {u.phone || '—'}</span>
                  <span>
                    Pwd: {u.password || isSuper ? (isVis ? (u.password || '12345') : '••••••') : 'Hashed'}
                    {(u.password || isSuper) && (
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '1px 6px', marginLeft: 6 }}
                        onClick={() => setVisiblePasswords((p) => ({ ...p, [u.id]: !p[u.id] }))}
                      >
                        {isVis ? 'Hide' : 'Show'}
                      </button>
                    )}
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                  {isSuper ? (
                    <span className="badge badge-active">All Pages (Super Admin)</span>
                  ) : (
                    u.allowed_pages!.map((k) => (
                      <span key={k} className="badge badge-draft" style={{ fontSize: 11 }}>
                        {PAGE_LABEL_MAP[k] || k}
                      </span>
                    ))
                  )}
                </div>
                <div className="row-gap">
                  <button className="btn" onClick={() => openEdit(u)}>Edit</button>
                  {u.id !== currentUser.id && (
                    <>
                      <button className="btn" onClick={() => handleToggleActive(u)}>
                        {u.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                      {!isSuper && (
                        <button className="btn btn-danger" onClick={() => handleDelete(u)}>Delete</button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>{editingUser ? `Edit User (${editingUser.username})` : 'Add User'}</h3>
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>Close</button>
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <form onSubmit={handleSubmit}>
              {editingUser && (editingUser.allowed_pages === null || editingUser.allowed_pages === undefined) && (
                <div className="alert alert-info" style={{ marginBottom: 12 }}>
                  Admin Name, Username & Password cannot be changed. You can update the Admin Phone Number below for WhatsApp receipts.
                </div>
              )}
              <div className="form-grid">
                <div>
                  <label>Name *</label>
                  <input
                    placeholder="Receiver / Staff Name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    readOnly={Boolean(editingUser && (editingUser.allowed_pages === null || editingUser.allowed_pages === undefined))}
                    required
                  />
                </div>
                <div>
                  <label>Username *</label>
                  <input
                    placeholder="Unique login username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    readOnly={Boolean(editingUser && (editingUser.allowed_pages === null || editingUser.allowed_pages === undefined))}
                    required
                  />
                </div>
                <div>
                  <label>Phone Number (10 digits)</label>
                  <input
                    placeholder="10-digit WhatsApp number"
                    inputMode="numeric"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  />
                </div>
                <div>
                  <label>{editingUser ? 'Password (leave blank to keep)' : 'Password *'}</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPwd ? 'text' : 'password'}
                      placeholder="Min 5 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      readOnly={Boolean(editingUser && (editingUser.allowed_pages === null || editingUser.allowed_pages === undefined))}
                      required={!editingUser}
                      style={{ paddingRight: 38 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPwd((v) => !v)}
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--muted)',
                        padding: 4,
                      }}
                    >
                      {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>

              {(!editingUser || editingUser.allowed_pages !== null) && (
                <div style={{ marginTop: 12, marginBottom: 14 }}>
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <label style={{ margin: 0 }}>Pages User Can Access *</label>
                    <div className="row-gap">
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '2px 8px', fontSize: 12 }}
                        onClick={() => setAllowedPages(AVAILABLE_ADMIN_PAGES.map((p) => p.key))}
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '2px 8px', fontSize: 12 }}
                        onClick={() => setAllowedPages([])}
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                      gap: 8,
                      padding: 10,
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                      background: '#f8fafc',
                    }}
                  >
                    {AVAILABLE_ADMIN_PAGES.map((p) => (
                      <label
                        key={p.key}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          margin: 0,
                          cursor: 'pointer',
                          fontWeight: 500,
                          fontSize: 13,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={allowedPages.includes(p.key)}
                          onChange={() => togglePage(p.key)}
                          style={{ width: 'auto', margin: 0 }}
                        />
                        <span>{p.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="row-gap" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" type="button" onClick={() => setModalOpen(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit" disabled={saving}>
                  {saving ? 'Saving...' : editingUser ? 'Save Changes' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}


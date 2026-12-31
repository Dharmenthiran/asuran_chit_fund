import { FormEvent, useEffect, useState } from 'react';
import { BarChart3, CreditCard, Download, Eye, EyeOff, Landmark, LayoutDashboard, LogOut, Menu, RefreshCw, ShieldCheck, Users, Wallet, X } from 'lucide-react';
import { apiFetch, clearApiCache, isTokenExpiredOrInvalid } from './api';
import { DashboardPage } from './pages/DashboardPage';
import { FundsPage } from './pages/FundsPage';
import { MembersPage } from './pages/MembersPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { PreDepositsPage } from './pages/PreDepositsPage';
import { ReportsAndSettingsPage } from './pages/ReportsAndSettingsPage';
import { UsersPage } from './pages/UsersPage';
import {
  CollectionDashboardPage,
  CollectionMembersPage,
  CollectionPaymentsPage,
  CollectionPlansPage,
} from './pages/CollectionPages';
import { MemberDashboardPage, MemberPaymentsPage } from './pages/MemberPortalPages';
import { UserSummary } from './types';

type Page =
  | 'dashboard'
  | 'funds'
  | 'members'
  | 'payments'
  | 'pre_deposits'
  | 'reports'
  | 'collection_dashboard'
  | 'collection_members'
  | 'collection_plans'
  | 'collection_payments'
  | 'users'
  | 'member_dashboard'
  | 'member_payments';

function resolveInitialAdminPage(u: UserSummary): Page {
  if (u.role === 'MEMBER') return 'member_dashboard';
  if (!u.allowed_pages || u.allowed_pages.length === 0 || u.allowed_pages.includes('collection_dashboard')) {
    return 'collection_dashboard';
  }
  return u.allowed_pages[0] as Page;
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => {
    const saved = localStorage.getItem('cf_token');
    if (!saved || isTokenExpiredOrInvalid(saved)) {
      localStorage.removeItem('cf_token');
      localStorage.removeItem('cf_user');
      return null;
    }
    return saved;
  });
  const [user, setUser] = useState<UserSummary | null>(null);
  const [verifyingSession, setVerifyingSession] = useState<boolean>(() => {
    const saved = localStorage.getItem('cf_token');
    return Boolean(saved && !isTokenExpiredOrInvalid(saved));
  });
  const [page, setPage] = useState<Page>('collection_dashboard');
  const [menuOpen, setMenuOpen] = useState(false);

  const go = (next: Page) => {
    setPage(next);
    setMenuOpen(false);
  };

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginErr, setLoginErr] = useState('');

  useEffect(() => {
    const onUnauthorized = () => {
      localStorage.removeItem('cf_token');
      localStorage.removeItem('cf_user');
      clearApiCache();
      setToken(null);
      setUser(null);
      setVerifyingSession(false);
    };
    window.addEventListener('cf:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cf:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    if (!token) {
      setUser(null);
      setVerifyingSession(false);
      return;
    }
    if (user) {
      setVerifyingSession(false);
      return;
    }
    let cancelled = false;
    setVerifyingSession(true);
    apiFetch<UserSummary>('/auth/me', token)
      .then((verified) => {
        if (cancelled) return;
        setUser(verified);
        setPage(resolveInitialAdminPage(verified));
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem('cf_token');
        localStorage.removeItem('cf_user');
        clearApiCache();
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (!cancelled) setVerifyingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    try {
      const res = await apiFetch<{ access_token: string; user: UserSummary }>('/auth/login', null, {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      localStorage.setItem('cf_token', res.access_token);
      localStorage.removeItem('cf_user');
      setToken(res.access_token);
      setUser(res.user);
      setVerifyingSession(false);
      setPassword('');
      setPage(resolveInitialAdminPage(res.user));
    } catch (err: any) {
      setLoginErr(err.message);
    }
  };

  const handleLogout = async () => {
    try {
      if (token) await apiFetch('/auth/logout', token, { method: 'POST' });
    } catch {
      // ignore
    } finally {
      localStorage.removeItem('cf_token');
      localStorage.removeItem('cf_user');
      clearApiCache();
      setToken(null);
      setUser(null);
      setUsername('');
      setPassword('');
      setLoginErr('');
    }
  };

  if (verifyingSession) {
    return (
      <div className="login-wrap">
        <div className="login-box" style={{ textAlign: 'center' }}>
          <img src="/logo.png" alt="Asuran Chits Logo" className="login-logo" />
          <h2 style={{ marginTop: 0 }}>Asuran Chit Fund</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>Verifying session...</p>
        </div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <div className="login-wrap">
        <form className="login-box" onSubmit={handleLogin}>
          <img src="/logo.png" alt="Asuran Chits Logo" className="login-logo" />
          <h2 style={{ marginTop: 0, textAlign: 'center' }}>Asuran Chit Fund</h2>
          <p style={{ color: 'var(--muted)', fontSize: 13, textAlign: 'center' }}>Sign In (Admin or Member)</p>
          {loginErr && <div className="alert alert-error">{loginErr}</div>}
          <div style={{ marginBottom: 12 }}>
            <label>Username</label>
            <input value={username} onChange={(e) => setUsername(e.target.value)} required />
          </div>
          <div style={{ marginBottom: 16 }}>
            <label>Password</label>
            <div style={{ position: 'relative' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ paddingRight: 40 }}
                required
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((v) => !v)}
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
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} type="submit">
            Sign In
          </button>
        </form>
      </div>
    );
  }

  if (user.role === 'MEMBER') {
    const mPage = page === 'member_payments' ? 'member_payments' : 'member_dashboard';
    return (
      <div className="layout">
        <div className="mobile-header">
          <div className="row-gap">
            <img src="/logo.png" alt="Logo" className="mobile-brand-logo" />
            <strong>Asuran Chit Fund</strong>
          </div>
          <button className="menu-toggle" onClick={() => setMenuOpen((v) => !v)}>
            {menuOpen ? <X size={16} /> : <Menu size={16} />} Menu
          </button>
        </div>
        <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
          <div className="brand">
            <img src="/logo.png" alt="Logo" className="brand-logo" />
            <span>Asuran Chit Fund</span>
          </div>
          <div className="nav-section">Chit Member</div>
          <button
            className={`nav-btn ${mPage === 'member_dashboard' ? 'active' : ''}`}
            onClick={() => go('member_dashboard')}
          >
            <LayoutDashboard size={17} /> Dashboard
          </button>
          <button
            className={`nav-btn ${mPage === 'member_payments' ? 'active' : ''}`}
            onClick={() => go('member_payments')}
          >
            <CreditCard size={17} /> Payments
          </button>
          <div style={{ flex: 1 }} />
          <a
            href="https://drive.google.com/uc?export=download&id=17JuSkPkT0qp4KRKvsRuykeNuGwImmgfo"
            target="_blank"
            rel="noreferrer"
            className="nav-btn"
            style={{ textDecoration: 'none' }}
          >
            <Download size={17} /> Download App (.apk)
          </a>
          <button className="nav-btn" onClick={handleLogout}>
            <LogOut size={17} /> Logout ({user.username})
          </button>
        </aside>
        <main className="main">
          <div className="topbar">
            <h1>{mPage === 'member_dashboard' ? 'My Chit Dashboard' : 'My Payments & Export'}</h1>
            <button
              className="btn"
              onClick={() => {
                clearApiCache();
                window.location.reload();
              }}
              title="Refresh latest data & UI"
            >
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
          {mPage === 'member_dashboard' && <MemberDashboardPage token={token} />}
          {mPage === 'member_payments' && <MemberPaymentsPage token={token} memberName={user.username} />}
        </main>
      </div>
    );
  }

  const canAccess = (p: Page): boolean => {
    if (!user.allowed_pages) return true;
    return user.allowed_pages.includes(p);
  };

  const activePage: Page = canAccess(page) ? page : resolveInitialAdminPage(user);
  const showChitSection = ['dashboard', 'funds', 'members', 'payments', 'pre_deposits'].some((p) => canAccess(p as Page));
  const showCollectionSection = ['collection_dashboard', 'collection_members', 'collection_plans', 'collection_payments'].some((p) => canAccess(p as Page));
  const showAdminSection = ['users', 'reports'].some((p) => canAccess(p as Page));

  return (
    <div className="layout">
      <div className="mobile-header">
        <div className="row-gap">
          <img src="/logo.png" alt="Logo" className="mobile-brand-logo" />
          <strong>Asuran Chit Fund</strong>
        </div>
        <button className="menu-toggle" onClick={() => setMenuOpen((v) => !v)}>
          {menuOpen ? <X size={16} /> : <Menu size={16} />} Menu
        </button>
      </div>
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="brand">
          <img src="/logo.png" alt="Logo" className="brand-logo" />
          <span>Asuran Chit Fund</span>
        </div>
        {showCollectionSection && (
          <>
            <div className="nav-section">Collection</div>
            {canAccess('collection_dashboard') && (
              <button
                className={`nav-btn ${activePage === 'collection_dashboard' ? 'active' : ''}`}
                onClick={() => go('collection_dashboard')}
              >
                <LayoutDashboard size={17} /> Dashboard
              </button>
            )}
            {canAccess('collection_members') && (
              <button
                className={`nav-btn ${activePage === 'collection_members' ? 'active' : ''}`}
                onClick={() => go('collection_members')}
              >
                <Users size={17} /> Members
              </button>
            )}
            {canAccess('collection_plans') && (
              <button
                className={`nav-btn ${activePage === 'collection_plans' ? 'active' : ''}`}
                onClick={() => go('collection_plans')}
              >
                <Landmark size={17} /> Collection Plans
              </button>
            )}
            {canAccess('collection_payments') && (
              <button
                className={`nav-btn ${activePage === 'collection_payments' ? 'active' : ''}`}
                onClick={() => go('collection_payments')}
              >
                <CreditCard size={17} /> Payments
              </button>
            )}
          </>
        )}

        {showChitSection && (
          <>
            <div className="nav-section">Chit</div>
            {canAccess('dashboard') && (
              <button className={`nav-btn ${activePage === 'dashboard' ? 'active' : ''}`} onClick={() => go('dashboard')}>
                <LayoutDashboard size={17} /> Dashboard
              </button>
            )}
            {canAccess('funds') && (
              <button className={`nav-btn ${activePage === 'funds' ? 'active' : ''}`} onClick={() => go('funds')}>
                <Landmark size={17} /> Chit Funds
              </button>
            )}
            {canAccess('members') && (
              <button className={`nav-btn ${activePage === 'members' ? 'active' : ''}`} onClick={() => go('members')}>
                <Users size={17} /> Members
              </button>
            )}
            {canAccess('payments') && (
              <button className={`nav-btn ${activePage === 'payments' ? 'active' : ''}`} onClick={() => go('payments')}>
                <CreditCard size={17} /> Payments
              </button>
            )}
            {canAccess('pre_deposits') && (
              <button className={`nav-btn ${activePage === 'pre_deposits' ? 'active' : ''}`} onClick={() => go('pre_deposits')}>
                <Wallet size={17} /> Credits
              </button>
            )}
          </>
        )}

        {showAdminSection && (
          <>
            <div className="nav-section">Admin</div>
            {canAccess('users') && (
              <button
                className={`nav-btn ${activePage === 'users' ? 'active' : ''}`}
                onClick={() => go('users')}
              >
                <ShieldCheck size={17} /> Users & Permissions
              </button>
            )}
            {canAccess('reports') && (
              <button className={`nav-btn ${activePage === 'reports' ? 'active' : ''}`} onClick={() => go('reports')}>
                <BarChart3 size={17} /> Reports & Backups
              </button>
            )}
          </>
        )}

        <div style={{ flex: 1 }} />
        <a
          href="https://drive.google.com/uc?export=download&id=17JuSkPkT0qp4KRKvsRuykeNuGwImmgfo"
          target="_blank"
          rel="noreferrer"
          className="nav-btn"
          style={{ textDecoration: 'none' }}
        >
          <Download size={17} /> Download App (.apk)
        </a>
        <button className="nav-btn" onClick={handleLogout}>
          <LogOut size={17} /> Logout ({user.full_name || user.username})
        </button>
      </aside>
      <main className="main">
        <div className="topbar">
          <h1>
            {activePage === 'dashboard' && 'Chit — Admin Dashboard'}
            {activePage === 'funds' && 'Chit Funds & Schedules'}
            {activePage === 'members' && 'Members & Login Accounts'}
            {activePage === 'payments' && 'Payments & Ledger Imports'}
            {activePage === 'pre_deposits' && 'Chit — Fund Credits'}
            {activePage === 'reports' && 'Reports, Audit Logs & Backups'}
            {activePage === 'collection_dashboard' && 'Collection — Dashboard'}
            {activePage === 'collection_members' && 'Collection — Members'}
            {activePage === 'collection_plans' && 'Collection — Plans & Cash Given'}
            {activePage === 'collection_payments' && 'Collection — Payments'}
            {activePage === 'users' && 'Users & Page Permissions'}
          </h1>
          <button
            className="btn"
            onClick={() => {
              clearApiCache();
              window.location.reload();
            }}
            title="Refresh latest data & UI"
          >
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
        {activePage === 'dashboard' && <DashboardPage token={token} />}
        {activePage === 'funds' && <FundsPage token={token} />}
        {activePage === 'members' && <MembersPage token={token} />}
        {activePage === 'payments' && <PaymentsPage token={token} currentUser={user} />}
        {activePage === 'pre_deposits' && <PreDepositsPage token={token} currentUser={user} />}
        {activePage === 'reports' && <ReportsAndSettingsPage token={token} />}
        {activePage === 'collection_dashboard' && <CollectionDashboardPage token={token} />}
        {activePage === 'collection_members' && <CollectionMembersPage token={token} />}
        {activePage === 'collection_plans' && <CollectionPlansPage token={token} />}
        {activePage === 'collection_payments' && <CollectionPaymentsPage token={token} currentUser={user} />}
        {activePage === 'users' && <UsersPage token={token} currentUser={user} />}
      </main>
    </div>
  );
}


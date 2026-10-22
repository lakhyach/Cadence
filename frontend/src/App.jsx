import React, { useEffect, useState } from 'react';
import { Navigate, NavLink, Route, BrowserRouter, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import { ThemeToggle } from './ui';
import { LogoMark, IconDashboard, IconIntake, IconImaging, IconQueue, IconHistory, IconSettings, IconShield, IconLogout, IconMenu, IconClose } from './icons';

import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import NewConsultation from './pages/NewConsultation';
import ConsultationDetail from './pages/ConsultationDetail';
import Imaging from './pages/Imaging';
import TriageQueue from './pages/TriageQueue';
import History from './pages/History';
import Settings from './pages/Settings';
import AuditLog from './pages/AuditLog';

function initials(name) {
  return (name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

const TITLES = {
  '/': 'Dashboard',
  '/consultation/new': 'New consultation',
  '/imaging': 'Medical imaging',
  '/history': 'Case history',
  '/triage': 'Triage queue',
  '/audit': 'Audit log',
  '/settings': 'Settings',
};

function usePageTitle() {
  const { pathname } = useLocation();
  if (pathname.startsWith('/consultation/')) return 'Consultation detail';
  return TITLES[pathname] || 'Cadence';
}

function NavItem({ to, icon, label, onClick }) {
  return (
    <NavLink
      to={to}
      onClick={onClick}
      className={({ isActive }) => `navlink ${isActive ? 'is-active' : ''}`}
    >
      {icon}
      <span>{label}</span>
    </NavLink>
  );
}

function Sidebar({ role, open, onClose, onLogout }) {
  const patient = role === 'patient';
  const admin = role === 'admin';
  return (
    <nav className={`sidebar ${open ? 'is-open' : ''}`} aria-label="Primary">
      <div className="sidebar__logo">
        <LogoMark size={30} />
        <span>Cadence</span>
        <button className="sidebar__close" onClick={onClose} aria-label="Close menu">
          <IconClose size={18} />
        </button>
      </div>

      <div className="sidebar__nav">
        <NavItem to="/" icon={<IconDashboard size={18} />} label="Dashboard" onClick={onClose} />
        {patient && <NavItem to="/consultation/new" icon={<IconIntake size={18} />} label="New consultation" onClick={onClose} />}
        <NavItem to="/history" icon={<IconHistory size={18} />} label="Case history" onClick={onClose} />
        <NavItem to="/imaging" icon={<IconImaging size={18} />} label="Medical imaging" onClick={onClose} />
        {!patient && <NavItem to="/triage" icon={<IconQueue size={18} />} label="Triage queue" onClick={onClose} />}
        {admin && <NavItem to="/audit" icon={<IconShield size={18} />} label="Audit log" onClick={onClose} />}
      </div>

      <div className="sidebar__nav sidebar__foot">
        <div className="sidebar__section">Account</div>
        <NavItem to="/settings" icon={<IconSettings size={18} />} label="Settings" onClick={onClose} />
        <button className="navlink" onClick={onLogout}>
          <IconLogout size={18} />
          <span>Sign out</span>
        </button>
      </div>
    </nav>
  );
}

function Shell() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const title = usePageTitle();

  // Keep the tab title in sync with the clinical view — screen readers and
  // alt-tab lists announce where the user currently is.
  useEffect(() => {
    document.title = `${title} · Cadence`;
  }, [title]);

  const requirePatient = (el) => (user.role === 'patient' ? el : <Navigate to="/" replace />);
  const requireProvider = (el) =>
    user.role === 'patient' ? <Navigate to="/" replace /> : el;
  const requireAdmin = (el) => (user.role === 'admin' ? el : <Navigate to="/" replace />);

  return (
    <div className="shell grain">
      <a className="skip-link" href="#main">Skip to content</a>
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
      <Sidebar role={user.role} open={menuOpen} onClose={() => setMenuOpen(false)} onLogout={logout} />

      <div className="main" id="main">
        <header className="topbar">
          <button className="theme-toggle topbar__menu" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <IconMenu size={18} />
          </button>
          <span className="topbar__title">{title}</span>
          <div className="spacer" />
          <ThemeToggle />
          <div className="userchip">
            <span className="avatar">{initials(user.full_name)}</span>
            <div>
              <div className="userchip__name">{user.full_name}</div>
              <div className="userchip__role">{user.role}</div>
            </div>
          </div>
        </header>

        <div className="page">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/consultation/new" element={requirePatient(<NewConsultation />)} />
            <Route path="/consultation/:id" element={<ConsultationDetail />} />
            <Route path="/imaging" element={<Imaging />} />
            <Route path="/history" element={<History />} />
            <Route path="/triage" element={requireProvider(<TriageQueue />)} />
            <Route path="/audit" element={requireAdmin(<AuditLog />)} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}

// After sign-out the workspace routes unmount but the URL would otherwise stay
// on a now-inaccessible path (e.g. /settings). Normalise it to / so the
// address bar reflects the sign-in screen and never leaks a protected route.
function LocationReset({ status }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (status === 'anon' && pathname !== '/') navigate('/', { replace: true });
  }, [status, pathname, navigate]);
  return null;
}

export default function App() {
  const { status } = useAuth();

  return (
    <BrowserRouter>
      <LocationReset status={status} />
      {status === 'loading' ? (
        <div className="grain" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
          <div className="row" style={{ gap: 12, color: 'var(--ink-muted)' }}>
            <LogoMark size={30} />
            <span className="spinner" />
            <span>Loading Cadence…</span>
          </div>
        </div>
      ) : status === 'anon' ? (
        <div className="grain"><AuthPage /></div>
      ) : (
        <Shell />
      )}
    </BrowserRouter>
  );
}

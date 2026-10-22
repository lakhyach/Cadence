import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshCsrf, setCsrfToken, setUnauthorizedHandler } from './api/client';

const AuthContext = createContext(null);

const PROVIDER_ROLES = new Set(['physician', 'nurse', 'specialist', 'admin']);

// Migration cleanup: earlier builds persisted a JWT (MedFlow) or branding-era
// keys in localStorage. Sessions are now server-managed HttpOnly cookies only,
// so we sweep any legacy values once at boot. Safe to run every boot.
function purgeLegacyStorage() {
  for (const key of ['token', 'access_token', 'medflow_token', 'auralis_token', 'refresh_token', 'auralis_theme']) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* Storage may be unavailable (private mode); nothing to purge. */
    }
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | authed | anon

  // Bootstrap: purge legacy tokens, obtain a CSRF token, then try to restore an existing session.
  useEffect(() => {
    let active = true;
    purgeLegacyStorage();
    setUnauthorizedHandler(() => {
      setUser(null);
      setCsrfToken(null);
      if (active) setStatus('anon');
    });
    (async () => {
      try {
        await refreshCsrf();
      } catch {
        /* API may be briefly unavailable; /auth/me below will decide. */
      }
      try {
        const res = await api.get('/auth/me');
        if (active) {
          setUser(res.data);
          setStatus('authed');
        }
      } catch {
        if (active) setStatus('anon');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const body = new URLSearchParams({ username: email, password });
    const res = await api.post('/auth/login', body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    // The server rotates the CSRF token on login; adopt the returned value.
    setCsrfToken(res.data.csrf_token);
    setUser(res.data.user);
    setStatus('authed');
    return res.data.user;
  }, []);

  const register = useCallback(
    async (payload) => {
      await api.post('/auth/register', payload);
      return login(payload.email, payload.password);
    },
    [login],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* Even if the call fails we clear local state below. */
    }
    setUser(null);
    setCsrfToken(null);
    setStatus('anon');
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      login,
      register,
      logout,
      isProvider: !!user && PROVIDER_ROLES.has(user.role),
      isPatient: !!user && user.role === 'patient',
      isAdmin: !!user && user.role === 'admin',
    }),
    [user, status, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

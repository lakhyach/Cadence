import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, refreshCsrf, setCsrfToken, setUnauthorizedHandler } from './api/client';

const AuthContext = createContext(null);

const PROVIDER_ROLES = new Set(['physician', 'nurse', 'specialist', 'admin']);

// Migration cleanup: earlier builds persisted a JWT or branding-era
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
  const [connectionError, setConnectionError] = useState(false);
  const [isWaking, setIsWaking] = useState(false);

  const checkSession = useCallback(async () => {
    setStatus('loading');
    setConnectionError(false);
    try {
      // One bounded request is enough to distinguish an anonymous visitor from
      // an unavailable API. Fetch CSRF only after restoring a real session.
      const res = await api.get('/auth/me');
      setUser(res.data);
      setStatus('authed');
      try {
        await refreshCsrf();
      } catch {
        // Protected writes will retry CSRF acquisition through the interceptor.
      }
    } catch (error) {
      setUser(null);
      setStatus('anon');
      setConnectionError(!error?.response || error.response.status >= 500 || error.response.status === 429);
    }
  }, []);

  const retryConnection = useCallback(async () => {
    setIsWaking(true);
    setConnectionError(false);
    try {
      // The free API may be asleep. Give the explicit user retry enough time
      // for the host to start, while keeping the automatic boot check bounded.
      await api.get('/health', { timeout: 75000 });
      await checkSession();
    } catch {
      setStatus('anon');
      setConnectionError(true);
    } finally {
      setIsWaking(false);
    }
  }, [checkSession]);

  // Bootstrap with a bounded session check so an unavailable API cannot trap
  // new visitors on the loading screen.
  useEffect(() => {
    purgeLegacyStorage();
    setUnauthorizedHandler(() => {
      setUser(null);
      setCsrfToken(null);
      setStatus('anon');
    });
    checkSession();
  }, [checkSession]);

  const login = useCallback(async (email, password) => {
    const body = new URLSearchParams({ username: email, password });
    const res = await api.post('/auth/login', body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    // The server rotates the CSRF token on login; adopt the returned value.
    setCsrfToken(res.data.csrf_token);
    setUser(res.data.user);
    setConnectionError(false);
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
      connectionError,
      isWaking,
      retryConnection,
      login,
      register,
      logout,
      isProvider: !!user && PROVIDER_ROLES.has(user.role),
      isPatient: !!user && user.role === 'patient',
      isAdmin: !!user && user.role === 'admin',
    }),
    [user, status, connectionError, isWaking, retryConnection, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

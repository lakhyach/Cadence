import axios from 'axios';

// Vite exposes env via import.meta.env (VITE_ prefix). Only non-secret,
// build-time values may live here — never put API tokens or secrets in the SPA.
export const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:8000';

export const api = axios.create({
  baseURL: API_BASE_URL,
  // A sleeping or unavailable API must not keep the entire SPA on its boot
  // splash forever. AuthProvider turns this timeout into a recoverable state.
  timeout: 15000,
  // Authentication now rides on HttpOnly cookies, so every request must send
  // them cross-origin (same-site on localhost, explicit CORS on the backend).
  withCredentials: true,
});

// CSRF double-submit token, held in memory only (never localStorage).
let csrfToken = null;

export function setCsrfToken(token) {
  csrfToken = token;
}

export function getCsrfToken() {
  return csrfToken;
}

const SAFE_METHODS = new Set(['get', 'head', 'options']);

// Attach the CSRF token to state-changing requests. If the in-memory token is
// missing (first attempt, or after a logout rotated the cookie and cleared our
// copy), fetch a fresh one first so login/register/upload never send a stale or
// absent token. The /auth/csrf bootstrap call is itself exempt (it needs no
// token and would otherwise recurse).
api.interceptors.request.use(async (config) => {
  const method = (config.method || 'get').toLowerCase();
  const url = config.url || '';
  if (!SAFE_METHODS.has(method) && !url.includes('/auth/csrf')) {
    if (!csrfToken) {
      try {
        await refreshCsrf();
      } catch {
        /* Network hiccup: proceed and let the server return a clear 403. */
      }
    }
    if (csrfToken) {
      config.headers = config.headers || {};
      config.headers['X-CSRF-Token'] = csrfToken;
    }
  }
  return config;
});

// Fetch (and cache) a fresh CSRF token from the backend. Called on app boot and
// re-issued by the server on login so the client stays in sync after rotation.
export async function refreshCsrf() {
  const { data } = await api.get('/auth/csrf');
  csrfToken = data.csrf_token;
  return csrfToken;
}

// A single handler lets the app react when the server rejects the session
// cookie (expired/revoked) mid-session, so protected views fall back to login.
let onUnauthorized = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || '';
    const isAuthBootstrap = ['/auth/login', '/auth/me', '/auth/csrf'].some((p) => url.includes(p));
    if (status === 401 && !isAuthBootstrap && onUnauthorized) onUnauthorized();
    return Promise.reject(error);
  },
);

// Extract a human-readable message from any axios error shape.
export function errorMessage(error, fallback = 'Something went wrong.') {
  if (error?.response?.data?.detail) {
    const d = error.response.data.detail;
    return typeof d === 'string' ? d : fallback;
  }
  if (error?.code === 'ERR_NETWORK') {
    return 'Cannot reach the Cadence API. Is the backend running on ' + API_BASE_URL + '?';
  }
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
    return 'The Cadence API did not respond in time. Please retry in a moment.';
  }
  return error?.message || fallback;
}

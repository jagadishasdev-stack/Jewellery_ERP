import axios from 'axios';

// Blank (dev server / Electron desktop, same-origin via Vite's proxy or the
// Express server serving the built client itself) resolves relative to the
// current origin, same as always. Set to the deployed backend's URL (e.g.
// a Render URL) for a Vercel build, where the client and API are on
// different domains.
export const API_ORIGIN = import.meta.env.VITE_API_URL || '';

const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

// Request interceptor — attach token + Data_Mode header on every request
api.interceptors.request.use((config) => {
  try {
    // JWT token
    const stored = localStorage.getItem('jewellery-erp-auth');
    if (stored) {
      const parsed = JSON.parse(stored);
      const token = parsed?.state?.token;
      if (token) config.headers['Authorization'] = `Bearer ${token}`;
    }
    // Data Mode — read from sessionStorage (set by DataModeContext)
    const mode = parseInt(sessionStorage.getItem('erp_data_mode'), 10);
    config.headers['X-Data-Mode'] = [1, 2, 3].includes(mode) ? mode : 3;
    // Branch context — read from localStorage (set by BranchContext).
    // Absent entirely until a branch is actually selected — see
    // BranchContext.jsx's own comment for why that's the safe default
    // (server treats a missing header as "don't filter," not as an error).
    const branchId = localStorage.getItem('erp_branch_id');
    if (branchId) config.headers['X-Branch-ID'] = branchId;
    // Data Migration Center step-up re-auth — deliberately sessionStorage
    // (cleared on tab close), never localStorage, and only ever attached
    // to /migrations calls. See MasterReauthGate.jsx for how this gets
    // set, and requireMigrationReauth (server) for how it's checked.
    if (config.url?.includes('/migrations')) {
      const migAuth = sessionStorage.getItem('erp_migration_auth');
      if (migAuth) {
        const { token, expiresAt } = JSON.parse(migAuth);
        if (token && expiresAt > Date.now()) config.headers['X-Migration-Auth'] = token;
      }
    }
  } catch (_) {}
  return config;
}, (error) => Promise.reject(error));

// Dashboard-style pages fire many API calls at once; if the token has
// expired, every one of them 401s independently and (without this) each
// would fire its own /api/auth/refresh — a burst that used to be able to
// exhaust the auth rate limiter and lock out real logins from the same IP
// for 15 minutes. One shared in-flight promise means concurrent 401s all
// await the SAME refresh call instead of each starting their own.
let refreshPromise = null;
const refreshAccessToken = () => {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const stored = localStorage.getItem('jewellery-erp-auth');
      const refreshToken = stored ? JSON.parse(stored)?.state?.refreshToken : null;
      if (!refreshToken) return null;

      const res = await axios.post('/api/auth/refresh', { refreshToken });
      const newToken = res.data?.data?.token;
      if (newToken) {
        const current = JSON.parse(localStorage.getItem('jewellery-erp-auth') || '{}');
        current.state = { ...current.state, token: newToken };
        localStorage.setItem('jewellery-erp-auth', JSON.stringify(current));
      }
      return newToken;
    })().finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
};

// Response interceptor — handle 401 token expiry
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      try {
        const newToken = await refreshAccessToken();
        if (newToken) {
          originalRequest.headers['Authorization'] = `Bearer ${newToken}`;
          return api(originalRequest);
        }
      } catch (_) {}

      // Refresh failed — redirect to login (unless already there, which
      // would otherwise reload-loop: a 401 on this page remounts every
      // provider, including ones that fetch on mount and would 401 again).
      localStorage.removeItem('jewellery-erp-auth');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export default api;

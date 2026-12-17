/**
 * Separate axios instance for the customer-facing Savings Club portal
 * (/portal/:tenantId/...). Deliberately NOT the shared `api` instance
 * from ../api/axios.js — that one attaches the STAFF JWT from
 * localStorage['jewellery-erp-auth'] and redirects to /login (the staff
 * login) on a 401. A customer's browser must never send a staff token,
 * and a public endpoint here returning a 401 must never bounce them to
 * the staff login screen.
 *
 * Every endpoint this file calls is one of the three already-public,
 * tenant-scoped surfaces in the backend (see server/src/routes/
 * mobileAuth.js and savingsAppCore.js's own file-header comments for
 * why they're public by design):
 *   - /api/mobile/*           → sendSuccess envelope: { success, data }
 *   - /api/core/*             → flat JSON (matches the legacy savings_app
 *                               frontend's contract, see savingsAppCore.js)
 *   - /api/razorpay/v2/*      → flat JSON, same reason
 */
import axios from 'axios';

const raw = axios.create({ baseURL: '/api', timeout: 30000 });

const SESSION_KEY = 'erp_portal_session';

// ── Authenticated instance — for genuinely new portal surface (Family
// Groups, Shop/orders) that has no legacy frontend forcing a public trust
// model, so it's held to the ERP's normal standard: a real Bearer token,
// verified by authenticate(), scoped to the logged-in member/customer by
// their own JWT claims. Never the shared staff `api` instance (../api/
// axios.js) — this attaches the PORTAL session token, not the staff one,
// and never redirects to the staff /login on a 401.
const authed = axios.create({ baseURL: '/api', timeout: 30000 });
authed.interceptors.request.use((config) => {
  try {
    const session = getPortalSession();
    if (session?.token) config.headers['Authorization'] = `Bearer ${session.token}`;
  } catch (_) {}
  return config;
});

export function getPortalSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return s && s.tenantId ? s : null;
  } catch (_) { return null; }
}

export function setPortalSession(session) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearPortalSession() {
  localStorage.removeItem(SESSION_KEY);
}

// ── /api/mobile/* (sendSuccess-wrapped) ─────────────────────────────────────
export const mobileApi = {
  tenantInfo: (tenantId) => raw.get(`/mobile/tenant-info/${tenantId}`).then((r) => r.data.data),
  appConfig: (tenantId) => raw.get(`/mobile/app-config/${tenantId}`).then((r) => r.data.data).catch(() => null),
  sendOtp: (tenantId, mobile, purpose) =>
    raw.post('/mobile/send-otp', { tenantId, mobile, purpose }).then((r) => r.data.data),
  verifyOtp: (tenantId, mobile, otp, purpose, signupData) =>
    raw.post('/mobile/verify-otp', { tenantId, mobile, otp, purpose, signupData }).then((r) => r.data.data),
};

// ── /api/core/* (flat JSON — see savingsAppCore.js) ─────────────────────────
export const coreApi = {
  // lowercase-aliased fields (branch_name/city/phone) — unlike /api/mobile/
  // branches/:tenantId, which returns raw capitalized column names.
  branches: (tenantId) => raw.get(`/core/getbranch/${tenantId}`).then((r) => r.data).catch(() => []),
  groups: (tenantId) => raw.get('/core/getGroups', { params: { store_id: tenantId } }).then((r) => r.data).catch(() => []),
  myMemberships: (tenantId, mobile) =>
    raw.get('/core/member-with-group', { params: { storeID: tenantId, idAndGroup: mobile } }).then((r) => r.data).catch(() => []),
  memberByCode: (tenantId, groupCode, memberCode) =>
    raw.get('/core/member-with-group', { params: { storeID: tenantId, groupCode, memberCode } }).then((r) => r.data).catch(() => []),
  rates: (tenantId) => raw.get('/core/rates', { params: { store_id: tenantId } }).then((r) => r.data).catch(() => []),
  ledger: (tenantId, mobile) => raw.post('/core/userledger', { storeID: tenantId, mobile }).then((r) => r.data).catch(() => []),
  myDraws: (tenantId, mobile) => raw.get('/core/myDraws', { params: { store_id: tenantId, mobile } }).then((r) => r.data).catch(() => []),
  paymentGateway: (tenantId, branchId = 0) =>
    raw.get(`/core/payment-gateway/${tenantId}/${branchId}`).then((r) => r.data).catch(() => ({ standered: null })),
  paymentReference: () => raw.get('/core/getPaymentGatewayReference').then((r) => r.data).catch(() => ({ refno: Date.now() })),
  payForScheme: (payload) => raw.post('/core/payForScheme', payload).then((r) => r.data),
};

// ── /api/razorpay/v2/* (flat JSON) ──────────────────────────────────────────
export const razorpayApi = {
  createOrder: (payload) => raw.post('/razorpay/v2/create-order', payload).then((r) => r.data),
  verifyPayment: (payload) => raw.post('/razorpay/v2/verify-payment', payload).then((r) => r.data),
};

// ── /api/family/* (sendSuccess-wrapped, real auth) ──────────────────────────
export const familyApi = {
  create: (groupName) => authed.post('/family/create', { groupName }).then((r) => r.data.data),
  mine: () => authed.get('/family/mine').then((r) => r.data.data).catch(() => []),
  detail: (groupId) => authed.get(`/family/${groupId}`).then((r) => r.data.data),
  join: (inviteCode) => authed.post('/family/join', { inviteCode }).then((r) => r.data.data),
  contribute: (groupId, amount, paymentReference) =>
    authed.post(`/family/${groupId}/contribute`, { amount, paymentReference }).then((r) => r.data.data),
};

// ── /api/catalog/* (sendSuccess-wrapped, real auth) — the Shop tab reuses
// the EXACT same staff-facing catalog/order endpoints (productCatalog.js),
// not a parallel product/cart/checkout system. "Exhibition" there already
// means "Show_In_Catalog items approved for a customer to see"; creating
// an order through it already produces a Pending tbl_catalog_orders row
// for staff to action — exactly the semantics a first e-commerce pass
// needs, with zero new payment or inventory code.
export const shopApi = {
  listItems: () => authed.get('/catalog/exhibition').then((r) => r.data.data).catch(() => []),
  createOrder: (payload) => authed.post('/catalog/orders', payload).then((r) => r.data.data),
  myOrders: (mobile) => authed.get('/catalog/orders', { params: { mobile } }).then((r) => r.data.data).catch(() => []),
};

/** Loads the official Razorpay Checkout.js SDK once, reused across pay attempts. */
let checkoutScriptPromise = null;
export function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve(true);
  if (checkoutScriptPromise) return checkoutScriptPromise;
  checkoutScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => reject(new Error('Could not load the payment widget. Check your connection.'));
    document.body.appendChild(script);
  });
  return checkoutScriptPromise;
}

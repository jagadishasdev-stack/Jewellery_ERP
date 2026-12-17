/**
 * Thin client for the Gold Savings App (GSA) — a separate NestJS service
 * with its own DB, used as the source of truth for savings-scheme data
 * (see /Users/a1989/.claude/plans/velvet-painting-kernighan.md). GSA has no
 * API-key/service-auth mechanism, so this logs in as a real staff account
 * exactly like GSA's own admin console does, and reuses that session.
 *
 * Only SA_MASTER is wired to GSA today — every exported function is a
 * no-op (resolves to null) for any other tenant, so this never touches
 * other tenants' behavior.
 */
const axios = require('axios');

const GSA_API_URL = process.env.GSA_API_URL || 'http://localhost:4000/api';
const GSA_STORE_SLUG = process.env.GSA_STORE_SLUG || 'premium-jewellers';
const GSA_BRIDGE_EMAIL = process.env.GSA_BRIDGE_EMAIL;
const GSA_BRIDGE_PASSWORD = process.env.GSA_BRIDGE_PASSWORD;

// The only ERP tenant linked to GSA right now (see Phase 0 of the plan).
const LINKED_TENANT_ID = 'SA_MASTER';

const client = axios.create({ baseURL: GSA_API_URL, headers: { 'x-store-id': GSA_STORE_SLUG, 'x-client-type': 'native' } });

let accessToken = null;
let loginPromise = null;

async function login() {
  if (!GSA_BRIDGE_EMAIL || !GSA_BRIDGE_PASSWORD) {
    throw new Error('GSA_BRIDGE_EMAIL / GSA_BRIDGE_PASSWORD not configured — see .env.example');
  }
  const res = await client.post('/auth/admin/login', { identifier: GSA_BRIDGE_EMAIL, password: GSA_BRIDGE_PASSWORD });
  return res.data?.data?.accessToken;
}

// Single-flight — the same pattern client/src/api/axios.js's refreshAccessToken()
// uses, so concurrent callers don't each fire their own login request.
async function getToken() {
  if (accessToken) return accessToken;
  if (!loginPromise) {
    loginPromise = login().then((t) => { accessToken = t; return t; }).finally(() => { loginPromise = null; });
  }
  return loginPromise;
}

async function callAuthed(fn) {
  let token = await getToken();
  try {
    return await fn(token);
  } catch (err) {
    if (err.response?.status === 401) {
      accessToken = null;
      token = await getToken();
      return fn(token);
    }
    throw err;
  }
}

/** Push today's board rate out to GSA for the linked tenant (fire-and-forget by the caller). */
async function pushGoldRate(tenantId, { rate22k, rate24k, rate18k }, source = 'Jewellery ERP') {
  if (tenantId !== LINKED_TENANT_ID) return null;
  const rates = [];
  if (rate22k) rates.push({ purity: 'K22', ratePerGram: String(rate22k) });
  if (rate24k) rates.push({ purity: 'K24', ratePerGram: String(rate24k) });
  if (rate18k) rates.push({ purity: 'K18', ratePerGram: String(rate18k) });
  if (!rates.length) return null;
  return callAuthed((token) =>
    client.post('/gold-rates', { rates, source }, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.data),
  );
}

/** Phase 4: looks up a customer's GSA savings balance by mobile, for the ERP's own customer page. */
async function getCustomerSavingsSummary(tenantId, mobile) {
  if (tenantId !== LINKED_TENANT_ID) return { found: false };
  return callAuthed((token) =>
    client.get(`/customers/by-mobile/${encodeURIComponent(mobile)}/summary`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.data?.data),
  );
}

/**
 * Phase 3: mirrors one ornament's availability into GSA's own product
 * catalog, keyed by Article_Number == GSA's `sku` (both already unique
 * per tenant — no extra field/migration needed on either side). Reuses
 * GSA's own admin catalog endpoints (create/update/stock-adjust) rather
 * than writing to its DB directly, same principle as the redemption-sale
 * bridge: the bridge account already holds products.create/update and
 * inventory.manage, so this is no different from a staff member listing
 * the item by hand.
 */
async function syncOrnamentStock(tenantId, ornament, available) {
  if (tenantId !== LINKED_TENANT_ID) return null;
  if (ornament.Is_Hidden) return null; // never mirror hidden/practice stock onto the live storefront
  return callAuthed(async (token) => {
    const auth = { headers: { Authorization: `Bearer ${token}` } };
    const existing = await client.get(`/admin/products/by-sku/${encodeURIComponent(ornament.Article_Number)}`, auth).then((r) => r.data?.data).catch(() => null);
    const metal = (ornament.Metal_Type || '').toUpperCase();

    if (!existing) {
      if (!available) return null; // nothing to list, nothing to remove
      return client.post('/admin/products', {
        name: ornament.Type_Name || ornament.Article_Number,
        sku: ornament.Article_Number,
        metal: ['GOLD', 'SILVER', 'PLATINUM', 'DIAMOND'].includes(metal) ? metal : 'OTHER',
        purity: ornament.Purity_Code || null,
        grossWeight: ornament.Gross_Weight != null ? String(ornament.Gross_Weight) : null,
        netWeight: ornament.Net_Gold_Weight != null ? String(ornament.Net_Gold_Weight) : null,
        stoneWeight: ornament.Stone_Weight != null ? String(ornament.Stone_Weight) : null,
        pricingMode: 'FIXED',
        // Total_Price is already GST-inclusive (see sales.js) — FIXED-mode
        // pricing treats mrp/offerPrice as the final customer-facing price
        // with no separate tax line (see pricing.service.ts), so this maps
        // straight across with no recomputation.
        mrp: String(ornament.Total_Price), offerPrice: String(ornament.Total_Price),
        status: 'ACTIVE', visible: true, stockQuantity: 1,
      }, auth).then((r) => r.data);
    }

    const desired = available ? 1 : 0;
    if (existing.stock === desired) return null;
    return client.post('/admin/inventory/adjust', {
      productId: existing.id, type: 'ADJUSTMENT', quantity: desired - existing.stock, reason: available ? 'ERP restock' : 'Sold in ERP',
    }, auth).then((r) => r.data);
  });
}

module.exports = { pushGoldRate, getCustomerSavingsSummary, syncOrnamentStock, LINKED_TENANT_ID };

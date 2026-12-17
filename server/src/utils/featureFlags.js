/**
 * Generic per-tenant feature flags — for bespoke, one-off customizations
 * built for a single tenant, as distinct from tbl_erp_modules/tbl_tenant_modules
 * (a fixed catalog of whole business modules). See the migration
 * (20261016000000_create_tenant_feature_flags.js) for the full rationale.
 *
 * Control-plane-only, same connection tbl_erp_modules uses (routes/modules.js)
 * — never tenantDb, since this is Super-Admin-managed data about a tenant,
 * not that tenant's own business data.
 */
const db = require('../db/knex');

/**
 * @param {string} tenantId
 * @param {string} flagKey
 * @returns {Promise<boolean>} false if no row exists (the safe default).
 */
async function isFeatureEnabled(tenantId, flagKey) {
  const row = await db('tbl_tenant_feature_flags')
    .where({ Tenant_ID: tenantId, Flag_Key: flagKey })
    .first();
  return !!row?.Is_Enabled;
}

/**
 * Express middleware — blocks the route entirely (404, so as not to even
 * confirm the route exists to a tenant it's not enabled for) when this
 * tenant doesn't have the flag on. Use for a customization that's an
 * entire new route/endpoint; for a route that behaves conditionally
 * instead, call isFeatureEnabled() inline and branch instead.
 *
 * @param {string} flagKey
 */
function requireFeature(flagKey) {
  return async (req, res, next) => {
    try {
      const enabled = await isFeatureEnabled(req.user.tenantId, flagKey);
      if (!enabled) {
        return res.status(404).json({ success: false, statusCode: 404, message: 'Not found.' });
      }
      next();
    } catch (err) {
      console.error('[FeatureFlags] check failed:', err.message);
      return res.status(404).json({ success: false, statusCode: 404, message: 'Not found.' });
    }
  };
}

module.exports = { isFeatureEnabled, requireFeature };

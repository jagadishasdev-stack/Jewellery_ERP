/**
 * isModuleEnabledForTenant — the server-side equivalent of the client's
 * useModules().isEnabled(key), for routes that must enforce a module gate
 * themselves rather than trusting the client's own check (the client's
 * isEnabled() only hides the menu entry — anyone could still call the API
 * directly). Mirrors routes/modules.js's GET / query (business-type
 * default, overridden per-tenant by tbl_tenant_modules, then narrowed by
 * an active subscription tier's own module allowlist) for one module key,
 * rather than fetching the whole catalog just to check one.
 */
const db = require('../db/knex');

const BT_COL = {
  RETAILER: 'Default_Retailer', WHOLESALER: 'Default_Wholesaler',
  MANUFACTURER: 'Default_Manufacturer', HYBRID: 'Default_Hybrid',
};

async function isModuleEnabledForTenant(tenantId, moduleKey) {
  const tenant = await db('tbl_tenant_master').where('Tenant_ID', tenantId).first('Business_Type');
  const btCol = BT_COL[tenant?.Business_Type] || 'Default_Hybrid';

  const row = await db('tbl_erp_modules as m')
    .leftJoin('tbl_tenant_modules as tm', function () {
      this.on('m.Module_Key', 'tm.Module_Key').andOn('tm.Tenant_ID', db.raw('?', [tenantId]));
    })
    .where('m.Module_Key', moduleKey)
    .select(db.raw(`COALESCE(tm."Is_Enabled", m."${btCol}") as "Is_Enabled"`))
    .first();
  if (!row?.Is_Enabled) return false;

  const sub = await db('tbl_tenant_subscription as s')
    .join('tbl_subscription_plan_master as p', 's.Plan_ID', 'p.Plan_ID')
    .where('s.Tenant_ID', tenantId).where('s.Status', 'Active')
    .select('p.Features_JSON').orderBy('s.Subscription_ID', 'desc').first();
  if (!sub) return true; // no subscription assigned — tier doesn't restrict
  const tierModules = typeof sub.Features_JSON === 'string' ? JSON.parse(sub.Features_JSON) : sub.Features_JSON;
  return tierModules === null || tierModules.includes(moduleKey);
}

module.exports = { isModuleEnabledForTenant };

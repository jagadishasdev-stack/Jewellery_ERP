/**
 * Tenant Feature Flags — a generic, ad-hoc per-tenant gate for bespoke
 * code changes, distinct from tbl_erp_modules/tbl_tenant_modules (that
 * pair gates a FIXED catalog of ~27 known business modules; this table
 * lets a developer introduce any new Flag_Key for a one-off customization
 * without a schema change each time).
 *
 * Control-plane-only, same as tbl_erp_modules/tbl_tenant_modules — read
 * via the direct control-plane connection (require('../db/knex')), never
 * via tenantDb, since this is Super-Admin-managed registry data about a
 * tenant, not that tenant's own business data. Still created by this
 * migration in every per-tenant dedicated database too (same as every
 * other migration — see utils/tenantProvisioning.js's own comment on why
 * that's harmless: an unused local copy, same as tbl_role_master's).
 *
 * No row for a given Tenant_ID + Flag_Key = OFF. This is the safe default
 * that makes the whole workflow low-risk: a new flag-gated feature can be
 * merged and deployed to every tenant's running code with zero behavior
 * change anywhere, until a Super Admin explicitly turns it on for one
 * specific tenant.
 */
exports.up = async function (knex) {
  await knex.schema.createTable('tbl_tenant_feature_flags', (t) => {
    t.increments('Flag_ID').primary();
    t.string('Tenant_ID', 20).notNullable().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.string('Flag_Key', 100).notNullable();
    t.boolean('Is_Enabled').notNullable().defaultTo(true);
    t.string('Description', 300);
    t.string('Enabled_By', 100);
    t.timestamp('Enabled_Date').defaultTo(knex.fn.now());
    t.timestamp('Created_Date').defaultTo(knex.fn.now());
    t.unique(['Tenant_ID', 'Flag_Key']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('tbl_tenant_feature_flags');
};

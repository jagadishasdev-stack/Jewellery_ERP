/**
 * AI Billing Agent — per-tenant gating + a place to store the platform's
 * own Anthropic API key.
 *
 * The agent (routes/aiAgent.js) is a shared cost Super Admin pays for
 * (Anthropic API usage), not something every tenant should get for free
 * just by existing — so it's modeled as a normal tbl_erp_modules entry
 * (same toggle UI every other module already uses in TenantManagePage.jsx,
 * defaulted OFF for every business type) rather than a new, separate
 * gating mechanism.
 *
 * tbl_platform_settings is new: a small key/value table for control-plane
 * settings that aren't per-tenant data and don't belong in any one
 * tenant's row — just the Anthropic key for now, but deliberately generic
 * rather than a one-off "Anthropic_Key" column somewhere.
 */
exports.up = async function (knex) {
  await knex.schema.createTable('tbl_platform_settings', (t) => {
    t.string('Setting_Key', 100).primary();
    t.text('Setting_Value');
    t.string('Updated_By', 50);
    t.timestamp('Updated_Date').defaultTo(knex.fn.now());
  });

  const existingModule = await knex('tbl_erp_modules').where('Module_Key', 'ai_billing_agent').first();
  if (!existingModule) {
    await knex('tbl_erp_modules').insert({
      Module_Key: 'ai_billing_agent',
      Module_Name: 'AI Billing Agent',
      Module_Group: 'Sales',
      Sort_Order: 51,
      Is_Core: false,
      Default_Retailer: false,
      Default_Wholesaler: false,
      Default_Manufacturer: false,
      Default_Hybrid: false,
    });
  }
};

exports.down = async function (knex) {
  await knex('tbl_erp_modules').where('Module_Key', 'ai_billing_agent').del();
  await knex.schema.dropTableIfExists('tbl_platform_settings');
};

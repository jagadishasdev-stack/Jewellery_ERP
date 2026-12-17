/**
 * Adds a tenant-custom "font color" (general body/heading text color,
 * distinct from Primary_Color which drives buttons/links/the sidebar) to
 * tbl_tenant_ui_theme. Restricted to the SA_MASTER tenant at the route
 * level (src/routes/tenant.js) — see ThemeSettingsPage.jsx for why.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.string('Font_Color', 20).defaultTo('#1a1a2e');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.dropColumn('Font_Color');
  });
};

/**
 * Adds a tenant-wide "Screen Mode" to tbl_tenant_ui_theme: 'Normal' (the
 * current UI, default) or 'Big' — every input/select/button renders at
 * AntD's "large" component size with thicker, more visible borders, and
 * the sidebar auto-collapses to free up working width. Set from Admin ->
 * Theme Settings (ThemeSettingsPage.jsx), applied for every user of the
 * tenant on next load, same mechanism as every other field already here.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.string('Screen_Mode', 20).defaultTo('Normal');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.dropColumn('Screen_Mode');
  });
};

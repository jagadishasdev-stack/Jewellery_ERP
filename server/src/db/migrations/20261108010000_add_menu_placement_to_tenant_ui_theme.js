/**
 * Adds tenant-wide menu-placement flags to tbl_tenant_ui_theme: whether
 * "Help / How to Use" and "Pawnbroking" show at the top level of the
 * sidebar/header (true) or nested under Admin (false, the default — less
 * clutter for admin users). Only affects users who see the Admin group at
 * all (see MainLayout.jsx's buildMenuItems) — everyone else always gets
 * both at the top level regardless of this setting.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.boolean('Menu_Help_Top').defaultTo(false);
    t.boolean('Menu_Pawnbroking_Top').defaultTo(false);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.dropColumn('Menu_Help_Top');
    t.dropColumn('Menu_Pawnbroking_Top');
  });
};

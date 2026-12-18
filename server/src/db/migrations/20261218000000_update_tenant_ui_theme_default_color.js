/**
 * Changes tbl_tenant_ui_theme.Primary_Color's DEFAULT from the old bright
 * cyan (#3FC6E8) to the new standard navy sidebar color (#1B2452), so a
 * brand-new tenant that hasn't visited Theme Settings yet starts on the
 * current look. Only affects the column default for future inserts —
 * existing tenant rows (including ones still on the old cyan) are left
 * exactly as they are; admins can still repaint it anytime from
 * Admin → Theme Settings.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.string('Primary_Color', 20).defaultTo('#1B2452').alter();
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_ui_theme', (t) => {
    t.string('Primary_Color', 20).defaultTo('#3FC6E8').alter();
  });
};

/**
 * Adds the shop's own logo (uploaded via POST /upload/image?type=logos,
 * same endpoint Invoice Studio's own Logo_URL field already uses) to
 * tbl_tenant_master, so it can be merge-field-resolved as {{shop_logo}}
 * into the default Sales Bill invoice template — previously there was no
 * way for a tenant to register a logo at all outside of a one-off,
 * per-template Invoice Studio upload.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_master', (t) => {
    t.string('Logo_URL', 500);
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_master', (t) => {
    t.dropColumn('Logo_URL');
  });
};

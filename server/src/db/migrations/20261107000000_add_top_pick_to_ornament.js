/**
 * "Top Picks" — a staff-curated highlight flag for the Exhibition/browse
 * screen (routes/productCatalog.js's GET /exhibition), independent of
 * Is_On_Display (which only controls whether a piece is shown at all).
 * Lets staff mark a handful of pieces to surface first for a walk-in
 * customer browsing on a tablet, same spirit as
 * 20260825000000_add_show_in_catalog_to_ornament.js's Show_In_Catalog.
 * Defaults false so no existing item is retroactively "picked".
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('tbl_ornament_master', (t) => {
    t.boolean('Is_Top_Pick').notNullable().defaultTo(false);
    t.index(['Tenant_ID', 'Is_Top_Pick'], 'idx_ornament_tenant_top_pick');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_ornament_master', (t) => {
    t.dropIndex(['Tenant_ID', 'Is_Top_Pick'], 'idx_ornament_tenant_top_pick');
    t.dropColumn('Is_Top_Pick');
  });
};

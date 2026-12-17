/**
 * tbl_bin_sales_return already tracked Original_Sale_ID (which invoice this
 * return is against) and New_Ornament_ID/New_Article_Number (the re-tagged
 * stock the returned piece becomes) — but never which ORIGINAL Ornament_ID
 * was actually returned. Without it, "has this specific sold item already
 * been returned" can't be checked at all, since one invoice can cover
 * several items and only one of them might come back.
 */
exports.up = async function (knex) {
  const hasCol = await knex.schema.hasColumn('tbl_bin_sales_return', 'Original_Ornament_ID');
  if (!hasCol) {
    await knex.schema.alterTable('tbl_bin_sales_return', (t) => {
      t.integer('Original_Ornament_ID');
    });
  }
};

exports.down = async function (knex) {
  const hasCol = await knex.schema.hasColumn('tbl_bin_sales_return', 'Original_Ornament_ID');
  if (hasCol) {
    await knex.schema.alterTable('tbl_bin_sales_return', (t) => {
      t.dropColumn('Original_Ornament_ID');
    });
  }
};

/**
 * Purchase Return — giving a bought item back and recovering the cash paid
 * for it. Confirmed genuinely missing: no table, no route, no page
 * anywhere (unlike Sales Return, which existed as a broken skeleton under
 * Bin Management). Deliberately its own table rather than squeezed into
 * tbl_bin_purchase (that one's an unrelated intake/inspection staging bin,
 * not a return) or tbl_bin_sales_return (wrong direction entirely).
 *
 * References a specific tbl_purchase_details line (Original_Detail_ID),
 * not an Ornament_ID — old-gold purchases never create one (Purchase Hub
 * sends Create_Inventory: false for them; the "stock" they add is a pooled
 * Gold/Silver Stock Account value, not a discrete resalable article).
 */
exports.up = async function (knex) {
  const hasTable = await knex.schema.hasTable('tbl_purchase_return');
  if (hasTable) return;
  await knex.schema.createTable('tbl_purchase_return', (t) => {
    t.increments('Return_ID').primary();
    t.string('Tenant_ID', 20).notNullable();
    t.string('Branch_ID', 20);
    t.string('Voucher_ID', 30).notNullable();
    t.date('Return_Date').notNullable();
    t.integer('Original_Purchase_ID');
    t.string('Original_Purchase_Number', 50);
    t.integer('Original_Detail_ID');
    t.string('Party_Name', 100).notNullable();
    t.string('Party_Mobile', 20);
    t.string('Item_Description', 200);
    t.string('Metal_Type', 20).notNullable().defaultTo('Gold');
    t.decimal('Gross_Weight', 12, 3).defaultTo(0);
    t.string('Return_Reason', 50);
    t.text('Return_Notes');
    t.string('Repayment_Mode', 30);
    t.decimal('Repayment_Amount', 14, 2).defaultTo(0);
    t.string('Status', 20).defaultTo('Completed');
    t.smallint('Data_Mode').defaultTo(3);
    t.string('Created_By', 100);
    t.timestamp('Created_Date', { useTz: true }).defaultTo(knex.fn.now());
    t.timestamp('Modified_Date', { useTz: true });
    t.uuid('Sync_UUID').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('tbl_purchase_return');
};

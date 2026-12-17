/**
 * Per-customer dual-currency (gold weight + cash) ledger — distinct from both
 * tbl_metal_transaction_ledger (tenant-wide, per metal type, no customer) and
 * customerAdvance.js's cash-only advance ledger. This is what the old Kumudu
 * PHP backend's save_bindata / get_customerstatement / get_customerwisebalance
 * tracked: a wholesale customer's running gold-weight-and-cash account from
 * quotation/collection runs (GDSTagPlus's Quotation module), tied to the
 * stocktake session it was collected under.
 */
exports.up = async function (knex) {
  await knex.schema.createTable('tbl_customer_metal_ledger', (t) => {
    t.bigIncrements('Ledger_ID').primary();
    t.string('Tenant_ID', 20).notNullable().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.integer('Customer_ID').notNullable().references('Customer_ID').inTable('tbl_customer_master').onDelete('CASCADE');
    t.bigInteger('Session_ID').references('Session_ID').inTable('tbl_stock_count_session').onDelete('SET NULL');
    t.string('Txn_Type', 30);
    t.decimal('Gross_Weight', 10, 3).defaultTo(0);
    t.decimal('Dust', 10, 3).defaultTo(0);
    t.decimal('Net_Weight', 10, 3).defaultTo(0);
    t.decimal('Purity_Percentage', 5, 2).defaultTo(0);
    t.decimal('Touch_Percentage', 5, 2).defaultTo(0);
    t.decimal('Fine_Weight', 10, 3).defaultTo(0);
    t.decimal('Rate', 15, 2).defaultTo(0);
    t.decimal('Amount', 15, 2).defaultTo(0);
    t.string('Worker', 100);
    t.text('Description');
    t.string('Status', 20).defaultTo('Active');
    t.string('Created_By', 50);
    t.timestamp('Created_Date').defaultTo(knex.fn.now());
    t.index(['Tenant_ID', 'Customer_ID'], 'idx_custmetal_tenant_customer');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('tbl_customer_metal_ledger');
};

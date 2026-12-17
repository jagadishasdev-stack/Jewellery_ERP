/**
 * Adds the wholesale/dealer-pricing and resumable-stocktake-session concepts
 * that the Jewellery_ERP schema didn't have yet, needed to migrate the
 * GDSTagPlus RFID Android app's quotation and stock-scan features off the
 * old Kumudu PHP backend:
 *
 *  - tbl_customer_master gets dealer/sub-store fields (a "customer" here can
 *    be a retail store this tenant supplies wholesale, not just an end
 *    consumer — Is_Wholesale already existed but had no supporting fields).
 *  - tbl_customer_brand_pricing / tbl_customer_stone_rate: per-customer
 *    negotiated wastage% per brand and rate per gemstone — previously only
 *    tenant-wide defaults existed (tbl_making_charge_master, tbl_gemstone_
 *    master.Price_Per_Carat), no per-customer override.
 *  - tbl_brand_master gets a Min/Max wastage band so a proposed per-customer
 *    wastage% can be validated against it.
 *  - tbl_stock_count_session / tbl_stock_count_session_tag: a resumable
 *    stocktake run and the tags scanned under it. The old PHP backend had
 *    this (its "subtable"/event_id concept); the ERP had no equivalent at
 *    all, so GDSTagPlus's Resume Scan / Scan History features had nothing
 *    to talk to.
 */
exports.up = async function (knex) {
  await knex.schema.alterTable('tbl_customer_master', (t) => {
    t.string('Store_Name', 100);
    t.string('Group_Code', 30);
    t.string('Group_Name', 100);
    t.jsonb('Departments').defaultTo('[]');
    t.decimal('Default_Stone_Percentage', 5, 2).defaultTo(0);
  });

  await knex.schema.alterTable('tbl_brand_master', (t) => {
    t.decimal('Min_Wastage_Percentage', 5, 2).defaultTo(0);
    t.decimal('Max_Wastage_Percentage', 5, 2).defaultTo(100);
  });

  await knex.schema.createTable('tbl_customer_brand_pricing', (t) => {
    t.increments('Pricing_ID').primary();
    t.string('Tenant_ID', 20).notNullable().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.integer('Customer_ID').notNullable().references('Customer_ID').inTable('tbl_customer_master').onDelete('CASCADE');
    t.integer('Brand_ID').notNullable().references('Brand_ID').inTable('tbl_brand_master').onDelete('CASCADE');
    t.decimal('Wastage_Percentage', 5, 2).notNullable();
    t.string('Created_By', 50);
    t.timestamp('Created_Date').defaultTo(knex.fn.now());
    t.unique(['Tenant_ID', 'Customer_ID', 'Brand_ID']);
  });

  await knex.schema.createTable('tbl_customer_stone_rate', (t) => {
    t.increments('Rate_ID').primary();
    t.string('Tenant_ID', 20).notNullable().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.integer('Customer_ID').notNullable().references('Customer_ID').inTable('tbl_customer_master').onDelete('CASCADE');
    t.integer('Stone_ID').notNullable().references('Stone_ID').inTable('tbl_gemstone_master').onDelete('CASCADE');
    t.decimal('Rate', 15, 2).notNullable();
    t.decimal('Stone_Percentage', 5, 2).defaultTo(0);
    t.string('Created_By', 50);
    t.timestamp('Created_Date').defaultTo(knex.fn.now());
    t.unique(['Tenant_ID', 'Customer_ID', 'Stone_ID']);
  });

  await knex.schema.createTable('tbl_stock_count_session', (t) => {
    t.bigIncrements('Session_ID').primary();
    t.string('Tenant_ID', 20).notNullable().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.string('Branch_ID', 20).references('Branch_ID').inTable('tbl_branch_master').onDelete('SET NULL');
    t.string('Saved_Screen', 50);
    t.jsonb('Filter_Criteria').defaultTo('{}');
    t.integer('Available_Pcs').defaultTo(0);
    t.decimal('Box_Weight', 10, 3).defaultTo(0);
    t.decimal('Hallmark_Amount', 15, 2).defaultTo(0);
    t.text('Notes');
    t.string('Status', 20).notNullable().defaultTo('Active'); // 'Active' | 'Completed'
    t.string('Created_By', 50);
    t.timestamp('Created_Date').defaultTo(knex.fn.now());
    t.timestamp('Updated_Date').defaultTo(knex.fn.now());
    t.index(['Tenant_ID', 'Status'], 'idx_stockcount_tenant_status');
  });

  await knex.schema.createTable('tbl_stock_count_session_tag', (t) => {
    t.bigIncrements('Session_Tag_ID').primary();
    t.bigInteger('Session_ID').notNullable().references('Session_ID').inTable('tbl_stock_count_session').onDelete('CASCADE');
    t.string('RFID_Tag', 100).notNullable();
    t.timestamp('Scanned_Date').defaultTo(knex.fn.now());
    t.index(['Session_ID'], 'idx_sessiontag_session');
    t.index(['RFID_Tag'], 'idx_sessiontag_tag');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('tbl_stock_count_session_tag');
  await knex.schema.dropTableIfExists('tbl_stock_count_session');
  await knex.schema.dropTableIfExists('tbl_customer_stone_rate');
  await knex.schema.dropTableIfExists('tbl_customer_brand_pricing');
  await knex.schema.alterTable('tbl_brand_master', (t) => {
    t.dropColumn('Min_Wastage_Percentage');
    t.dropColumn('Max_Wastage_Percentage');
  });
  await knex.schema.alterTable('tbl_customer_master', (t) => {
    t.dropColumn('Store_Name');
    t.dropColumn('Group_Code');
    t.dropColumn('Group_Name');
    t.dropColumn('Departments');
    t.dropColumn('Default_Stone_Percentage');
  });
};

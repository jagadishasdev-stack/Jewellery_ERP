/**
 * Automated backup scheduling — two control-plane tables (this app's
 * database-per-tenant split means a tenant's own data may live in its own
 * physical database, but the SCHEDULE and HISTORY for every tenant's
 * backups is tracked centrally here, alongside tbl_tenant_master).
 *
 * tbl_tenant_backup_settings — one row per tenant, created on first save
 * from BackupPage.jsx. Enabled=false by default; nothing runs until an
 * admin explicitly turns it on for their own tenant.
 *
 * tbl_backup_history — one row per backup run (scheduled or manual), for
 * every tenant. Row count naturally bounded by each tenant's own
 * Retention_Count (see backupService.js's pruneOldBackups), not by a
 * migration-level cap.
 */
exports.up = async function (knex) {
  await knex.schema.createTable('tbl_tenant_backup_settings', (t) => {
    t.string('Tenant_ID', 20).primary().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.boolean('Enabled').defaultTo(false);
    t.integer('Interval_Minutes').defaultTo(15);
    t.integer('Retention_Count').defaultTo(96); // 96 x 15min = 24h of history kept by default
    t.timestamp('Last_Run_At').nullable();
    t.string('Last_Status', 20).nullable(); // 'success' | 'failed'
    t.text('Last_Error').nullable();
    t.string('Updated_By', 50).nullable();
    t.timestamp('Updated_Date').defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('tbl_backup_history', (t) => {
    t.increments('Backup_ID').primary();
    t.string('Tenant_ID', 20).notNullable().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.timestamp('Started_At').notNullable();
    t.timestamp('Finished_At').nullable();
    t.string('Status', 20).notNullable(); // 'running' | 'success' | 'failed'
    t.string('Trigger_Type', 20).notNullable().defaultTo('scheduled'); // 'scheduled' | 'manual'
    t.text('Sql_File_Path').nullable();
    t.text('Json_File_Path').nullable();
    t.bigInteger('Sql_Size_Bytes').nullable();
    t.bigInteger('Json_Size_Bytes').nullable();
    t.integer('Row_Count').nullable();
    t.integer('Table_Count').nullable();
    t.text('Error_Message').nullable();
    t.index(['Tenant_ID', 'Started_At']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('tbl_backup_history');
  await knex.schema.dropTableIfExists('tbl_tenant_backup_settings');
};

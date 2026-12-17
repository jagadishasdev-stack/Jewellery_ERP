/**
 * SMS Campaigns — the genuine gap found alongside Lucky Draw/Pawnbroking/
 * Insurance earlier: tbl_sms_gateway_config/tbl_sms_templates/tbl_sms_log
 * (migration 016) already give solid TRANSACTIONAL sending (OTP, due
 * reminders, one recipient at a time, triggered by a real event) — but
 * there was no way for staff to pick an audience (all customers, overdue
 * scheme members, birthdays this month, ...) and send ONE message to all
 * of them at once, with a record of who it went to and how many failed.
 *
 * Deliberately still DLT-compliant: a campaign sends through one of the
 * tenant's own already-registered templates (tbl_sms_templates — any
 * Purpose string, not just 'OTP'/'REMINDER'), never raw free text. That
 * table's existing (Tenant_ID, Purpose) design already lets a tenant
 * register as many distinct promotional templates as they want (e.g.
 * Purpose='Campaign_Diwali2026') — no schema change needed there.
 */
exports.up = async function (knex) {
  await knex.schema.createTable('tbl_sms_campaigns', (t) => {
    t.increments('Campaign_ID').primary();
    t.string('Tenant_ID', 20).notNullable()
      .references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    t.string('Name', 150).notNullable();
    t.string('Purpose', 30).notNullable(); // which of the tenant's own tbl_sms_templates rows this campaign sends
    t.string('Audience_Type', 30).notNullable(); // all_customers | outstanding_dues | birthday_month | anniversary_month | scheme_group
    t.jsonb('Audience_Params'); // e.g. { "groupId": 5 }
    t.jsonb('Variables'); // template placeholder substitutions, e.g. { "<1>": "Diwali Dhamaka" }
    t.integer('Total_Recipients').notNullable().defaultTo(0);
    t.integer('Sent_Count').notNullable().defaultTo(0);
    t.integer('Failed_Count').notNullable().defaultTo(0);
    t.string('Status', 20).notNullable().defaultTo('Sending'); // Sending | Completed | Failed
    t.string('Created_By', 100);
    t.timestamp('Created_Date', { useTz: true }).defaultTo(knex.fn.now());
    t.timestamp('Completed_Date', { useTz: true });
    t.index(['Tenant_ID', 'Created_Date'], 'idx_sms_campaigns_tenant_date');
  });

  // Ties each delivery log row back to the campaign that sent it, so a
  // campaign's detail view can show exactly who received it and who
  // failed — nullable, since the vast majority of log rows are ordinary
  // single-recipient transactional sends with no campaign at all.
  await knex.schema.alterTable('tbl_sms_log', (t) => {
    t.integer('Campaign_ID').nullable()
      .references('Campaign_ID').inTable('tbl_sms_campaigns').onDelete('SET NULL');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_sms_log', (t) => {
    t.dropColumn('Campaign_ID');
  });
  await knex.schema.dropTableIfExists('tbl_sms_campaigns');
};

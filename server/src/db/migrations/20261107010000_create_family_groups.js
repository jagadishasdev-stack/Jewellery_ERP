/**
 * Family Group Savings — lets several people (mobile numbers) pool
 * contributions toward ONE shared scheme enrollment, instead of each
 * person needing their own separate scheme membership. Modeled on
 * GOLD_SAVINGS_APP's Family module, but deliberately NOT a parallel
 * ledger/payment system: a family "contribution" is just a normal scheme
 * installment collection (same tbl_scheme_transactions row, same
 * recordSchemeCollection() accounting — see utils/schemeCollection.js),
 * tagged with WHICH family member actually paid it. That reuse is what
 * keeps this safe to add — no new money-movement code, only attribution.
 */
exports.up = async function (knex) {
  await knex.schema.createTable('tbl_family_groups', (t) => {
    t.increments('Group_ID').primary();
    t.string('Tenant_ID', 20).notNullable().references('Tenant_ID').inTable('tbl_tenant_master').onDelete('CASCADE');
    // The scheme enrollment this family group is pooling contributions
    // toward — always an existing member's own scheme, created by them.
    t.bigInteger('Member_ID').notNullable().references('Member_ID').inTable('tbl_scheme_members').onDelete('CASCADE');
    t.string('Group_Name', 100).notNullable();
    t.string('Invite_Code', 12).notNullable().unique();
    t.string('Status', 20).notNullable().defaultTo('Active'); // Active | Closed
    t.string('Created_By_Mobile', 20).notNullable();
    t.timestamp('Created_Date').defaultTo(knex.fn.now());
    t.index(['Tenant_ID', 'Member_ID']);
  });

  await knex.schema.createTable('tbl_family_members', (t) => {
    t.increments('Family_Member_ID').primary();
    t.integer('Group_ID').notNullable().references('Group_ID').inTable('tbl_family_groups').onDelete('CASCADE');
    t.string('Tenant_ID', 20).notNullable();
    t.string('Mobile', 20).notNullable();
    t.string('Member_Name', 100);
    t.string('Role', 20).notNullable().defaultTo('Contributor'); // Owner | Contributor
    t.string('Status', 20).notNullable().defaultTo('Active'); // Active | Left
    t.timestamp('Joined_Date').defaultTo(knex.fn.now());
    t.unique(['Group_ID', 'Mobile']);
  });

  // Nullable — a normal (non-family) collection leaves this null, exactly
  // as before this migration. Only set when the payment came through a
  // family group's own contribute flow.
  await knex.schema.alterTable('tbl_scheme_transactions', (t) => {
    t.integer('Contributed_By_Family_Member_ID')
      .references('Family_Member_ID').inTable('tbl_family_members').onDelete('SET NULL');
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_scheme_transactions', (t) => {
    t.dropColumn('Contributed_By_Family_Member_ID');
  });
  await knex.schema.dropTableIfExists('tbl_family_members');
  await knex.schema.dropTableIfExists('tbl_family_groups');
};

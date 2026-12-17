/**
 * tbl_tenant_rates lives in the control-plane DB and is read/written via
 * the plain control-plane connection (goldRate.js uses db/knex, never
 * tenantDb) — but its Branch_ID column carried a FOREIGN KEY straight
 * into this same control-plane DB's tbl_branch_master. That works for a
 * tenant whose data still lives in the shared control-plane DB, but a
 * tenant provisioned with its own DEDICATED database (MADHURI_SKHT is the
 * first) keeps its real tbl_branch_master rows there instead — Postgres
 * has no cross-database foreign keys, so this constraint could NEVER be
 * satisfied for such a tenant's real Branch_ID, and setting a
 * branch-specific gold rate for one always 500'd with "violates foreign
 * key constraint tbl_tenant_rates_branch_id_foreign" (found live:
 * POST /api/gold-rate/set with X-Branch-ID: MADHURI_SKHT_001).
 *
 * Dropping it, not redirecting it — the constraint was already unable to
 * do real integrity checking for every dedicated-DB tenant going
 * forward, and for a shared-control-plane-DB tenant the route's own
 * Tenant_ID scoping already prevents a cross-tenant branch id from being
 * written here in practice.
 */
exports.up = async function (knex) {
  const row = await knex('information_schema.table_constraints')
    .where({ constraint_name: 'tbl_tenant_rates_branch_id_foreign', table_name: 'tbl_tenant_rates' })
    .first();
  if (row) {
    await knex.schema.alterTable('tbl_tenant_rates', (t) => {
      t.dropForeign('Branch_ID', 'tbl_tenant_rates_branch_id_foreign');
    });
  }
};

exports.down = async function (knex) {
  await knex.schema.alterTable('tbl_tenant_rates', (t) => {
    t.foreign('Branch_ID', 'tbl_tenant_rates_branch_id_foreign').references('tbl_branch_master.Branch_ID');
  });
};

/**
 * Short numeric Login_Code — lets a user type "1" instead of "SA_MASTER" on
 * the login screen. Deliberately NOT named Store_ID: that name already means
 * something else entirely in this codebase (see auth.js's store-assets route
 * comment) — a numeric ID from the old, separate savings_app system, which
 * has no table in this database at all. Reusing that name here would be a
 * real landmine for the next person reading the code.
 *
 * Nullable + unique: existing tenants get backfilled below in creation
 * order (matches the "SA_MASTER is store 1" example this was requested
 * with); a tenant created before this migration that somehow has no code
 * yet just can't be logged into by number until one is assigned — logging
 * in by the full Tenant_ID always keeps working regardless.
 */
exports.up = async function (knex) {
  const hasCol = await knex.schema.hasColumn('tbl_tenant_master', 'Login_Code');
  if (!hasCol) {
    await knex.schema.alterTable('tbl_tenant_master', (t) => {
      t.integer('Login_Code').unique();
    });
  }

  const tenants = await knex('tbl_tenant_master').orderBy('Created_Date', 'asc').select('Tenant_ID', 'Login_Code');
  let next = 1;
  const taken = new Set(tenants.filter((t) => t.Login_Code != null).map((t) => t.Login_Code));
  for (const t of tenants) {
    if (t.Login_Code != null) continue;
    while (taken.has(next)) next++;
    await knex('tbl_tenant_master').where('Tenant_ID', t.Tenant_ID).update({ Login_Code: next });
    taken.add(next);
    next++;
  }
};

exports.down = async function (knex) {
  const hasCol = await knex.schema.hasColumn('tbl_tenant_master', 'Login_Code');
  if (hasCol) {
    await knex.schema.alterTable('tbl_tenant_master', (t) => {
      t.dropColumn('Login_Code');
    });
  }
};

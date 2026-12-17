/**
 * Provisions a brand-new, fully standalone LOCAL database for one shop's
 * own on-premise desktop install (see desktop/main.js's first-run setup
 * flow / desktop/resources/setup.html).
 *
 * Unlike provisionTenantDatabase in tenantProvisioning.js (the CLOUD path,
 * where a fresh tenant database copies its reference data from the
 * already-running control-plane database), a standalone local shop has no
 * control plane to copy from at all — this runs the app's own seed files
 * to create that reference data from scratch, then calls the exact same
 * seedTenantRecords() the cloud route uses, so both paths produce an
 * identical, already-tested starter dataset (roles, chart of accounts,
 * default modules, a head-office branch, one admin user).
 *
 * Deliberately only runs seed files 001/004/005 — 002 and 003 seed FOUR
 * FAKE DEMO CLIENT TENANTS with made-up data, built for this project's own
 * internal testing; never appropriate to inject into a real shop's
 * database.
 *
 * This machine's own Postgres connection details (`connection` below) are
 * reused as this install's DB_USER/DB_PASSWORD going forward — there is
 * exactly one database on this machine for this shop, so there is no
 * separate "admin" vs "app" credential to distinguish here.
 *
 * License_Expiry_Date is set ~100 years out: a standalone local install has
 * no cloud license server to check in with (see middleware/license.js —
 * it's a plain local-row date check, nothing external), so there is no
 * real "expiry" concept for this deployment mode.
 */
const { Client } = require('pg');
const knexLib = require('knex');
const path = require('path');
const { seedTenantRecords } = require('./tenantProvisioning');

const SAFE_SEED_FILES = [
  '001_seed_master_data.js',
  '004_seed_global_masters.js',
  '005_seed_sms_gateway_config.js',
];

async function databaseExists(connection, dbName) {
  const admin = new Client({ ...connection, database: 'postgres' });
  await admin.connect();
  try {
    const { rows } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    return rows.length > 0;
  } finally {
    await admin.end();
  }
}

async function createDatabase(connection, dbName) {
  const admin = new Client({ ...connection, database: 'postgres' });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }
}

async function dropDatabase(connection, dbName) {
  const admin = new Client({ ...connection, database: 'postgres' });
  await admin.connect();
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
  } finally {
    await admin.end();
  }
}

/**
 * @param {object} opts
 * @param {{host:string, port:number, user:string, password:string, ssl?:boolean}} opts.connection
 *   Local Postgres admin login on THIS machine (must already have Postgres
 *   installed and running — this never installs Postgres itself).
 * @param {string} opts.tenantId - this shop's own Store/Tenant ID; becomes part of the local database's name
 * @param {string} opts.companyName
 * @param {string} [opts.brandCode]
 * @param {string} [opts.city]
 * @param {string} opts.adminUsername
 * @param {string} opts.adminPassword
 * @returns {Promise<{tenantId:string, dbName:string, connection:object}>}
 */
async function setupLocalShop({ connection, tenantId, companyName, brandCode, city, adminUsername, adminPassword }) {
  const dbName = `JewelleryERP_${tenantId}`;

  if (await databaseExists(connection, dbName)) {
    throw new Error(`A database named "${dbName}" already exists on this machine — this Store/Tenant ID has already been set up here.`);
  }
  await createDatabase(connection, dbName);

  let knex;
  try {
    knex = knexLib({
      client: 'pg',
      connection: { ...connection, database: dbName },
      migrations: { directory: path.join(__dirname, '../db/migrations'), tableName: 'knex_migrations' },
      seeds: { directory: path.join(__dirname, '../db/seeds') },
      pool: { min: 1, max: 5 },
    });

    await knex.migrate.latest();
    for (const file of SAFE_SEED_FILES) {
      await knex.seed.run({ specific: file });
    }

    const tenantData = {
      Tenant_ID: tenantId,
      Company_Name: companyName,
      Brand_Code: brandCode || tenantId.replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase() || 'SHOP',
      License_Key: `LOCAL-${tenantId}-${Date.now().toString(36).toUpperCase()}`,
      License_Expiry_Date: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000),
      City: city || 'Bangalore',
      Business_Type: 'HYBRID',
    };

    const trx = await knex.transaction();
    try {
      // globalDb: knex (not trx) — tbl_role_master / tbl_invoice_template_master
      // were just seeded by 001 above, directly into this same database;
      // there is no separate control plane for a standalone local shop.
      await seedTenantRecords({
        trx, globalDb: knex, tenantData, adminUsername, adminPassword, createdBy: 'local-setup',
      });
      // A standalone local shop has no central IT team watching over it —
      // automatic backups default ON here (unlike the cloud path, where
      // BackupPage.jsx's own Enabled toggle stays off until an admin
      // opts in), so day-one is already covered rather than relying on
      // the shop owner to remember to turn it on later.
      await trx('tbl_tenant_backup_settings').insert({
        Tenant_ID: tenantId, Enabled: true, Interval_Minutes: 15, Retention_Count: 96,
      });
      await trx.commit();
    } catch (err) {
      await trx.rollback().catch(() => {});
      throw err;
    }

    return {
      tenantId,
      dbName,
      connection: { host: connection.host, port: connection.port, database: dbName, user: connection.user, password: connection.password },
    };
  } catch (err) {
    await dropDatabase(connection, dbName).catch(() => {});
    throw err;
  } finally {
    if (knex) await knex.destroy().catch(() => {});
  }
}

module.exports = { setupLocalShop };

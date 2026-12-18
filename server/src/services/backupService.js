/**
 * Backup service — generates a complete SQL dump + a complete JSON export
 * of one tenant's own data, together, every time it runs.
 *
 * Why not just `pg_dump`: this app is mid-migration to database-per-tenant
 * (see db/tenantDbResolver.js) — many tenants still share one physical
 * database, filtered by a Tenant_ID column, and a literal `pg_dump` of that
 * shared database would dump every OTHER tenant's data too. Generating the
 * SQL ourselves, scoped to `WHERE Tenant_ID = ...` on every tenant-owned
 * table (same table-discovery logic as the existing GET /backup/export
 * route), is correct for both a shared-DB tenant and a dedicated-DB tenant,
 * and keeps the two file formats — .sql and .json — built from the exact
 * same rows in the same run.
 *
 * No restore here, deliberately — same reasoning as the rest of this
 * codebase's backup code: a broken restore could destroy real production
 * data, and that needs its own careful, separately-reviewed effort.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const dayjs = require('dayjs');
const controlDb = require('../db/knex');
const { getTenantDb } = require('../db/tenantDbResolver');
const objectStorage = require('../utils/objectStorage');

const BATCH_SIZE = 500;

async function discoverTenantTables(db) {
  const cols = await db('information_schema.columns')
    .where({ table_schema: 'public', column_name: 'Tenant_ID' })
    .select('table_name');
  return cols.map((c) => c.table_name).sort();
}

// Dates round-trip through knex's `.toString()` using the LOCAL server
// timezone with no offset marker, which is ambiguous for anyone restoring
// on a different machine — converting to an explicit ISO/UTC string first
// makes every timestamp in the dump unambiguous.
function normalizeRow(row) {
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

async function runBackupForTenant(tenantId, triggerType = 'scheduled') {
  const startedAt = new Date();
  let historyId;
  try {
    const [inserted] = await controlDb('tbl_backup_history')
      .insert({ Tenant_ID: tenantId, Started_At: startedAt, Status: 'running', Trigger_Type: triggerType })
      .returning('Backup_ID');
    historyId = typeof inserted === 'object' ? inserted.Backup_ID : inserted;

    const db = await getTenantDb(tenantId);
    const tables = await discoverTenantTables(db);

    // Written to a scratch tmp dir first, then uploaded to R2 (see below) —
    // Render's free-tier filesystem is ephemeral, so nothing here is meant
    // to survive on local disk past this function returning.
    const stamp = dayjs(startedAt).format('YYYY-MM-DD_HH-mm-ss');
    const sqlPath = path.join(os.tmpdir(), `backup-${tenantId}-${stamp}.sql`);
    const jsonPath = path.join(os.tmpdir(), `backup-${tenantId}-${stamp}.json`);
    const sqlKey = `backups/${tenantId}/backup-${stamp}.sql`;
    const jsonKey = `backups/${tenantId}/backup-${stamp}.json`;

    const sqlStream = fs.createWriteStream(sqlPath, { mode: 0o600 });
    sqlStream.write(
      `-- Jewellery ERP backup — Tenant: ${tenantId}\n` +
      `-- Generated: ${startedAt.toISOString()}\n` +
      `-- ${tables.length} tables. Each INSERT is scoped to this tenant's own rows only.\n\n`
    );

    const jsonResult = { exportedAt: startedAt.toISOString(), tenantId, tables: {} };
    let totalRows = 0;

    for (const table of tables) {
      sqlStream.write(`-- Table: ${table}\n`);
      let offset = 0;
      let tableRowCount = 0;
      const rowsForJson = [];
      // eslint-disable-next-line no-constant-condition
      while (true) {
        let batch;
        try {
          batch = await db(table).where({ Tenant_ID: tenantId }).offset(offset).limit(BATCH_SIZE);
        } catch (err) {
          sqlStream.write(`-- skipped: ${err.message}\n`);
          break;
        }
        if (!batch.length) break;
        const normalized = batch.map(normalizeRow);
        sqlStream.write(db(table).insert(normalized).toString() + ';\n');
        rowsForJson.push(...normalized);
        tableRowCount += batch.length;
        offset += BATCH_SIZE;
        if (batch.length < BATCH_SIZE) break;
      }
      jsonResult.tables[table] = { rows: rowsForJson, count: tableRowCount };
      totalRows += tableRowCount;
      sqlStream.write('\n');
    }

    await new Promise((resolve, reject) => {
      sqlStream.end((err) => (err ? reject(err) : resolve()));
    });
    fs.chmodSync(sqlPath, 0o600);
    fs.writeFileSync(jsonPath, JSON.stringify(jsonResult, null, 2), { mode: 0o600 });

    const sqlSize = fs.statSync(sqlPath).size;
    const jsonSize = fs.statSync(jsonPath).size;

    await objectStorage.putPrivate(sqlKey, fs.readFileSync(sqlPath), 'application/sql');
    await objectStorage.putPrivate(jsonKey, fs.readFileSync(jsonPath), 'application/json');
    fs.unlinkSync(sqlPath);
    fs.unlinkSync(jsonPath);

    await controlDb('tbl_backup_history').where({ Backup_ID: historyId }).update({
      Finished_At: new Date(), Status: 'success',
      // These now hold R2 object keys (private bucket), not local paths.
      Sql_File_Path: sqlKey, Json_File_Path: jsonKey,
      Sql_Size_Bytes: sqlSize, Json_Size_Bytes: jsonSize,
      Row_Count: totalRows, Table_Count: tables.length,
    });

    await upsertRunStatus(tenantId, 'success', null);

    await pruneOldBackups(tenantId);

    return { success: true, sqlPath, jsonPath, totalRows, tableCount: tables.length };
  } catch (err) {
    if (historyId) {
      await controlDb('tbl_backup_history').where({ Backup_ID: historyId })
        .update({ Finished_At: new Date(), Status: 'failed', Error_Message: err.message }).catch(() => {});
    }
    await upsertRunStatus(tenantId, 'failed', err.message).catch(() => {});
    throw err;
  }
}

// Plain .update() silently no-ops if this tenant has never saved backup
// settings before (no row to match), so Last_Run_At/Last_Status would
// never actually get recorded for a manual "Backup Now" run before the
// admin visits the schedule settings at least once — insert-or-update
// instead, so the very first run (scheduled or manual) always lands.
async function upsertRunStatus(tenantId, status, error) {
  await controlDb('tbl_tenant_backup_settings')
    .insert({ Tenant_ID: tenantId, Last_Run_At: new Date(), Last_Status: status, Last_Error: error })
    .onConflict('Tenant_ID')
    .merge(['Last_Run_At', 'Last_Status', 'Last_Error']);
}

// Keeps only the most recent Retention_Count successful backups on disk
// (and in history) for a tenant — without this, a 15-minute schedule run
// forever would grow the backup folder without bound.
async function pruneOldBackups(tenantId) {
  const settings = await controlDb('tbl_tenant_backup_settings').where({ Tenant_ID: tenantId }).first();
  const retain = settings?.Retention_Count || 96;
  const old = await controlDb('tbl_backup_history')
    .where({ Tenant_ID: tenantId, Status: 'success' })
    .orderBy('Started_At', 'desc')
    .offset(retain);
  for (const row of old) {
    for (const key of [row.Sql_File_Path, row.Json_File_Path]) {
      if (key) {
        try { await objectStorage.deleteObject(objectStorage.PRIVATE_BUCKET, key); } catch (_) { /* best-effort cleanup */ }
      }
    }
    await controlDb('tbl_backup_history').where({ Backup_ID: row.Backup_ID }).del();
  }
}

module.exports = { runBackupForTenant, pruneOldBackups, discoverTenantTables };

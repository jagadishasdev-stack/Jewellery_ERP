/**
 * Backup scheduler — one lightweight tick every minute (not a separate
 * cron entry per tenant), checking every tenant with Enabled=true in
 * tbl_tenant_backup_settings for whether Interval_Minutes have passed
 * since Last_Run_At. Runs entirely in-process: only fires while this
 * Node server is actually running, same as the rest of the app.
 */
const controlDb = require('../db/knex');
const { runBackupForTenant } = require('./backupService');

const TICK_MS = 60 * 1000;
let timer = null;
const runningNow = new Set(); // Tenant_IDs currently mid-backup — never overlap a tenant's own runs

async function tick() {
  let due;
  try {
    due = await controlDb('tbl_tenant_backup_settings').where({ Enabled: true });
  } catch (err) {
    console.error('[backup-scheduler] failed to read settings:', err.message);
    return;
  }

  const now = Date.now();
  for (const row of due) {
    if (runningNow.has(row.Tenant_ID)) continue;
    const intervalMs = (row.Interval_Minutes || 15) * 60 * 1000;
    const lastRun = row.Last_Run_At ? new Date(row.Last_Run_At).getTime() : 0;
    if (now - lastRun < intervalMs) continue;

    runningNow.add(row.Tenant_ID);
    runBackupForTenant(row.Tenant_ID, 'scheduled')
      .then((r) => console.log(`[backup-scheduler] ${row.Tenant_ID}: ${r.totalRows} rows across ${r.tableCount} tables`))
      .catch((err) => console.error(`[backup-scheduler] ${row.Tenant_ID} failed:`, err.message))
      .finally(() => runningNow.delete(row.Tenant_ID));
  }
}

function startBackupScheduler() {
  if (timer) return; // already started
  timer = setInterval(() => { tick().catch(() => {}); }, TICK_MS);
  // Also check once shortly after boot, so a server restart doesn't wait
  // a full minute before the first due-check.
  setTimeout(() => { tick().catch(() => {}); }, 5000);
  console.log('[backup-scheduler] started — checking every 60s for tenants due a backup');
}

function stopBackupScheduler() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { startBackupScheduler, stopBackupScheduler };

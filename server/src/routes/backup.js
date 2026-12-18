/**
 * Backup — genuinely absent before (no backup/restore capability of any
 * kind existed anywhere in the codebase). Deliberately scoped to ONLY
 * the safe, non-destructive direction: an on-demand, read-only export of
 * this tenant's own data, downloadable as JSON. Restore is NOT built —
 * that's the genuinely risky direction on a live production system (a
 * broken restore could destroy real data), and there's no way to make
 * that safe without a much larger, carefully-reviewed effort this pass
 * didn't have scope for. Admin-gated (tenant_management) since this reads
 * every tenant-scoped table at once, unlike routine day-to-day actions.
 */
const router = require('express').Router();
const { body, validationResult } = require('express-validator');
const db = require('../db/tenantDb').tenantDb;
const controlDb = require('../db/knex');
const { sendSuccess, sendError, sendValidationError } = require('../utils/response');
const { authenticate, requirePermission } = require('../middleware/auth');
const { runBackupForTenant } = require('../services/backupService');
const objectStorage = require('../utils/objectStorage');

const ROW_CAP = 5000; // a hard cap per table, surfaced via `truncated`, not silent — only for the quick browser-download /export route below; the scheduled/manual disk backups below are deliberately uncapped

// ── GET /api/backup/tables — which tables this export covers, and how
// many rows each currently has for this tenant, before actually pulling
// any data. Lets an admin sanity-check size before exporting.
router.get('/tables', authenticate, requirePermission('tenant_management'), async (req, res) => {
  try {
    const cols = await db('information_schema.columns')
      .where({ table_schema: 'public', column_name: 'Tenant_ID' })
      .select('table_name');
    const tables = cols.map((c) => c.table_name).sort();
    const counts = await Promise.all(tables.map(async (t) => {
      try {
        const [{ count }] = await db(t).where({ Tenant_ID: req.user.tenantId }).count('* as count');
        return { table: t, rows: parseInt(count) };
      } catch {
        return { table: t, rows: null }; // table exists in the schema list but this tenant's DB shape differs — surfaced, not hidden
      }
    }));
    return sendSuccess(res, counts);
  } catch (err) {
    return sendError(res, 500, 'Failed to list backup tables.');
  }
});

// ── GET /api/backup/export — the actual data, one JSON array per table.
// Read-only, nothing here writes or deletes anything.
router.get('/export', authenticate, requirePermission('tenant_management'), async (req, res) => {
  try {
    const cols = await db('information_schema.columns')
      .where({ table_schema: 'public', column_name: 'Tenant_ID' })
      .select('table_name');
    const tables = cols.map((c) => c.table_name).sort();

    const result = { exportedAt: new Date().toISOString(), tenantId: req.user.tenantId, tables: {} };
    for (const table of tables) {
      try {
        const rows = await db(table).where({ Tenant_ID: req.user.tenantId }).limit(ROW_CAP + 1);
        result.tables[table] = { rows: rows.slice(0, ROW_CAP), truncated: rows.length > ROW_CAP };
      } catch (err) {
        result.tables[table] = { rows: [], truncated: false, error: err.message };
      }
    }
    res.setHeader('Content-Disposition', `attachment; filename="backup-${req.user.tenantId}-${Date.now()}.json"`);
    return sendSuccess(res, result);
  } catch (err) {
    return sendError(res, 500, 'Failed to export backup.');
  }
});

// ── Automated backup scheduling ─────────────────────────────────────────────
// Separate from /tables and /export above (those stay as a quick, uncapped-
// nothing-written-to-disk browser download) — this is the complete SQL+JSON
// pair written to disk on a schedule, see services/backupService.js.

const ALLOWED_INTERVALS = [15, 30, 60, 120, 360, 1440]; // minutes: 15m, 30m, 1h, 2h, 6h, 24h

// ─── GET /api/backup/settings ───────────────────────────────────────────────
router.get('/settings', authenticate, requirePermission('tenant_management'), async (req, res) => {
  try {
    const row = await controlDb('tbl_tenant_backup_settings').where({ Tenant_ID: req.user.tenantId }).first();
    return sendSuccess(res, {
      ...(row || {
        Tenant_ID: req.user.tenantId, Enabled: false, Interval_Minutes: 15, Retention_Count: 96,
        Last_Run_At: null, Last_Status: null, Last_Error: null,
      }),
      Backup_Dir: objectStorage.R2_ENABLED
        ? `${objectStorage.PRIVATE_BUCKET}/backups/${req.user.tenantId}`
        : `backups/${req.user.tenantId}`,
    });
  } catch (err) {
    return sendError(res, 500, 'Failed to load backup settings.');
  }
});

// ─── PUT /api/backup/settings ───────────────────────────────────────────────
router.put('/settings', authenticate, requirePermission('tenant_management'), [
  body('Enabled').isBoolean(),
  body('Interval_Minutes').isInt().custom((v) => ALLOWED_INTERVALS.includes(parseInt(v))),
  body('Retention_Count').isInt({ min: 5, max: 2000 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return sendValidationError(res, errors.array());

  try {
    const tenantId = req.user.tenantId;
    const { Enabled, Interval_Minutes, Retention_Count } = req.body;
    const existing = await controlDb('tbl_tenant_backup_settings').where({ Tenant_ID: tenantId }).first();
    const payload = {
      Enabled: !!Enabled, Interval_Minutes, Retention_Count,
      Updated_By: req.user.username, Updated_Date: new Date(),
    };
    let row;
    if (existing) {
      [row] = await controlDb('tbl_tenant_backup_settings').where({ Tenant_ID: tenantId }).update(payload).returning('*');
    } else {
      [row] = await controlDb('tbl_tenant_backup_settings').insert({ Tenant_ID: tenantId, ...payload }).returning('*');
    }
    return sendSuccess(res, row, 'Backup settings saved.');
  } catch (err) {
    return sendError(res, 500, 'Failed to save backup settings.');
  }
});

// ─── GET /api/backup/history ────────────────────────────────────────────────
router.get('/history', authenticate, requirePermission('tenant_management'), async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const rows = await controlDb('tbl_backup_history')
      .where({ Tenant_ID: req.user.tenantId })
      .orderBy('Started_At', 'desc')
      .limit(limit);
    return sendSuccess(res, rows);
  } catch (err) {
    return sendError(res, 500, 'Failed to load backup history.');
  }
});

// ─── POST /api/backup/run-now ───────────────────────────────────────────────
// Runs synchronously (the caller waits) since a complete tenant backup is
// normally fast — large tenants just take a bit longer, there's no risk in
// waiting for it like there would be for a destructive operation.
router.post('/run-now', authenticate, requirePermission('tenant_management'), async (req, res) => {
  try {
    const result = await runBackupForTenant(req.user.tenantId, 'manual');
    return sendSuccess(res, result, 'Backup completed.');
  } catch (err) {
    return sendError(res, 500, err.message || 'Backup failed.');
  }
});

// ─── GET /api/backup/download/:backupId/:format ─────────────────────────────
// Streams a previously-written .sql or .json file back from the private R2
// bucket (see services/backupService.js) — proxied through this
// authenticated route rather than a redirect to a signed URL, so the R2
// bucket itself never needs to be reachable directly or CORS-configured.
router.get('/download/:backupId/:format', authenticate, requirePermission('tenant_management'), async (req, res) => {
  try {
    const { backupId, format } = req.params;
    if (!['sql', 'json'].includes(format)) return sendError(res, 400, 'Format must be sql or json.');

    const row = await controlDb('tbl_backup_history')
      .where({ Backup_ID: backupId, Tenant_ID: req.user.tenantId }).first();
    if (!row) return sendError(res, 404, 'Backup not found.');

    const key = format === 'sql' ? row.Sql_File_Path : row.Json_File_Path;
    if (!key) return sendError(res, 404, 'Backup file no longer exists.');

    let buffer;
    try {
      buffer = await objectStorage.getObjectBuffer(objectStorage.PRIVATE_BUCKET, key);
    } catch {
      return sendError(res, 404, 'Backup file no longer exists.');
    }
    res.setHeader('Content-Disposition', `attachment; filename="${key.split('/').pop()}"`);
    res.setHeader('Content-Type', format === 'sql' ? 'application/sql' : 'application/json');
    return res.send(buffer);
  } catch (err) {
    return sendError(res, 500, 'Failed to download backup file.');
  }
});

module.exports = router;

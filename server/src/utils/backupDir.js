/**
 * Where automated backups get written on disk. Defaults to a dot-prefixed
 * ("secret"/hidden — not shown in Finder or a plain `ls` by default) folder
 * on this machine's Desktop, exactly as asked for. BACKUP_DIR overrides it —
 * on a real headless server deployment (no human-facing Desktop at all)
 * this MUST be set to a real writable path instead; it's read fresh each
 * call rather than cached, so setting it in .env before first use is enough.
 */
const path = require('path');
const os = require('os');
const fs = require('fs');

function getBackupRoot() {
  const root = process.env.BACKUP_DIR || path.join(os.homedir(), 'Desktop', '.jewellery_erp_secure_backups');
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  }
  return root;
}

function getTenantBackupDir(tenantId) {
  const dir = path.join(getBackupRoot(), tenantId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return dir;
}

module.exports = { getBackupRoot, getTenantBackupDir };

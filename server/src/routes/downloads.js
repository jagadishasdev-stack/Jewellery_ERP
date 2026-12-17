/**
 * Downloads — companion apps for this ERP (desktop + mobile), listed for
 * any logged-in tenant user to grab. `available` is computed from whether
 * the file actually exists in downloads/ at request time, not hardcoded —
 * so a newly-built installer shows up with zero code change, and one that
 * hasn't been built yet (e.g. Image App) honestly shows as unavailable
 * instead of offering a broken link.
 */
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { authenticate } = require('../middleware/auth');
const { sendSuccess } = require('../utils/response');
const { getDownloadsRoot } = require('../utils/downloadsDir');

const APPS = [
  {
    key: 'erp_desktop_mac', name: 'Jewellery ERP — Desktop', platform: 'macOS', group: 'desktop',
    description: 'The full ERP as a native desktop app for your counter PC.',
    file: 'JewelleryERP-mac.dmg', icon: 'desktop',
  },
  {
    key: 'erp_desktop_win', name: 'Jewellery ERP — Desktop', platform: 'Windows', group: 'desktop',
    description: 'The full ERP as a native desktop app for your counter PC.',
    file: 'JewelleryERP-win.exe', icon: 'desktop',
  },
  {
    key: 'jeweltagneon', name: 'StockPilot', platform: 'Android', group: 'mobile',
    description: 'RFID jewellery tag scanner — bulk stock scanning and verification on the shop floor.',
    file: 'JewelTagNeon.apk', icon: 'mobile',
  },
  {
    key: 'image_app', name: 'JewelSnap', platform: 'Android', group: 'mobile',
    description: 'Capture and attach product photos straight to each ornament in your catalog, plus quotations, exhibition mode and sold reports.',
    file: 'JewelleryERP-ImageApp.apk', icon: 'camera',
  },
];

router.get('/', authenticate, async (req, res) => {
  const items = APPS.map((app) => {
    if (!app.file) return { ...app, available: false, sizeBytes: null, downloadUrl: null };
    const filePath = path.join(getDownloadsRoot(), app.file);
    const exists = fs.existsSync(filePath);
    return {
      ...app,
      available: exists,
      sizeBytes: exists ? fs.statSync(filePath).size : null,
      downloadUrl: exists ? `/downloads/${app.file}` : null,
    };
  });
  return sendSuccess(res, items);
});

module.exports = router;

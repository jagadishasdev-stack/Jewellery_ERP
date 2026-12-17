const path = require('path');

// Normal server run: downloads/ lives next to the server source, same as
// uploadsDir.js's own pattern. Packaged desktop app: Electron's main
// process sets DOWNLOADS_DIR to the bundled resources location — NOT the
// same downloads/ folder the web server uses, since that one holds the
// desktop installers themselves (bundling those INTO the desktop app would
// make it contain a copy of itself). The desktop app instead bundles just
// the mobile app APKs under its own resources/downloads.
function getDownloadsRoot() {
  return process.env.DOWNLOADS_DIR || path.join(__dirname, '../../downloads');
}

module.exports = { getDownloadsRoot };

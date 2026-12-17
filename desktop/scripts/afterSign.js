/**
 * Ad-hoc code-signs the built macOS app. Without a paid Apple Developer ID
 * certificate, electron-builder simply skips signing entirely, which
 * leaves the app with NO signature at all — macOS Gatekeeper outright
 * rejects that ("no usable signature"), and a downloaded, quarantined
 * copy shows the confusing "app is damaged and can't be opened" dialog,
 * which reads like a broken build even though it isn't.
 *
 * Ad-hoc signing (no certificate needed, free) moves it to the lesser,
 * recoverable tier: "Apple could not verify this app is free of malware,"
 * with a real "Open Anyway" escape hatch in System Settings > Privacy &
 * Security — the standard, expected experience for an internally
 * distributed, non-notarized app.
 */
const { execSync } = require('child_process');

module.exports = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appPath = `${context.appOutDir}/${context.packager.appInfo.productFilename}.app`;
  execSync(`codesign --force --deep --sign - "${appPath}"`);
};

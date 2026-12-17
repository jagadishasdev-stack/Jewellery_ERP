const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const dotenv = require('dotenv');

app.setName('Jewellery ERP');

let mainWindow = null;
let serverProcess = null;

// ─── Resolve paths (dev: siblings on disk · packaged: copied into resources) ──
const isPackaged = app.isPackaged;
const serverEntry = isPackaged
  ? path.join(process.resourcesPath, 'server', 'src', 'index.js')
  : path.join(__dirname, '../server/src/index.js');
const clientDistDir = isPackaged
  ? path.join(process.resourcesPath, 'client-dist')
  : path.join(__dirname, '../client/dist');
const localShopSetupPath = isPackaged
  ? path.join(process.resourcesPath, 'server', 'src', 'utils', 'localShopSetup.js')
  : path.join(__dirname, '../server/src/utils/localShopSetup.js');
// Mobile app APKs only — NOT the desktop installers themselves (bundling
// those into the desktop app would make it contain a copy of itself).
const downloadsDir = isPackaged
  ? path.join(process.resourcesPath, 'downloads')
  : path.join(__dirname, '../server/downloads');

// ─── Per-machine config lives outside the (read-only, once installed) app dir ─
const userDataDir = app.getPath('userData');
const envPath = path.join(userDataDir, '.env');
const uploadsDir = path.join(userDataDir, 'uploads');

// A fresh install has no .env yet — that's exactly the signal used below
// to show the Shop Setup window first, instead of silently writing a
// template pointed at a database that was never actually created (the old
// behavior, which just assumed a manually pre-created "JewelleryERP" DB —
// see resources/env.template's own comment). Setup writes the real .env
// itself, via writeFinalEnv below, once a local database has genuinely
// been created for this shop.
function needsFirstRunSetup() {
  return !fs.existsSync(envPath);
}

// Called by the 'provision-local-shop' IPC handler once setupLocalShop()
// has actually created this shop's own database — fills in the template
// with its real connection details instead of the placeholder values.
function writeFinalEnv({ dbHost, dbPort, dbName, dbUser, dbPassword }) {
  const templatePath = isPackaged
    ? path.join(process.resourcesPath, 'env.template')
    : path.join(__dirname, 'resources/env.template');
  fs.mkdirSync(userDataDir, { recursive: true });
  let contents = fs.readFileSync(templatePath, 'utf8');
  contents = contents
    .replace(/JWT_SECRET=.*/, `JWT_SECRET=${crypto.randomBytes(48).toString('hex')}`)
    .replace(/JWT_REFRESH_SECRET=.*/, `JWT_REFRESH_SECRET=${crypto.randomBytes(48).toString('hex')}`)
    .replace(/^DB_HOST=.*/m, `DB_HOST=${dbHost}`)
    .replace(/^DB_PORT=.*/m, `DB_PORT=${dbPort}`)
    .replace(/^DB_NAME=.*/m, `DB_NAME=${dbName}`)
    .replace(/^DB_USER=.*/m, `DB_USER=${dbUser}`)
    .replace(/^DB_PASSWORD=.*/m, `DB_PASSWORD=${dbPassword}`);
  fs.writeFileSync(envPath, contents);
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
}

function ensureUserConfig() {
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
}

function waitForServer(port, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    (function poll() {
      http.get(`http://localhost:${port}/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        retry();
      }).on('error', retry);

      function retry() {
        if (Date.now() - start > timeoutMs) return reject(new Error('Server did not start in time.'));
        setTimeout(poll, 300);
      }
    })();
  });
}

function startServer() {
  ensureUserConfig();
  const userEnv = dotenv.parse(fs.readFileSync(envPath));
  const port = userEnv.PORT || '5000';

  // Run the server with Electron's own bundled Node runtime (no system Node required).
  serverProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ...userEnv,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: port,
      UPLOADS_DIR: uploadsDir,
      CLIENT_DIST_DIR: clientDistDir,
      DOWNLOADS_DIR: downloadsDir,
    },
    stdio: 'pipe',
  });

  serverProcess.stdout.on('data', (d) => console.log(`[server] ${d}`.trimEnd()));
  serverProcess.stderr.on('data', (d) => console.error(`[server] ${d}`.trimEnd()));
  serverProcess.on('exit', (code) => {
    if (code !== 0 && mainWindow) {
      dialog.showErrorBox(
        'Jewellery ERP stopped unexpectedly',
        `The background server exited (code ${code}).\n\n` +
        `Check that PostgreSQL is running and that the settings in\n${envPath}\nare correct, then restart the app.`
      );
    }
  });

  return { port };
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'Jewellery ERP',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Keep target="_blank" links (e.g. print/report tabs) in the OS browser, not a new Electron window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://localhost:${port}`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

// ─── First-run Shop Setup window ─────────────────────────────────────────────
let setupWindow = null;

function openSetupWindow() {
  setupWindow = new BrowserWindow({
    width: 640, height: 820, resizable: false,
    title: 'Jewellery ERP — Shop Setup',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload-setup.js'),
    },
  });
  setupWindow.setMenuBarVisibility(false);
  const setupHtmlPath = isPackaged
    ? path.join(process.resourcesPath, 'setup.html')
    : path.join(__dirname, 'resources/setup.html');
  setupWindow.loadFile(setupHtmlPath);
  setupWindow.on('closed', () => { setupWindow = null; });
}

// The actual provisioning work — creates this shop's own local Postgres
// database (see server/src/utils/localShopSetup.js), writes the real
// .env pointed at it, then hands off to the normal server+window startup
// exactly as an already-set-up install would do.
ipcMain.handle('provision-local-shop', async (_event, formData) => {
  try {
    ensureUserConfig();
    // eslint-disable-next-line global-require, import/no-dynamic-require
    const { setupLocalShop } = require(localShopSetupPath);
    const result = await setupLocalShop({
      connection: {
        host: formData.dbHost || 'localhost',
        port: parseInt(formData.dbPort) || 5432,
        user: formData.dbUser,
        password: formData.dbPassword,
      },
      tenantId: formData.tenantId,
      companyName: formData.companyName,
      brandCode: formData.brandCode,
      city: formData.city,
      adminUsername: formData.adminUsername,
      adminPassword: formData.adminPassword,
    });

    writeFinalEnv({
      dbHost: result.connection.host, dbPort: result.connection.port,
      dbName: result.connection.database, dbUser: result.connection.user,
      dbPassword: result.connection.password,
    });

    if (setupWindow) { setupWindow.close(); setupWindow = null; }
    await bootMainApp();

    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ─── Normal startup (server + main window) ──────────────────────────────────
async function bootMainApp() {
  const { port } = startServer();
  try {
    await waitForServer(port);
  } catch (err) {
    dialog.showErrorBox(
      'Could not start Jewellery ERP',
      `The background server did not respond on port ${port}.\n\n` +
      `Check that PostgreSQL is running and that the settings in\n${envPath}\nare correct, then restart the app.`
    );
    app.quit();
    return;
  }
  createWindow(port);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(port);
  });
}

Menu.setApplicationMenu(null);

app.whenReady().then(async () => {
  if (needsFirstRunSetup()) {
    openSetupWindow();
  } else {
    await bootMainApp();
  }
});

app.on('window-all-closed', () => app.quit());

app.on('before-quit', () => {
  if (serverProcess) serverProcess.kill();
});

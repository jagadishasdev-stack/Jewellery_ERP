/**
 * Preload for the first-run Setup window only (desktop/resources/setup.html).
 * The main app window (the real ERP UI, loaded from the local server over
 * http://) never gets this — it has no reason to touch Node/Postgres
 * directly, it's just a web page talking to its own local API. This one
 * window needs real file/DB access (creating a Postgres database, running
 * migrations) before any server/.env even exists, so it gets a narrow,
 * explicit bridge instead of nodeIntegration.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('erpSetup', {
  provision: (formData) => ipcRenderer.invoke('provision-local-shop', formData),
});

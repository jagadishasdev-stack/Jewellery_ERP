/**
 * dataMode middleware
 * ───────────────────
 * Reads the current Data_Mode from request header X-Data-Mode.
 * Injects req.dataMode (1, 2, or 3) into every request.
 * All route handlers read req.dataMode and filter queries accordingly.
 *
 * Modes (user-facing names — see contexts/DataModeContext.jsx; these
 * internal numeric values/identifiers are unchanged):
 *   1 = Practice Mode
 *   2 = Full Inventory  (Ctrl+F5 screen)
 *   3 = Sales Floor     (default, normal screen)
 */
const setDataMode = (req, res, next) => {
  const raw = parseInt(req.headers['x-data-mode'], 10);
  // Only allow 1, 2, 3 — default to 3 (Sales Floor)
  req.dataMode = [1, 2, 3].includes(raw) ? raw : 3;
  next();
};

module.exports = { setDataMode };

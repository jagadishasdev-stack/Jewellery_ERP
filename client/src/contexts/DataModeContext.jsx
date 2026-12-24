/**
 * DataModeContext — Three-screen inventory workspace
 * ─────────────────────────────────────────────
 * Mode 1 = Practice Mode    (dark blue theme, Ctrl+F12 toggle) — sandboxed test data
 * Mode 2 = Full Inventory   (red theme,       Ctrl+F5 toggle) — everything, including
 *                           stock hidden from the Sales Floor
 * Mode 3 = Sales Floor      (blue theme, default) — the shop-floor view; hidden
 *                           stock is never visible or findable here
 *
 * These are internal identifiers only (MODE.OFFICIAL/MODE.UNOFFICIAL, isOfficial/
 * isUnofficial, etc. below keep their original names on purpose, so existing
 * code/links/integrations built against them keep working) — the user-facing
 * labels are "Sales Floor" / "Full Inventory" / "Practice Mode", set in
 * MODE_CONFIG below.
 *
 * This is purely a stock-VISIBILITY control, not a separate ledger: every
 * sale, regardless of which screen it's made from, is the same real,
 * fully-reportable transaction — see dataModeFilter.js's applyStockVisibility
 * (stock reads only) vs. modeVal/withMode (left alone for transactional
 * tables) for exactly where the split does and doesn't apply, and
 * reports.js's /gstr1 and /gstr3b for why GST filing always covers every
 * sale regardless of visibility.
 *
 * No on-screen button — keyboard-only by design:
 *   Ctrl+F5    / Ctrl+Alt+F → toggle Full Inventory (back to Sales Floor if already elsewhere)
 *   Ctrl+F12   / Ctrl+Alt+P → toggle Practice       (back to Sales Floor if already elsewhere)
 *
 * The Ctrl+Alt+F/P combos exist because plain F5/F12 are swallowed by
 * macOS itself (mapped to brightness/Mission Control etc.) unless the user
 * holds `fn` too or has "Use F1, F2, etc. keys as standard function keys"
 * turned on — Ctrl+F5/F12 still work as-is (e.g. inside the desktop app,
 * which has no such interception), these are just a reliable alternative
 * for a plain browser tab on a Mac.
 *
 * None of the above is guaranteed on every client machine — a browser
 * extension (password manager, clipboard tool, etc.) can silently grab any
 * Ctrl+<key> combo before the page ever sees it, with no way for page JS to
 * detect or work around that. So there's also a THIRD, extension-proof way
 * in: a plain URL/bookmark — "/dashboard?erp_mode=practice",
 * "?erp_mode=full", or "?erp_mode=normal" — since a normal page navigation
 * can never be intercepted the way a keypress can. Save one of these as a
 * browser bookmark per machine and it always works, regardless of what
 * extensions are installed.
 *
 * Switching modes triggers an immediate hard navigation to the Dashboard so
 * every query refetches cleanly under the new X-Data-Mode header — no stale
 * state, and no risk of staying on a page that doesn't make sense in the
 * new mode.
 *
 * Every API call made through the apiClient in this context
 * automatically receives the X-Data-Mode header.
 */
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export const DataModeContext = createContext();

export const MODE = {
  DUMMY:      1,
  UNOFFICIAL: 2,
  OFFICIAL:   3,
};

export const MODE_CONFIG = {
  [MODE.DUMMY]: {
    label:       'Practice Mode',
    shortLabel:  'PRACTICE',
    description: 'Dummy / test data. Not real.',
    headerColor: '#93c5fd',   // dark blue theme
    headerBg:    '#0b1e3f',
    badgeColor:  '#dbeafe',
    badgeBg:     '#1e3a8a',
    borderColor: '#3b82f6',
    emoji:       '🎮',
  },
  [MODE.UNOFFICIAL]: {
    label:       'Full Inventory',
    shortLabel:  'FULL INVENTORY',
    description: 'Complete stock, including items hidden from the Sales Floor.',
    headerColor: '#dc2626',   // red
    headerBg:    '#fef2f2',
    badgeColor:  '#991b1b',
    badgeBg:     '#fee2e2',
    borderColor: '#f87171',
    emoji:       '🔴',
  },
  [MODE.OFFICIAL]: {
    label:       'Sales Floor',
    shortLabel:  'SALES FLOOR',
    description: 'The shop-floor view — hidden stock is never shown here.',
    headerColor: '#1d4ed8',   // blue
    headerBg:    '#eff6ff',
    badgeColor:  '#1e3a8a',
    badgeBg:     '#dbeafe',
    borderColor: '#93c5fd',
    emoji:       '🔵',
  },
};

const STORAGE_KEY = 'erp_data_mode';

export const DataModeProvider = ({ children }) => {
  // Persist mode across page refreshes (but not across browser sessions via sessionStorage)
  const [dataMode, setDataMode] = useState(() => {
    const stored = parseInt(sessionStorage.getItem(STORAGE_KEY), 10);
    return [1, 2, 3].includes(stored) ? stored : MODE.OFFICIAL;
  });

  // Persist to sessionStorage whenever mode changes
  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, String(dataMode));
  }, [dataMode]);

  // ── Keyboard shortcut handler ────────────────────────────────────────────────
  // Writes straight to sessionStorage and reloads immediately — no on-screen
  // button, no waiting on a React re-render, mode switch takes effect instantly.
  useEffect(() => {
    const switchAndReload = (targetMode) => {
      const current = parseInt(sessionStorage.getItem(STORAGE_KEY), 10) || MODE.OFFICIAL;
      const next = current === targetMode ? MODE.OFFICIAL : targetMode;
      sessionStorage.setItem(STORAGE_KEY, String(next));
      // Hard-navigate to the Dashboard rather than reloading whatever page you're
      // on — switching modes should always land you on a fresh, mode-appropriate
      // screen, not leave you staring at a page built for the old mode.
      window.location.href = '/dashboard';
    };

    const handleKeyDown = (e) => {
      // Ctrl+F12 or Ctrl+Alt+P → toggle Practice (1)
      if ((e.ctrlKey && e.key === 'F12') || (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        switchAndReload(MODE.DUMMY);
        return;
      }
      // Ctrl+F5 or Ctrl+Alt+F → toggle Unofficial (2)
      if ((e.ctrlKey && e.key === 'F5') || (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        switchAndReload(MODE.UNOFFICIAL);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // ── URL-based switch (bookmark-safe, extension-proof) ───────────────────────
  // Keyboard shortcuts above can be silently swallowed by a browser extension
  // (password managers, clipboard tools, etc. commonly grab Ctrl+<key> combos)
  // on a given machine — no page JS can detect or work around that. A normal
  // link/bookmark is a plain page navigation, not a keypress, so nothing can
  // intercept it: ".../dashboard?erp_mode=practice" / "?erp_mode=full" /
  // "?erp_mode=normal" always works, on every browser, with every extension.
  // Still keyboard-only in spirit — no visible on-screen toggle — just reached
  // via a saved bookmark/link instead of a key combo where that's unreliable.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const want = params.get('erp_mode');
    if (!want) return;
    const map = { practice: MODE.DUMMY, full: MODE.UNOFFICIAL, normal: MODE.OFFICIAL };
    const target = map[want];
    if (!target) return;
    const current = parseInt(sessionStorage.getItem(STORAGE_KEY), 10) || MODE.OFFICIAL;
    if (target !== current) {
      sessionStorage.setItem(STORAGE_KEY, String(target));
      window.location.href = '/dashboard';
      return;
    }
    // Already in the requested mode — just strip the param so a later refresh
    // of this same URL doesn't keep re-triggering the same work.
    const url = new URL(window.location.href);
    url.searchParams.delete('erp_mode');
    window.history.replaceState({}, '', url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchMode = useCallback((mode) => {
    if ([1, 2, 3].includes(mode)) setDataMode(mode);
  }, []);

  const config = MODE_CONFIG[dataMode];
  const isOfficial   = dataMode === MODE.OFFICIAL;
  const isUnofficial = dataMode === MODE.UNOFFICIAL;
  const isDummy      = dataMode === MODE.DUMMY;

  return (
    <DataModeContext.Provider value={{
      dataMode,
      switchMode,
      config,
      isOfficial,
      isUnofficial,
      isDummy,
      MODE,
      MODE_CONFIG,
    }}>
      {children}
    </DataModeContext.Provider>
  );
};

export const useDataMode = () => useContext(DataModeContext);

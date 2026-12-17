import { useState, useEffect, useCallback } from 'react';

// Per-device display/export preferences for the catalog image features —
// migrated from the Image App's AppSettingsContext (Capacitor Preferences
// there, localStorage here; both are genuinely per-device, not tenant
// policy, which is why this deliberately ISN'T a server-side table).
// "Require Admin Verification" and multi-branch list from the original
// were left out on purpose: the first is a real access-control policy
// that belongs server-side if it's ever enforced (not done here — this
// hook only stores the preference), and the second is superseded by the
// ERP's own branch system (BranchContext) rather than a parallel one.
const STORAGE_KEY = 'erp_image_settings';

const DEFAULTS = {
  showLogoOnExport: false,
  showWatermarkOnExport: false,
  cardShowGrossWeight: true,
  cardShowNetWeight: true,
  // true here (unlike Jewel Pic's own old default of false) — the ERP's
  // card already always showed this as a compact badge next to the item
  // type, and that's good, low-noise UX already shipped; wiring this
  // toggle in shouldn't silently take something useful away by default.
  cardShowPurity: true,
  pdfShowGrossWeight: true,
  pdfShowNetWeight: false,
  pdfShowPurity: false,
  pdfShowDesign: true,
  pdfShowMrp: false,
  stickerBackground: false,
  uploadImageQuality: 80, // 0-100, used when compressing before upload
};

export function useImageSettings() {
  const [settings, setSettings] = useState(DEFAULTS);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setSettings({ ...DEFAULTS, ...JSON.parse(raw) });
    } catch { /* corrupt/old value — fall back to defaults */ }
  }, []);

  const updateSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage unavailable — setting still applies for this session */ }
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* no-op */ }
    setSettings(DEFAULTS);
  }, []);

  return { settings, updateSettings, resetSettings };
}

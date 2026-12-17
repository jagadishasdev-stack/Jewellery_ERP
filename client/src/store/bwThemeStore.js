/**
 * bwThemeStore — personal "Black & White" display mode. A pure CSS
 * grayscale filter on <html>, not a color-token rewrite — the ERP has
 * hundreds of hardcoded colors across every screen (buttons, charts,
 * images, icons), so a token swap could never reach all of them. A
 * filter desaturates literally every pixel the browser paints, so the
 * whole app goes black & white in one shot regardless of how any given
 * component gets its color. Per-device via localStorage (like
 * navLayoutStore), available to every user and admin alike from their
 * own profile menu — not a tenant-wide push onto other people's screens.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const FILTER_ID = 'bw-theme-filter';

export const applyBwTheme = (enabled) => {
  const root = document.documentElement;
  if (enabled) {
    // Plain grayscale(1) alone just desaturates — on this light-background
    // UI that reads as washed-out light grey, not "black & white". Pulling
    // brightness down and contrast up darkens the mid-tones toward black
    // while keeping true whites and text legible.
    root.style.filter = 'grayscale(1) brightness(0.85) contrast(1.2)';
    root.setAttribute('data-bw-theme', 'on');
  } else {
    root.style.filter = '';
    root.removeAttribute('data-bw-theme');
  }
};

export const useBwThemeStore = create(
  persist(
    (set, get) => ({
      enabled: false,
      toggle: () => {
        const next = !get().enabled;
        applyBwTheme(next);
        set({ enabled: next });
      },
      // Re-applies the saved preference — called once on app start, since
      // the filter itself lives on the DOM node, not in CSS, so it doesn't
      // survive a hard reload on its own the way a persisted CSS var would.
      init: () => applyBwTheme(get().enabled),
    }),
    { name: FILTER_ID }
  )
);

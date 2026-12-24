import React, { useMemo } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider, App as AntApp } from 'antd';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import App from './App';
import { DataModeProvider } from './contexts/DataModeContext';
import { BranchProvider } from './contexts/BranchContext';
import { ShortcutProvider } from './contexts/ShortcutContext';
import { useUiThemeStore } from './store/uiThemeStore';
import { useBwThemeStore } from './store/bwThemeStore';
import './index.css';

dayjs.extend(relativeTime);

// The Black & White filter lives on the <html> node itself (see
// bwThemeStore), so a hard reload needs it re-applied from the saved
// preference before anything renders — a plain module-level call, not a
// React effect, so there's no first-paint flash of the normal-color theme.
useBwThemeStore.getState().init();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5 * 60 * 1000, retry: 1 },
  },
});

// ── Premium JewelSphere theme ─────────────────────────────────────────────────
// A function, not a static object — ThemedApp below rebuilds it whenever the
// tenant's saved theme (uiThemeStore, set from tbl_tenant_ui_theme) changes,
// so antd's own components (which read tokens at render time, not CSS vars)
// pick up the admin's font/color choice too.
const buildErpTheme = (theme) => {
  // Standard brand color is the sidebar's own navy tone — admins can still
  // override it anytime from Theme Settings (tbl_tenant_ui_theme).
  const primary = theme?.Primary_Color || '#1B2452';
  const fontFamily = theme?.Font_Family
    ? `'${theme.Font_Family}', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
    : "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const fontWeightStrong = theme?.Font_Weight ? Math.min(800, theme.Font_Weight + 100) : 600;
  const fontColor = theme?.Font_Color || '#1a1a2e';
  // Big Screen mode — Admin -> Theme Settings -> Screen Mode. Every field
  // gets taller/wider (controlHeight* below, plus componentSize="large" on
  // ConfigProvider itself in ThemedApp), and borders get thicker and a
  // visibly darker gray instead of near-invisible, so a field's edges are
  // obvious at a glance rather than blending into the page background.
  const isBig = theme?.Screen_Mode === 'Big';
  return {
  token: {
    colorPrimary:        primary,
    colorLink:           primary,
    colorLinkHover:      '#6FD4EE',
    fontFamily,
    fontSize:            isBig ? 17 : 15,
    fontSizeSM:          isBig ? 15 : 13,
    fontSizeLG:          isBig ? 20 : 17,
    fontWeightStrong,
    borderRadius:        8,
    borderRadiusLG:      10,
    borderRadiusSM:      6,
    borderRadiusXS:      4,
    colorBgBase:         '#ffffff',
    colorBgLayout:       '#F4F5F7',
    colorBgContainer:    '#ffffff',
    colorBorder:         isBig ? '#9AA1AC' : '#E8E8E8',
    colorBorderSecondary:isBig ? '#C2C8D1' : '#F0F0F0',
    colorText:           fontColor,
    colorTextSecondary:  '#666666',
    colorTextTertiary:   '#999999',
    lineWidth:           isBig ? 2 : 1,
    controlHeight:       isBig ? 46 : 36,
    controlHeightLG:     isBig ? 56 : 42,
    controlHeightSM:     isBig ? 38 : 28,
    padding:             isBig ? 20 : 16,
    paddingLG:           isBig ? 28 : 24,
    paddingSM:           isBig ? 14 : 12,
    margin:              16,
    marginLG:            24,
    marginSM:            12,
  },
  components: {
    Layout: {
      siderBg:  '#0D2630',
      headerBg: '#ffffff',
      bodyBg:   '#F4F5F7',
    },
    Menu: {
      // Transparent so the Sider's own --app-dark-grad surface (index.css)
      // shows through instead of a flat block — a submenu's own slightly-
      // darker panel still reads as "nested" against it via
      // darkSubMenuItemBg below. The sidebar surface is a deep navy glow,
      // so every text/tint token here is tuned for a DARK background
      // (light ink, light overlays).
      darkItemBg:              'transparent',
      darkSubMenuItemBg:       'rgba(0,0,0,0.18)',
      // A solid white pill for the active row — reads clearly against the
      // dark navy surface without needing a second hue.
      darkItemSelectedBg:      'rgba(255,255,255,0.92)',
      darkItemSelectedColor:   '#10173a',
      darkItemHoverBg:         'rgba(255,255,255,0.12)',
      darkItemHoverColor:      '#ffffff',
      // Bumped from 0.82/0.5 — against the dark submenu overlay
      // (darkSubMenuItemBg) non-selected items read as faint/illegible
      // rather than "subtly dimmed"; a billing sidebar needs every item
      // readable at a glance, not just the active one.
      darkItemColor:           'rgba(255,255,255,0.95)',
      darkGroupTitleColor:     'rgba(255,255,255,0.65)',
      // The horizontal header-layout menu bar (MainLayout.jsx) now sits on
      // the same dark navy surface as the header — AntD's own default for
      // this (`horizontalItemSelectedBg: colorPrimary`) would make the
      // selected item's highlight vanish into an identical-color bar, so
      // it gets the same white-pill treatment as the sidebar's selected row.
      horizontalItemSelectedBg:    'rgba(255,255,255,0.92)',
      horizontalItemSelectedColor: '#10173a',
      horizontalItemHoverColor:    '#ffffff',
      itemBorderRadius:        10,
      subMenuItemBorderRadius: 8,
      itemHeight:              44,
      itemMarginBlock:         3,
      itemMarginInline:        10,
      iconSize:                16,
      collapsedIconSize:       18,
    },
    Card: {
      borderRadiusLG: 10,
      boxShadow:      '0 1px 3px rgba(0,0,0,.08)',
    },
    Button: { borderRadius: 8, fontWeight: 500 },
    Table:  {
      borderRadius:  10,
      headerBg:      '#FAFAFA',
      headerColor:   '#555555',
      fontSize:       isBig ? 15 : 13,
      rowHoverBg:    '#E6FAFD',
      // Default border (colorBorderSecondary, #F0F0F0) was too faint once
      // `bordered` tables started being used for a clearer data grid —
      // darkened so row/column lines actually read as a grid. Big Screen
      // mode darkens it further, matching the rest of that mode's borders.
      borderColor:   isBig ? '#9AA1AC' : '#d1d5db',
    },
    Modal:      { borderRadiusLG: 12 },
    Drawer:     { borderRadiusLG: 12 },
    Input:      { borderRadius: 8, activeBorderColor: primary, hoverBorderColor: primary },
    Select:     { borderRadius: 8 },
    DatePicker: { borderRadius: 8 },
    Tag:        { borderRadius: 4, fontSize: isBig ? 13 : 11 },
    Form:       { labelFontSize: isBig ? 14 : 12, itemMarginBottom: isBig ? 18 : 14 },
    Alert:      { borderRadius: 8 },
  },
  };
};

// Rebuilds the antd theme whenever the tenant's saved UI theme changes —
// antd components read theme tokens at render time, so this must be a real
// React re-render, unlike index.css's CSS-variable-driven styling.
function ThemedApp() {
  const theme = useUiThemeStore((s) => s.theme);
  const erpTheme = useMemo(() => buildErpTheme(theme), [theme]);
  // Big Screen mode (Admin -> Theme Settings) — componentSize="large" is
  // antd's own built-in global sizing switch, so this alone already gets
  // every Button/Input/Select/DatePicker/etc. its "large" variant without
  // hand-tuning each one; the token overrides above layer thicker, more
  // visible borders and bigger text on top of that.
  const componentSize = theme?.Screen_Mode === 'Big' ? 'large' : 'middle';

  return (
    <ConfigProvider theme={erpTheme} componentSize={componentSize}>
      <AntApp>
        <BrowserRouter>
          <DataModeProvider>
            <BranchProvider>
              <ShortcutProvider>
                <App />
              </ShortcutProvider>
            </BranchProvider>
          </DataModeProvider>
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemedApp />
    </QueryClientProvider>
  </React.StrictMode>
);

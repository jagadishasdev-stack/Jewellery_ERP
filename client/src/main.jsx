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
  const primary = theme?.Primary_Color || '#3FC6E8';
  const fontFamily = theme?.Font_Family
    ? `'${theme.Font_Family}', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
    : "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const fontWeightStrong = theme?.Font_Weight ? Math.min(800, theme.Font_Weight + 100) : 600;
  const fontColor = theme?.Font_Color || '#1a1a2e';
  return {
  token: {
    colorPrimary:        primary,
    colorLink:           primary,
    colorLinkHover:      '#6FD4EE',
    fontFamily,
    fontSize:            14,
    fontSizeSM:          12,
    fontSizeLG:          16,
    fontWeightStrong,
    borderRadius:        8,
    borderRadiusLG:      10,
    borderRadiusSM:      6,
    borderRadiusXS:      4,
    colorBgBase:         '#ffffff',
    colorBgLayout:       '#F4F5F7',
    colorBgContainer:    '#ffffff',
    colorBorder:         '#E8E8E8',
    colorBorderSecondary:'#F0F0F0',
    colorText:           fontColor,
    colorTextSecondary:  '#666666',
    colorTextTertiary:   '#999999',
    controlHeight:       36,
    controlHeightLG:     42,
    controlHeightSM:     28,
    padding:             16,
    paddingLG:           24,
    paddingSM:           12,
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
      // Transparent so the Sider's own solid --gold surface (index.css)
      // shows through instead of a flat block — a submenu's own slightly-
      // darker panel still reads as "nested" against it via
      // darkSubMenuItemBg below. The sidebar surface is now the bright
      // brand color itself, so every text/tint token here is tuned for a
      // LIGHT background (dark ink, dark overlays) rather than the
      // white-on-near-black scheme a dark panel would use.
      darkItemBg:              'transparent',
      darkSubMenuItemBg:       'rgba(0,0,0,0.10)',
      // A solid white pill for the active row — reads clearly against the
      // brand-colored surface without needing a second hue.
      darkItemSelectedBg:      'rgba(255,255,255,0.9)',
      darkItemSelectedColor:   '#0D2630',
      darkItemHoverBg:         'rgba(255,255,255,0.22)',
      darkItemHoverColor:      '#0D2630',
      darkItemColor:           '#0D2630',
      darkGroupTitleColor:     'rgba(13,38,48,0.65)',
      // The horizontal header-layout menu bar (MainLayout.jsx) is now the
      // same --gold cyan as the bar itself — AntD's own default for this
      // (`horizontalItemSelectedBg: colorPrimary`) would make the selected
      // item's highlight vanish into an identical-color bar, so it gets
      // the same white-pill treatment as the sidebar's selected row.
      horizontalItemSelectedBg:    'rgba(255,255,255,0.9)',
      horizontalItemSelectedColor: '#0D2630',
      horizontalItemHoverColor:    '#0D2630',
      itemBorderRadius:        10,
      subMenuItemBorderRadius: 8,
      itemHeight:              42,
      itemMarginBlock:         3,
      itemMarginInline:        10,
      iconSize:                15,
      collapsedIconSize:       17,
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
      fontSize:       13,
      rowHoverBg:    '#E6FAFD',
      // Default border (colorBorderSecondary, #F0F0F0) was too faint once
      // `bordered` tables started being used for a clearer data grid —
      // darkened so row/column lines actually read as a grid.
      borderColor:   '#d1d5db',
    },
    Modal:      { borderRadiusLG: 12 },
    Drawer:     { borderRadiusLG: 12 },
    Input:      { borderRadius: 8 },
    Select:     { borderRadius: 8 },
    DatePicker: { borderRadius: 8 },
    Tag:        { borderRadius: 4, fontSize: 11 },
    Form:       { labelFontSize: 12, itemMarginBottom: 14 },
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

  return (
    <ConfigProvider theme={erpTheme}>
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

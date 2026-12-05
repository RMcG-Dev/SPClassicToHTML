/**
 * Sample theme inputs for template tests (WS-M). Plain values in the shape the UI reads from the
 * SPFx ThemeProvider (F-11). Fictional; no tenant data. Sites use contoso.sharepoint.com.
 */
import type { IThemeInput } from '../../src/contracts/toolkit';

/** Fluent UI v8 default (SharePoint "Blue"), as ThemeProvider would supply it. */
export const FLUENT_DEFAULT_LIGHT: IThemeInput = {
  siteUrl: 'https://contoso.sharepoint.com/sites/intranet',
  isInverted: false,
  palette: {
    themePrimary: '#0078d4',
    themeLighterAlt: '#eff6fc',
    themeLighter: '#deecf9',
    themeLight: '#c7e0f4',
    themeTertiary: '#71afe5',
    themeSecondary: '#2b88d8',
    themeDarkAlt: '#106ebe',
    themeDark: '#005a9e',
    themeDarker: '#004578',
    neutralLighterAlt: '#faf9f8',
    neutralLighter: '#f3f2f1',
    neutralLight: '#edebe9',
    neutralQuaternaryAlt: '#e1dfdd',
    neutralQuaternary: '#d2d0ce',
    neutralTertiaryAlt: '#c8c6c4',
    neutralTertiary: '#a19f9d',
    neutralSecondary: '#605e5c',
    neutralPrimaryAlt: '#3b3a39',
    neutralPrimary: '#323130',
    neutralDark: '#201f1e',
    black: '#000000',
    white: '#ffffff'
  },
  fonts: {
    body: "'Segoe UI Web (West European)', 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', sans-serif"
  }
};

/** A dark (inverted) theme: neutrals reversed, white is the page background. */
export const DARK_INVERTED: IThemeInput = {
  siteUrl: 'https://contoso.sharepoint.com/sites/dark',
  isInverted: true,
  palette: {
    themePrimary: '#3a96dd',
    themeLighterAlt: '#020609',
    themeLighter: '#091823',
    themeLight: '#112d43',
    themeTertiary: '#235a85',
    themeSecondary: '#3385c3',
    themeDarkAlt: '#4ba0e1',
    themeDark: '#65aee6',
    themeDarker: '#8ac2ec',
    neutralLighterAlt: '#262626',
    neutralLighter: '#2f2f2f',
    neutralLight: '#3d3d3d',
    neutralQuaternaryAlt: '#464646',
    neutralQuaternary: '#4d4d4d',
    neutralTertiaryAlt: '#6b6b6b',
    neutralTertiary: '#c8c8c8',
    neutralSecondary: '#d0d0d0',
    neutralPrimaryAlt: '#dadada',
    neutralPrimary: '#ffffff',
    neutralDark: '#f4f4f4',
    black: '#f8f8f8',
    white: '#1e1e1e'
  },
  semanticColors: { bodyBackground: '#1e1e1e', bodyText: '#ffffff' },
  fonts: { body: 'Segoe UI' }
};

/** High contrast palette: black background, white text, yellow accents. */
export const HIGH_CONTRAST: IThemeInput = {
  isInverted: true,
  palette: {
    themePrimary: '#ffff00',
    themeDarkAlt: '#ffff00',
    themeDark: '#ffff00',
    themeDarker: '#ffff00',
    neutralPrimary: '#ffffff',
    neutralSecondary: '#ffffff',
    neutralLight: '#ffffff',
    neutralLighter: '#000000',
    black: '#ffffff',
    white: '#000000'
  },
  semanticColors: {
    bodyBackground: '#000000',
    bodyText: '#ffffff',
    link: '#ffff00',
    primaryButtonBackground: '#ffff00',
    primaryButtonText: '#000000',
    cardBackground: '#000000',
    focusBorder: '#ffff00'
  }
};

/** A poor brand theme: light yellow primary with white button text and pale grey text. */
export const BAD_BRAND: IThemeInput = {
  siteUrl: 'https://contoso.sharepoint.com/sites/brand',
  palette: {
    themePrimary: '#fff59d',
    themeDarkAlt: '#fff176',
    themeDark: '#ffee58',
    themeDarker: '#fdd835',
    neutralPrimary: '#bbbbbb',
    neutralSecondary: '#cccccc',
    neutralLighter: '#eeeeee',
    white: '#ffffff'
  },
  semanticColors: { primaryButtonText: '#ffffff', cardBackground: '#fffde7', focusBorder: '#fff9c4' },
  brandFontVariables: {
    '--fontFamilyCustomFont100': 'Contoso Sans',
    '--fontFamilyCustomFont1000': '"Contoso Display", serif'
  }
};

/** A teal theme (SharePoint "Teal"-like values). */
export const TEAL: IThemeInput = {
  siteUrl: 'https://contoso.sharepoint.com/sites/teal',
  palette: {
    themePrimary: '#03787c',
    themeLighterAlt: '#f0f9fa',
    themeLighter: '#c5e9ea',
    themeLight: '#98d6d8',
    themeTertiary: '#49aeb1',
    themeSecondary: '#13898d',
    themeDarkAlt: '#026d70',
    themeDark: '#025c5f',
    themeDarker: '#014446',
    neutralLighterAlt: '#f8f8f8',
    neutralLighter: '#f4f4f4',
    neutralLight: '#eaeaea',
    neutralQuaternaryAlt: '#dadada',
    neutralQuaternary: '#d0d0d0',
    neutralTertiaryAlt: '#c8c8c8',
    neutralTertiary: '#a6a6a6',
    neutralSecondary: '#666666',
    neutralPrimaryAlt: '#3c3c3c',
    neutralPrimary: '#333333',
    neutralDark: '#212121',
    black: '#1c1c1c',
    white: '#ffffff'
  },
  fonts: { body: 'Segoe UI', heading: 'Georgia, serif' }
};

export const SAMPLE_THEMES: [string, IThemeInput][] = [
  ['fluent-default-light', FLUENT_DEFAULT_LIGHT],
  ['dark-inverted', DARK_INVERTED],
  ['high-contrast', HIGH_CONTRAST],
  ['bad-brand', BAD_BRAND],
  ['teal', TEAL],
  ['empty (no theme)', {}]
];

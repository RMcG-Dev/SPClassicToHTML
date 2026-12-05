/**
 * Fallback values for theme tokens (D-038, F-11).
 *
 * FLUENT_LIGHT_PALETTE is the Fluent UI v8 DefaultPalette (@fluentui/theme), which is also the
 * SharePoint "Blue" default theme. FLUENT_DARK_PALETTE is used only when the input says the theme is
 * inverted (dark) but slots are missing: it is our own dark ramp in the shape the Fluent UI Theme
 * Designer produces (primary #2899f5, text #ffffff, background #1f1f1f); it is not an official
 * Microsoft theme. In an inverted Fluent theme the neutral ramp is reversed: 'white' is the page
 * background and 'neutralPrimary' is the (light) body text.
 */
import type { ThemePaletteSlot } from '../../../contracts/toolkit';

export const PALETTE_SLOTS: ThemePaletteSlot[] = [
  'themePrimary',
  'themeLighterAlt',
  'themeLighter',
  'themeLight',
  'themeTertiary',
  'themeSecondary',
  'themeDarkAlt',
  'themeDark',
  'themeDarker',
  'neutralLighterAlt',
  'neutralLighter',
  'neutralLight',
  'neutralQuaternaryAlt',
  'neutralQuaternary',
  'neutralTertiaryAlt',
  'neutralTertiary',
  'neutralSecondary',
  'neutralPrimaryAlt',
  'neutralPrimary',
  'neutralDark',
  'black',
  'white'
];

export const FLUENT_LIGHT_PALETTE: Record<ThemePaletteSlot, string> = {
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
};

export const FLUENT_DARK_PALETTE: Record<ThemePaletteSlot, string> = {
  themePrimary: '#2899f5',
  themeLighterAlt: '#020609',
  themeLighter: '#091823',
  themeLight: '#112d43',
  themeTertiary: '#215a86',
  themeSecondary: '#3086c9',
  themeDarkAlt: '#3ea2f5',
  themeDark: '#5cb1f7',
  themeDarker: '#88c6f9',
  neutralLighterAlt: '#282828',
  neutralLighter: '#313131',
  neutralLight: '#3f3f3f',
  neutralQuaternaryAlt: '#484848',
  neutralQuaternary: '#4f4f4f',
  neutralTertiaryAlt: '#6d6d6d',
  neutralTertiary: '#c8c8c8',
  neutralSecondary: '#d0d0d0',
  neutralPrimaryAlt: '#dadada',
  neutralPrimary: '#ffffff',
  neutralDark: '#f4f4f4',
  black: '#f8f8f8',
  white: '#1f1f1f'
};

/** Fluent UI v8 error text colours (light: #a4262c; dark: #f1707b). */
export const ERROR_TEXT = { light: '#a4262c', dark: '#f1707b' };

/**
 * Fluent UI v8 type ramp (FontSizes): small 12px, medium 14px, large 18px, xLarge 20px,
 * xxLarge 28px, superLarge 42px. Fixed: SharePoint themes do not change font sizes.
 */
export const FONT_SIZES = {
  small: '12px',
  medium: '14px',
  large: '18px',
  xLarge: '20px',
  xxLarge: '28px',
  superLarge: '42px'
};

/**
 * Appended to every font family: font files cannot load inside an HTML page (CSP font-src data: blob:,
 * F-10), so a named theme or Brand Center font only shows when the viewer's device has it installed.
 */
export const SYSTEM_FONT_STACK =
  '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", sans-serif';
export const MONOSPACE_FONT_STACK = 'Consolas, "Courier New", monospace';

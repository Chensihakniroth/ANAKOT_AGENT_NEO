/**
 * Built-in desktop themes. Names match the CLI skins / dashboard presets.
 * Add new themes here — no code changes needed elsewhere.
 *
 * The palette-bearing skins (catppuccin, everforest) are forks of their VS Code
 * originals, converted by `buildThemeFromMarketplace` (see ./install.ts) from
 * the extensions below — the same path a Marketplace import takes, so each is
 * identical to installing the extension by hand and costs the user neither the
 * download nor the install step.
 *
 *   catppuccin ← Catppuccin.catppuccin-vsc    (Latte / Mocha)
 *   everforest ← sainnhe.everforest
 *
 * Re-convert marketplace forks from the upstream extension rather than
 * hand-editing hexes; hand edits drift from upstream silently and can't be
 * re-derived.
 */

import { THEME_PRESET_PALETTES } from '@anakot/shared'

import { EMOJI_FALLBACK, THAI_SANS_FALLBACK } from './font-stacks'
import { portalTheme } from './portal'
import type { DesktopTheme, DesktopThemeTypography } from './types'

export { EMOJI_FALLBACK, THAI_SANS_FALLBACK } from './font-stacks'

const SYSTEM_SANS =
  '"Segoe WPC", "Segoe UI", -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", ' +
  `${THAI_SANS_FALLBACK}, system-ui, sans-serif, ` +
  EMOJI_FALLBACK
// Keep the bundled JetBrains Mono first in every mono fallback chain. Several
// theme display fonts (Courier Prime, IBM Plex Mono) do not cover Vietnamese /
// Latin Extended glyphs; falling directly to platform UI fonts makes code
// blocks visibly non-monospace. JetBrains Mono is bundled with the app and
// covers those glyphs, while the Linux fallbacks catch distros without it.
const SYSTEM_MONO =
  '"JetBrains Mono", "Cascadia Code", "Cascadia Mono", "DejaVu Sans Mono", "Liberation Mono", "Noto Sans Mono", ' +
  '"Noto Mono", "SF Mono", ui-monospace, Menlo, Monaco, Consolas, monospace, ' +
  EMOJI_FALLBACK

export const DEFAULT_TYPOGRAPHY: DesktopThemeTypography = { fontSans: SYSTEM_SANS, fontMono: SYSTEM_MONO }

/** Catppuccin — Latte in light, Mocha in dark (Catppuccin.catppuccin-vsc). */
export const catppuccinTheme: DesktopTheme = {
  name: 'catppuccin',
  label: 'Catppuccin',
  description: 'Soothing pastels — Latte and Mocha',
  ...THEME_PRESET_PALETTES.catppuccin,
  terminal: {
    foreground: '#4c4f69',
    cursor: '#dc8a78',
    selectionBackground: '#acb0be',
    black: '#5c5f77',
    red: '#d20f39',
    green: '#40a02b',
    yellow: '#df8e1d',
    blue: '#1e66f5',
    magenta: '#ea76cb',
    cyan: '#179299',
    white: '#acb0be',
    brightBlack: '#6c6f85',
    brightRed: '#de293e',
    brightGreen: '#49af3d',
    brightYellow: '#eea02d',
    brightBlue: '#456eff',
    brightMagenta: '#fe85d8',
    brightCyan: '#2d9fa8',
    brightWhite: '#bcc0cc'
  },
  darkTerminal: {
    foreground: '#cdd6f4',
    cursor: '#f5e0dc',
    selectionBackground: '#585b70',
    black: '#45475a',
    red: '#f38ba8',
    green: '#a6e3a1',
    yellow: '#f9e2af',
    blue: '#89b4fa',
    magenta: '#f5c2e7',
    cyan: '#94e2d5',
    white: '#a6adc8',
    brightBlack: '#585b70',
    brightRed: '#f37799',
    brightGreen: '#89d88b',
    brightYellow: '#ebd391',
    brightBlue: '#74a8fc',
    brightMagenta: '#f2aede',
    brightCyan: '#6bd7ca',
    brightWhite: '#bac2de'
  }
}

/** Everforest — warm, low-contrast forest greens (sainnhe.everforest). */
export const everforestTheme: DesktopTheme = {
  name: 'everforest',
  label: 'Everforest',
  description: 'Warm, low-contrast forest greens',
  ...THEME_PRESET_PALETTES.everforest,
  terminal: {
    foreground: '#5c6a72',
    cursor: '#5c6a72',
    black: '#5c6a72',
    red: '#f85552',
    green: '#8da101',
    yellow: '#dfa000',
    blue: '#3a94c5',
    magenta: '#df69ba',
    cyan: '#35a77c',
    white: '#939f91',
    brightBlack: '#5c6a72',
    brightRed: '#f85552',
    brightGreen: '#8da101',
    brightYellow: '#dfa000',
    brightBlue: '#3a94c5',
    brightMagenta: '#df69ba',
    brightCyan: '#35a77c',
    brightWhite: '#f4f0d9'
  },
  darkTerminal: {
    foreground: '#d3c6aa',
    cursor: '#d3c6aa',
    black: '#343f44',
    red: '#e67e80',
    green: '#a7c080',
    yellow: '#dbbc7f',
    blue: '#7fbbb3',
    magenta: '#d699b6',
    cyan: '#83c092',
    white: '#d3c6aa',
    brightBlack: '#859289',
    brightRed: '#e67e80',
    brightGreen: '#a7c080',
    brightYellow: '#dbbc7f',
    brightBlue: '#7fbbb3',
    brightMagenta: '#d699b6',
    brightCyan: '#83c092',
    brightWhite: '#d3c6aa'
  }
}

/**
 * Noir — pure black and graphite, every surface a true neutral. Dark is the reason it exists:
 * #000000 window canvas, #09090b stage and sidebar, #141416 floating surfaces, with no hue mixed
 * into any of them. The light pair is the same discipline at the other end (white window, zinc
 * neutrals). It is a custom skin like every non-Portal theme, so the redesign paints it from these
 * seeds through [data-custom-skin] with no special case.
 */
export const noirTheme: DesktopTheme = {
  name: 'noir',
  label: 'Noir',
  description: 'Pure black and graphite — a true neutral, zero tint',
  colors: {
    background: '#fafafa',
    foreground: '#181818',
    card: '#ffffff',
    cardForeground: '#181818',
    muted: '#f4f4f4',
    mutedForeground: '#525252',
    popover: '#ffffff',
    popoverForeground: '#181818',
    primary: '#181818',
    primaryForeground: '#fafafa',
    secondary: '#e4e4e4',
    secondaryForeground: '#181818',
    accent: '#f4f4f4',
    accentForeground: '#181818',
    border: '#d4d4d4',
    input: '#e4e4e4',
    ring: '#181818',
    destructive: '#b91c1c',
    destructiveForeground: '#ffffff',
    sidebarBackground: '#f4f4f4',
    sidebarBorder: '#e4e4e4',
    userBubble: '#f4f4f4',
    userBubbleBorder: '#e4e4e4'
  },
  darkColors: {
    background: '#09090b',
    foreground: '#f5f5f5',
    card: '#101010',
    cardForeground: '#f5f5f5',
    muted: '#181818',
    mutedForeground: '#a1a1a1',
    popover: '#141416',
    popoverForeground: '#f5f5f5',
    primary: '#fafafa',
    primaryForeground: '#09090b',
    secondary: '#1f1f1f',
    secondaryForeground: '#e4e4e4',
    accent: '#232323',
    accentForeground: '#f5f5f5',
    border: '#272727',
    input: '#333333',
    ring: '#fafafa',
    destructive: '#f87171',
    destructiveForeground: '#09090b',
    sidebarBackground: '#09090b',
    sidebarBorder: '#1f1f1f',
    userBubble: '#141416',
    userBubbleBorder: '#141416'
  },
  // The redesign's window canvas (rails and band) is the one surface the theme's background seed does
  // not reach: Portal supplies it as --portal-skin-window and Noir keeps the promise of its name.
  customCSS: `
    :root {
      --portal-skin-window: #ffffff;
    }
    :root.dark {
      --portal-skin-window: #000000;
    }
  `
}

/** Night City — Cyberpunk 2077: electric pink, ice-white light, cyan/yellow neon on midnight navy. */
export const cyberpunkTheme: DesktopTheme = {
  name: 'cyberpunk',
  label: 'Cyberpunk',
  description: 'Night City — neon pink and ice-white light on midnight navy',
  ...THEME_PRESET_PALETTES.cyberpunk,
  darkTerminal: {
    foreground: '#f0fbff',
    cursor: '#ff2a9d',
    selectionBackground: '#3a0f33',
    black: '#0e1328',
    red: '#ff4d6d',
    green: '#3df5b0',
    yellow: '#f2f52b',
    blue: '#2e9bff',
    magenta: '#ff2a9d',
    cyan: '#00e5ff',
    white: '#dce9ff',
    brightBlack: '#5a6a8c',
    brightRed: '#ff6b86',
    brightGreen: '#6bffc8',
    brightYellow: '#fff56b',
    brightBlue: '#6bb8ff',
    brightMagenta: '#ff6bc4',
    brightCyan: '#6beeff',
    brightWhite: '#ffffff'
  },
  typography: {
    fontMono: `"Courier New", Courier, ${SYSTEM_MONO}`,
    fontSans: `"Courier New", Courier, ${THAI_SANS_FALLBACK}, ${SYSTEM_MONO}`
  }
}

/**
 * EVA-01 — Evangelion Unit-01: purple armor, neon-green highlights, warm cream
 * light. Two palettes, one identity.
 *
 * The app keeps following the OS (`system` is the mode default), but each
 * appearance is EVA rather than upstream's white/blue: the dark end is the
 * installer's measured canvas, the light end is the same armor lit — pale
 * lavender surfaces and deep purple ink, never a white sheet. Both are supplied
 * explicitly, because `paletteFor` synthesises a pale variant from the dark
 * palette when `darkColors` is absent, which would drift off-brand.
 *
 * Palette source: purple2 `#523874` (armor), purple1 `#711f8c` (armor
 * highlight), green0 `#33ff00` (neon), black0 `#1f1d1c` (joints). The neon is
 * darkened to `#1f7000` in light, where #33ff00 cannot clear AA on a pale
 * surface. Measured: dark body 10.0:1 / secondary 6.6:1 / neon 8.9:1; light body
 * 15.0:1 / secondary 5.7:1 / green 5.5:1.
 */
const EVA_DARK_COLORS = {
  background: '#402d59',
  foreground: '#ffe6cb',
  card: '#4a3170',
  cardForeground: '#ffe6cb',
  muted: '#523874',
  mutedForeground: '#c9badb',
  popover: '#4a3170',
  popoverForeground: '#ffe6cb',
  primary: '#ffe6cb',
  primaryForeground: '#402d59',
  secondary: '#711f8c',
  secondaryForeground: '#ffe6cb',
  accent: '#711f8c',
  accentForeground: '#ffe6cb',
  border: '#5d3f80',
  input: '#5d3f80',
  ring: '#33ff00',
  midground: '#33ff00',
  destructive: '#c0473a',
  destructiveForeground: '#fef2f2',
  sidebarBackground: '#35244a',
  sidebarBorder: '#5d3f80',
  userBubble: '#54387c',
  userBubbleBorder: '#711f8c'
}

const EVA_LIGHT_COLORS = {
  background: '#f5eef8',
  foreground: '#241533',
  card: '#fbf7fd',
  cardForeground: '#241533',
  muted: '#e9dff2',
  mutedForeground: '#6b5580',
  popover: '#fbf7fd',
  popoverForeground: '#241533',
  primary: '#711f8c',
  primaryForeground: '#fdf7ff',
  secondary: '#e9dff2',
  secondaryForeground: '#241533',
  accent: '#efe3f6',
  accentForeground: '#241533',
  border: '#d6c5e4',
  input: '#d6c5e4',
  ring: '#711f8c',
  midground: '#1f7000',
  destructive: '#b3352c',
  destructiveForeground: '#fff5f5',
  sidebarBackground: '#ece1f4',
  sidebarBorder: '#d6c5e4',
  userBubble: '#e2d2ee',
  userBubbleBorder: '#cbb6dd'
}

export const evaTheme: DesktopTheme = {
  name: 'eva',
  label: 'EVA-01',
  description: 'Evangelion Unit-01 — purple armor, neon green',
  colors: EVA_LIGHT_COLORS,
  darkColors: EVA_DARK_COLORS
}

export const BUILTIN_THEMES: Record<string, DesktopTheme> = {
  eva: evaTheme,
  portal: portalTheme,
  catppuccin: catppuccinTheme,
  everforest: everforestTheme,
  noir: noirTheme,
  cyberpunk: cyberpunkTheme
}

export const BUILTIN_THEME_LIST = Object.values(BUILTIN_THEMES)

/** Skin used when nothing is persisted or the persisted name is retired.
 *  EVA-01: the fork's own palette, so a stock install never opens on the
 *  upstream Nous white/blue. */
export const DEFAULT_SKIN_NAME = 'eva'

/** The redesigned shell's out-of-the-box skin: its Figma palette. */
export const PORTAL_SKIN_NAME = 'portal'

/** The skin a window paints without an explicit pick. The default follows the
 *  shell, so flipping the redesign repaints an unchosen skin and leaves a chosen
 *  one alone; nothing is persisted by the flip itself. */
export function defaultSkinName(portalShell: boolean): string {
  return portalShell ? PORTAL_SKIN_NAME : DEFAULT_SKIN_NAME
}

/** Whether `name` belongs to this shell's skin set. The Portal skin is the redesign's own
 *  palette: classic neither lists nor paints it (its picker is main's), so a stored Portal pick
 *  reads as "no pick" there — classic paints its default and the pick returns with the redesign. */
export function skinInShell(name: string, portalShell: boolean): boolean {
  return portalShell || name !== PORTAL_SKIN_NAME
}

/** Names that no longer resolve to a skin of their own. A stored pick of one
 *  falls back to DEFAULT_SKIN_NAME, and a cached backend theme under one is
 *  dropped (the reverted #130015 build cached the CLI `default` skin as a
 *  second "Classic Anakot"). The retired built-ins live here too, so a pick or
 *  backend shadow left from one of them lands on the default instead of a
 *  half-registered theme. */
export const RETIRED_SKINS = new Set([
  'nous-light',
  'default',
  'gold',
  'nous',
  'nous-alt',
  'github',
  'solarized',
  'classic',
  'midnight',
  'ember',
  'mono',
  'slate'
])

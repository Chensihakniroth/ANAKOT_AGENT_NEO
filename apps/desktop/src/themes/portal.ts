import { EMOJI_FALLBACK, THAI_SANS_FALLBACK } from './font-stacks'
import type { DesktopTheme } from './types'

// Portal /ds primitives and Figma Brand rev, adapted to readable desktop pairs.
// The fork's Portal wears the Black Swordsman palette: warm black-armour surfaces, bone-white
// ink, and a blood-red primary — every pair checked for AA (portal.test.ts).
export const portalTheme: DesktopTheme = {
  name: 'portal',
  label: 'Anakot Portal',
  description: 'Portal typography and the new Anakot desktop surfaces',
  colors: {
    background: '#f4efe6',
    foreground: '#17130f',
    card: '#faf6ee',
    cardForeground: '#17130f',
    muted: '#e7e0d3',
    mutedForeground: '#5f574e',
    popover: '#faf6ee',
    popoverForeground: '#17130f',
    primary: '#8f1016',
    primaryForeground: '#fdf8f0',
    secondary: '#e6ded1',
    secondaryForeground: '#1f1a15',
    accent: '#e6ded1',
    accentForeground: '#17130f',
    border: '#d3c9ba',
    input: '#b8ac9b',
    ring: '#8f1016',
    destructive: '#8f1016',
    destructiveForeground: '#fff5f0',
    sidebarBackground: '#efe8dc',
    sidebarBorder: '#d3c9ba',
    userBubble: '#e9e1d4',
    userBubbleBorder: '#d3c9ba'
  },
  darkColors: {
    background: '#0c0b0d',
    foreground: '#e9e4d8',
    card: '#141216',
    cardForeground: '#e9e4d8',
    muted: '#1a171a',
    mutedForeground: '#a8a096',
    popover: '#151317',
    popoverForeground: '#e9e4d8',
    primary: '#b5121b',
    primaryForeground: '#f6efe2',
    secondary: '#241e21',
    secondaryForeground: '#e9e4d8',
    accent: '#241e21',
    accentForeground: '#e9e4d8',
    border: '#2e272b',
    input: '#3d3438',
    ring: '#ff8f8a',
    destructive: '#8f1016',
    destructiveForeground: '#fbf1ec',
    sidebarBackground: '#0f0e10',
    sidebarBorder: '#241e21',
    userBubble: '#191619',
    userBubbleBorder: '#262023'
  },
  typography: {
    fontSans: `"Mona Sans", ${THAI_SANS_FALLBACK}, system-ui, sans-serif, ${EMOJI_FALLBACK}`,
    fontUrl: '',
    lineHeight: '1.5',
    letterSpacing: '0'
  },
  // Palette surfaces only; brand marks and the flat-overlay look belong to the redesigned shell
  // (app/redesign/tokens/color.css), so they follow the shell rather than this skin.
  // `--portal-skin-window` is the redesigned shell's window canvas (rails and band): black armour
  // #0f0e10 in dark (the sidebar's tone, stage #0c0b0d above), bone #efe8dc in light. The panels
  // are derived from it and from the background above. Nothing outside the redesign reads it.
  customCSS: `
    :root {
      --ui-bg-chrome: var(--theme-background-seed);
      --ui-bg-elevated: var(--theme-elevated-seed);
      --portal-skin-window: #efe8dc;
    }
    :root.dark {
      --portal-skin-window: #0f0e10;
    }
  `
}

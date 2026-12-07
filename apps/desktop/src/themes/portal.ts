import { EMOJI_FALLBACK, THAI_SANS_FALLBACK } from './font-stacks'
import type { DesktopTheme } from './types'

// Portal /ds primitives and Figma Brand rev, adapted to readable desktop pairs.
// The fork's Portal is matte monochrome: pure black-and-white neutrals, no hue anywhere —
// primary is near-black in light mode and soft white on the matte gray dark canvas.
export const portalTheme: DesktopTheme = {
  name: 'portal',
  label: 'Anakot Portal',
  description: 'Portal typography and the new Anakot desktop surfaces',
  colors: {
    background: '#ffffff',
    foreground: '#0a0a0a',
    card: '#fafafa',
    cardForeground: '#0a0a0a',
    muted: '#ededed',
    mutedForeground: '#6b6b6b',
    popover: '#fafafa',
    popoverForeground: '#0a0a0a',
    primary: '#0a0a0a',
    primaryForeground: '#ffffff',
    secondary: '#ededed',
    secondaryForeground: '#262626',
    accent: '#ededed',
    accentForeground: '#0a0a0a',
    border: '#d9d9d9',
    input: '#bfbfbf',
    ring: '#0a0a0a',
    destructive: '#262626',
    destructiveForeground: '#ffffff',
    sidebarBackground: '#f5f5f5',
    sidebarBorder: '#d9d9d9',
    userBubble: '#ededed',
    userBubbleBorder: '#d9d9d9'
  },
  darkColors: {
    background: '#171717',
    foreground: '#e8e8e8',
    card: '#212121',
    cardForeground: '#e8e8e8',
    muted: '#262626',
    mutedForeground: '#a8a8a8',
    popover: '#1f1f1f',
    popoverForeground: '#e8e8e8',
    primary: '#e8e8e8',
    primaryForeground: '#171717',
    secondary: '#2b2b2b',
    secondaryForeground: '#e8e8e8',
    accent: '#303030',
    accentForeground: '#e8e8e8',
    border: '#333333',
    input: '#404040',
    ring: '#e8e8e8',
    destructive: '#d9d9d9',
    destructiveForeground: '#171717',
    sidebarBackground: '#141414',
    sidebarBorder: '#262626',
    userBubble: '#212121',
    userBubbleBorder: '#212121'
  },
  typography: {
    fontSans: `"Mona Sans", ${THAI_SANS_FALLBACK}, system-ui, sans-serif, ${EMOJI_FALLBACK}`,
    fontUrl: '',
    lineHeight: '1.5',
    letterSpacing: '0'
  },
  // Palette surfaces only; brand marks and the flat-overlay look belong to the redesigned shell
  // (app/redesign/tokens/color.css), so they follow the shell rather than this skin.
  // `--portal-skin-window` is the redesigned shell's window canvas (rails and band): matte gray
  // #141414 in dark (the sidebar's gray, stage #171717 above), near-white #f5f5f5 in light. The
  // panels are derived from it and from the background above. Nothing outside the redesign reads it.
  customCSS: `
    :root {
      --ui-bg-chrome: var(--theme-background-seed);
      --ui-bg-elevated: var(--theme-elevated-seed);
      --portal-skin-window: #f5f5f5;
    }
    :root.dark {
      --portal-skin-window: #141414;
    }
  `
}

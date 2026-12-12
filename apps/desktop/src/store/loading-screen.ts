/**
 * Which screen the app shows while it connects (Appearance › Loading screen).
 *
 * Four designs, opened from `components/boot-screens/`: the Berserk mark traced
 * from an image, a hex dump whose offset is the progress, a framed terminal that
 * types the boot out, and glyph rain. Rendered by the connecting overlay
 * (`components/gateway-connecting-overlay.tsx`) until the gateway answers.
 *
 * A machine-level UI preference (`lib/ui-preferences/keys.ts`) like the accent
 * and the spacing beside it, so every browser on this machine and native Desktop
 * agree on what the app looks like while it starts. The value is the screen's own
 * id; the stored form drops the default to keep the key absent unless chosen.
 */

import { persistentAtom } from '@/lib/persisted'

export const LOADING_SCREENS = ['berserk', 'hexdump', 'terminal', 'rain'] as const

export type LoadingScreen = (typeof LOADING_SCREENS)[number]

/** Glyph rain: quietest of the four, and the only one with no text to read. */
export const DEFAULT_LOADING_SCREEN: LoadingScreen = 'rain'

export function isLoadingScreen(value: unknown): value is LoadingScreen {
  return typeof value === 'string' && (LOADING_SCREENS as readonly string[]).includes(value)
}

export const $loadingScreen = persistentAtom<LoadingScreen>(
  'anakot.desktop.loadingScreen.v1',
  DEFAULT_LOADING_SCREEN,
  {
    decode: raw => (isLoadingScreen(raw) ? raw : DEFAULT_LOADING_SCREEN),
    encode: value => (value === DEFAULT_LOADING_SCREEN ? null : value)
  }
)

export function setLoadingScreen(screen: LoadingScreen): void {
  $loadingScreen.set(screen)
}
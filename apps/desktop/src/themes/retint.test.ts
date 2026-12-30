import { contrastRatio } from '@anakot/shared/color'
import { describe, expect, it } from 'vitest'

import { hexToOklch, withHue } from './color'
import { catppuccinTheme } from './presets'
import { retintTheme } from './retint'
import type { DesktopThemeColors } from './types'

const HUES = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]

// A retint seed for each hue, at the authored accent's lightness/chroma.
const seedAt = (hue: number) => withHue(catppuccinTheme.colors.primary, hue)

const BRAND_BLUE = '#0053FD'

describe('retintTheme', () => {
  // The load-bearing property: the mix ratios in retint.ts must be the same
  // ones that produced the shipped palette. If they drift, retinting at the
  // theme's OWN hue stops being a no-op — and this catches it.
  it('is an identity at the theme’s own accent', () => {
    const same = retintTheme(catppuccinTheme, catppuccinTheme.colors.primary)

    expect(same.colors).toEqual(catppuccinTheme.colors)
    expect(same.darkColors).toEqual(catppuccinTheme.darkColors)
  })

  it('moves every accent-family slot, in both modes', () => {
    const rose = retintTheme(catppuccinTheme, seedAt(350))

    for (const mode of ['colors', 'darkColors'] as const) {
      const before = catppuccinTheme[mode]!
      const after = rose[mode]!

      for (const key of [
        'primary',
        'ring',
        'midground',
        'composerRing',
        'accent',
        'secondary',
        'userBubble'
      ] as const) {
        expect(after[key], `${mode}.${key}`).not.toBe(before[key])
      }
    }
  })

  it('keeps the four seed slots locked together', () => {
    const teal = retintTheme(catppuccinTheme, seedAt(195)).colors

    expect(teal.ring).toBe(teal.primary)
    expect(teal.midground).toBe(teal.primary)
    expect(teal.composerRing).toBe(teal.primary)
  })

  it('leaves the chrome alone', () => {
    // The neutrals are the app's surface, not its brand. A hue knob that also
    // swung these would make every theme a monochrome wash.
    const violet = retintTheme(catppuccinTheme, seedAt(285))

    for (const key of ['background', 'foreground', 'card', 'border', 'muted', 'mutedForeground'] as const) {
      expect(violet.colors[key], key).toBe(catppuccinTheme.colors[key])
      expect(violet.darkColors![key], `dark ${key}`).toBe(catppuccinTheme.darkColors![key])
    }
  })

  it('holds perceived lightness and chroma while only the hue moves', () => {
    const base = hexToOklch(catppuccinTheme.colors.primary)!

    for (const hue of HUES) {
      const seed = hexToOklch(retintTheme(catppuccinTheme, seedAt(hue)).colors.primary)!

      expect(Math.abs(seed.l - base.l), `L at ${hue}`).toBeLessThan(0.02)
      // Chroma can only be REDUCED, and only where sRGB can't show it.
      expect(seed.c, `C at ${hue}`).toBeLessThanOrEqual(base.c + 0.005)
    }
  })

  // The accent labels the sidebar in small uppercase text, so a hue that
  // collapses against it ships invisible section headers.
  it('keeps the accent readable on the sidebar at every hue', () => {
    for (const hue of HUES) {
      const t = retintTheme(catppuccinTheme, seedAt(hue))

      for (const mode of ['colors', 'darkColors'] as const) {
        const c = t[mode] as DesktopThemeColors
        const ratio = contrastRatio(c.primary, c.sidebarBackground ?? c.background)

        expect(ratio, `${mode} @ ${hue}°`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('re-picks the foreground that sits on the accent', () => {
    for (const hue of HUES) {
      const c = retintTheme(catppuccinTheme, seedAt(hue)).colors

      expect(contrastRatio(c.primary, c.primaryForeground), `on-accent @ ${hue}°`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('accepts any hex form and ignores junk', () => {
    expect(retintTheme(catppuccinTheme, '#0053FD').colors.primary).toBe(retintTheme(catppuccinTheme, '0053fd').colors.primary)
    // A half-typed hex from a text input must not blow up the theme.
    expect(retintTheme(catppuccinTheme, '#00').colors).toEqual(catppuccinTheme.colors)
    expect(retintTheme(catppuccinTheme, 'nonsense').colors).toEqual(catppuccinTheme.colors)
  })

  // The real motivating case: `#0053FD` is legible on a light sidebar (5.4:1)
  // but NOT a near-black one (3.6:1), so dark has to adapt or ship invisible
  // section headers.
  describe('a seed that only works in one mode', () => {
    const blue = retintTheme(catppuccinTheme, BRAND_BLUE)

    it('keeps the picked color where it already passes', () => {
      expect(blue.colors.primary.toLowerCase()).toBe(BRAND_BLUE.toLowerCase())
    })

    it('lightens it for the mode where it does not', () => {
      const dark = blue.darkColors!.primary

      expect(dark.toLowerCase()).not.toBe(BRAND_BLUE.toLowerCase())
      expect(contrastRatio(dark, blue.darkColors!.sidebarBackground!)).toBeGreaterThanOrEqual(4.5)
    })

    it('adapts by lightness, holding the hue — so it still reads as the brand', () => {
      const picked = hexToOklch(BRAND_BLUE)!
      const adapted = hexToOklch(blue.darkColors!.primary)!

      expect(Math.abs(adapted.h - picked.h)).toBeLessThan(3)
      expect(adapted.l).toBeGreaterThan(picked.l)
      // Chroma may only fall because sRGB cannot SHOW that colorfulness at the
      // higher lightness — `#0053FD`'s C 0.26 is out of gamut once lifted (the
      // base theme carries it by its own light→dark lightness offset), and the
      // clamp trades it away rather than shifting the hue. What must not
      // happen is the mix-toward-white collapse, which would also drag the hue
      // and leave a grey: the adapted accent stays clearly chromatic, above
      // retint's own grey threshold (ACCENT_MIN_CHROMA).
      expect(adapted.c).toBeGreaterThan(0.03)
    })
  })

  it('does not brand a slot that never tracked the accent', () => {
    // A neutral (once mono's) ring is a deliberate choice, not accent.
    const neutralRing = {
      ...catppuccinTheme,
      colors: { ...catppuccinTheme.colors, ring: '#9a9a9a' },
      darkColors: undefined
    }

    expect(retintTheme(neutralRing, '#8250df').colors.ring).toBe('#9a9a9a')
  })

  // A theme may shade its accent across slots rather than repeating one hex —
  // a `#8b80e8` ring under a `#ddd6ff` primary. Both are the same violet;
  // matching on exact equality left the ring behind and produced a half-retinted
  // theme.
  describe('a theme whose accent slots are shades of each other', () => {
    const shaded = {
      ...catppuccinTheme,
      colors: { ...catppuccinTheme.colors, primary: '#ddd6ff', ring: '#8b80e8', midground: '#8b80e8' },
      darkColors: undefined
    }

    it('moves every slot in the family', () => {
      const teal = retintTheme(shaded, '#0f9b8e')

      expect(teal.colors.ring).not.toBe('#8b80e8')
      expect(Math.abs(hexToOklch(teal.colors.ring)!.h - hexToOklch('#0f9b8e')!.h)).toBeLessThan(3)
    })

    it('keeps each slot at its own lightness, rather than flattening them', () => {
      const teal = retintTheme(shaded, '#0f9b8e')
      const ring = hexToOklch(teal.colors.ring)!

      expect(ring.l).toBeCloseTo(hexToOklch('#8b80e8')!.l, 1)
      expect(ring.l).not.toBeCloseTo(hexToOklch(teal.colors.primary)!.l, 1)
    })
  })
})

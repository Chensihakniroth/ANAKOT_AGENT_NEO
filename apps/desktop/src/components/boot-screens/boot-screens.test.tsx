// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BERSERK_ART } from './berserk-art'

import { BootScreen, type BootScreenProps } from './index'

const PROPS: Omit<BootScreenProps, 'leaving' | 'progress'> = {
  headline: 'Starting Anakot',
  subtitle: 'Dialling the gateway',
  waking: null
}

const originalMatchMedia = window.matchMedia

/**
 * Reduced motion is read at call time (`hooks/use-media-query`), so stubbing
 * `matchMedia` before render is enough — the screens check it as they start.
 */
function stubMotion(reduce: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
      addEventListener: () => {},
      addListener: () => {},
      dispatchEvent: () => false,
      matches: reduce,
      media: query,
      onchange: null,
      removeEventListener: () => {},
      removeListener: () => {}
    })
  })
}

beforeEach(() => stubMotion(false))

afterEach(() => {
  cleanup()
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: originalMatchMedia })
})

describe('boot screens', () => {
  it('announces the boot in words whichever screen is worn', () => {
    for (const id of ['berserk', 'hexdump', 'terminal', 'rain'] as const) {
      const { unmount } = render(<BootScreen {...PROPS} id={id} leaving={false} progress={40} />)

      expect(screen.getByText(PROPS.headline), id).toBeTruthy()
      expect(screen.getByText(PROPS.subtitle), id).toBeTruthy()
      unmount()
    }
  })

  it('types the terminal out when motion is allowed', () => {
    render(<BootScreen {...PROPS} id="terminal" leaving={false} progress={40} />)

    // Nothing has been typed yet on the first frame.
    expect(screen.queryByText(/ready/)).toBeNull()
  })

  it('lays the terminal out finished when motion is reduced', () => {
    stubMotion(true)
    render(<BootScreen {...PROPS} id="terminal" leaving={false} progress={40} />)

    // No typing and no bar crawl: the whole frame is there at once, on 100%.
    expect(screen.getByText(/ready/)).toBeTruthy()
    expect(screen.getByText(/100%/)).toBeTruthy()
  })

  it('gives the Berserk screen the mark alone', () => {
    const { container } = render(<BootScreen {...PROPS} id="berserk" leaving={false} progress={40} />)
    const screen = container.querySelector('.boot-berserk')

    expect(screen).toBeTruthy()
    // The mark is the whole screen: no drawn word, no rule, no subtitle block.
    expect(screen?.querySelector('.boot-stack-copy')).toBeNull()
    expect(screen?.querySelector('.boot-decode')).toBeNull()
    expect(screen?.querySelectorAll('.boot-berserk-art > div')).toHaveLength(11)
    // Still announced to a screen reader, which is what the sr-only copy is for.
    expect(screen?.textContent).toContain(PROPS.headline)
    expect(screen?.textContent).toContain(PROPS.subtitle)
  })

  it('replays the arrival while it waits, and settles on the mark in between', () => {
    vi.useFakeTimers()

    try {
      const { container } = render(<BootScreen {...PROPS} id="berserk" leaving={false} progress={40} />)
      const rows = () => [...container.querySelectorAll('.boot-berserk-art > div')].map(node => node.textContent)

      // It opens mid-glitch: the screen is noise resolving, not a still logo.
      expect(rows()).not.toEqual([...BERSERK_ART])

      act(() => {
        vi.advanceTimersByTime(800)
      })

      // Past the resolve, holding the mark itself — so the wait shows the mark, not only static.
      expect(rows()).toEqual([...BERSERK_ART])

      act(() => {
        vi.advanceTimersByTime(760)
      })

      // And then it plays again, because nothing has answered yet.
      expect(rows()).not.toEqual([...BERSERK_ART])
      rows().forEach(row => expect(row).toHaveLength(96))
    } finally {
      vi.useRealTimers()
    }
  })

  it('comes apart into noise on the way out', () => {
    vi.useFakeTimers()

    try {
      const { container, rerender } = render(<BootScreen {...PROPS} id="berserk" leaving={false} progress={40} />)

      rerender(<BootScreen {...PROPS} id="berserk" leaving progress={90} />)
      act(() => {
        vi.advanceTimersByTime(160)
      })

      const rows = [...container.querySelectorAll('.boot-berserk-art > div')].map(node => node.textContent)

      // Mid-exit the mark is no longer the artwork: the same noise pass, run backwards.
      expect(rows).not.toEqual([...BERSERK_ART])
      expect(rows).toHaveLength(11)
    } finally {
      vi.useRealTimers()
    }
  })

  it('holds the mark still under reduced motion, with no glitch to resolve', () => {
    stubMotion(true)
    const { container } = render(<BootScreen {...PROPS} id="berserk" leaving={false} progress={40} />)
    const rows = [...container.querySelectorAll('.boot-berserk-art > div')].map(node => node.textContent)

    // The artwork itself, whole, on the first frame — the noise pass is motion, so it is skipped.
    expect(rows).toEqual([...BERSERK_ART])
  })

  it('settles the hex dump instead of scrolling it when motion is reduced', () => {
    stubMotion(true)
    render(<BootScreen {...PROPS} id="hexdump" leaving={false} progress={40} />)

    // Twelve rows, each at its own offset, straight away.
    expect(screen.getByText('00000000')).toBeTruthy()
    expect(screen.getByText('000000b0')).toBeTruthy()
  })
})
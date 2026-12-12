// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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

  it('settles the hex dump instead of scrolling it when motion is reduced', () => {
    stubMotion(true)
    render(<BootScreen {...PROPS} id="hexdump" leaving={false} progress={40} />)

    // Twelve rows, each at its own offset, straight away.
    expect(screen.getByText('00000000')).toBeTruthy()
    expect(screen.getByText('000000b0')).toBeTruthy()
  })
})
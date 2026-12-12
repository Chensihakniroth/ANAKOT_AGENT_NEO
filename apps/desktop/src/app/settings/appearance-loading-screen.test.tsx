// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TRANSLATIONS } from '@/i18n'
import { DEFAULT_LOADING_SCREEN, $loadingScreen, setLoadingScreen } from '@/store/loading-screen'
import { $shellChoice } from '@/store/shell-variant'
import { ThemeProvider } from '@/themes/context'

import { loadingScreenCopy } from './appearance-loading-copy'
import { AppearanceSettings } from './appearance-settings'
import { settingsSearchTargetQuery } from './settings-search'
import { SETTING_IDS, manifestView, settingDefinition, settingSearchTargets } from './settings-manifest'
import { resolveSettingsSubpage } from './subpages'

const initialChoice = $shellChoice.get()
const initialScreen = $loadingScreen.get()
const LOADING = SETTING_IDS.appearance.loadingScreen
/** The view key the manifest and the deep-link helpers agree on (`config:appearance`). */
const VIEW = manifestView('appearance')

beforeEach(() => {
  $shellChoice.set(true)
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
})

afterEach(() => {
  cleanup()
  $shellChoice.set(initialChoice)
  setLoadingScreen(initialScreen)
})

function renderSubpage(subpage: string) {
  return render(
    <MemoryRouter initialEntries={['/settings?tab=appearance']}>
      <QueryClientProvider client={new QueryClient()}>
        <ThemeProvider>
          <AppearanceSettings subpage={subpage} />
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>
  )
}

describe('Appearance › Loading screen', () => {
  it('is a routed, translated search target on the Window & layout page', () => {
    const copy = loadingScreenCopy('en')
    const target = settingSearchTargets(TRANSLATIONS.en).find(entry => entry.id === LOADING)

    expect(target?.label).toBe(copy.title)
    expect(
      resolveSettingsSubpage(VIEW, new URLSearchParams(settingsSearchTargetQuery({ view: VIEW, setting: LOADING })))
    ).toBe('window-layout')

    // Named in every bundled locale, under either shell (a boot screen is not shell-specific).
    const definition = settingDefinition(VIEW, LOADING)

    for (const [code, catalog] of Object.entries(TRANSLATIONS)) {
      expect(definition?.copy(catalog, false, code).label, code).toBeTruthy()
      expect(definition?.copy(catalog, true, code).label, code).toBeTruthy()
    }
  })

  it('writes the picked screen to the preference, and the preview follows it', () => {
    expect($loadingScreen.get()).toBe(DEFAULT_LOADING_SCREEN)
    renderSubpage('window-layout')

    fireEvent.click(screen.getByRole('button', { name: loadingScreenCopy('en').options.hexdump }))

    expect($loadingScreen.get()).toBe('hexdump')
    // The preview mounts the real screen, so the hex dump's own header is on the page.
    expect(screen.getByText(/^offset\b/)).toBeTruthy()
  })

  it('shows the tier of screens as a picker of one', () => {
    renderSubpage('window-layout')

    for (const label of Object.values(loadingScreenCopy('en').options)) {
      const button = screen.getByRole('button', { name: label })

      expect(button).toBeTruthy()
    }

    // Exactly one option is pressed at a time.
    const pressed = screen.getAllByRole('button', { pressed: true }).filter(button => button.textContent?.match(/Berserk|Hex dump|Framed terminal|Glyph rain/))

    expect(pressed).toHaveLength(1)
  })
})
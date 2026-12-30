import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $shellChoice } from '@/store/shell-variant'

import type { useTheme } from './context'
import { DEFAULT_SKIN_NAME, RETIRED_SKINS } from './presets'
import { skinToDesktopTheme } from './skin'

// These cases pin the CLASSIC shell's default skin; the redesign's own
// default (Portal) is covered in shell-default-skin.test.tsx.
beforeEach(() => $shellChoice.set(false))
afterEach(() => $shellChoice.set(null))

// What the gateway and the Electron bridge report for a STOCK config
// (`display.skin: default`): the CLI's classic gold skin, by name `default`.
const stockDefaultSkin = {
  name: 'default',
  description: 'Classic Anakot — gold and kawaii',
  colors: { banner_text: '#FFF8DC', status_bar_bg: '#1a1a2e', ui_accent: '#FFBF00', banner_border: '#CD7F32' }
}

const BACKEND_THEMES_KEY = 'hermes-desktop-backend-themes-v1'

const cssVar = (name: string) => window.document.documentElement.style.getPropertyValue(name)
const paintedSkin = () => window.document.documentElement.dataset.anakotTheme

type ThemeApi = ReturnType<typeof useTheme>

/** A fresh renderer launch: module state reloads, localStorage survives. */
async function launch(localSkin: typeof stockDefaultSkin | null) {
  cleanup()
  Object.defineProperty(window, 'anakotDesktop', {
    configurable: true,
    value: localSkin ? { localSkin: { profile: 'default', skin: localSkin } } : {}
  })
  vi.resetModules()

  const [context, sync, skinCommand] = await Promise.all([
    import('./context'),
    import('./backend-sync'),
    import('./use-skin-command')
  ])

  // The pre-mount boot paint, i.e. the very first frame of the launch.
  const bootPaint = paintedSkin()
  const api: { theme: ThemeApi | null; skin: ((arg: string) => string) | null } = { skin: null, theme: null }

  function Probe() {
    api.theme = context.useTheme()
    api.skin = skinCommand.useSkinCommand()

    return null
  }

  render(
    <context.ThemeProvider>
      <Probe />
    </context.ThemeProvider>
  )

  // gateway.ready: the connect-time seed of the backend's active skin.
  const connect = () => act(() => sync.ingestBackendSkin(stockDefaultSkin, { apply: false }))

  return { api, bootPaint, connect }
}

describe('the stock config skin is never guessed as a Desktop pick', () => {
  // Each launch reloads the modules, so the classic shell is pinned in storage.
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('anakot.desktop.agentShell.v1', 'false')
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
    Reflect.deleteProperty(window, 'anakotDesktop')
    vi.resetModules()
  })

  it.each([
    ['display.skin: default', stockDefaultSkin],
    ['display.skin unset', null]
  ])(
    'a stock user (%s) with no Desktop pick paints the default skin on boot, connect and relaunch',
    async (_label, local) => {
      let run = await launch(local)
      expect(run.bootPaint).toBe(DEFAULT_SKIN_NAME)
      run.connect()
      run.connect() // reconnect re-seed
      expect(run.api.theme?.themeName).toBe(DEFAULT_SKIN_NAME)
      expect(paintedSkin()).toBe(DEFAULT_SKIN_NAME)

      run = await launch(local)
      expect(run.bootPaint).toBe(DEFAULT_SKIN_NAME)
      run.connect()
      expect(paintedSkin()).toBe(DEFAULT_SKIN_NAME)
    }
  )

  it('a removed theme left in storage falls back to the default and never paints', async () => {
    window.localStorage.setItem('hermes-desktop-theme-v2', 'classic')

    const run = await launch(stockDefaultSkin)
    expect(run.bootPaint).toBe(DEFAULT_SKIN_NAME)
    run.connect()
    expect(run.api.theme?.availableThemes.map(t => t.name)).not.toContain('classic')

    // An explicit pick of a removed name is refused with the shipped list.
    const answer = run.api.skin?.('classic') ?? ''
    expect(answer).toContain('Unknown desktop theme')
    expect(run.api.theme?.themeName).toBe(DEFAULT_SKIN_NAME)
  })

  it('a cached backend theme under a removed name is dropped from disk', async () => {
    window.localStorage.setItem(
      BACKEND_THEMES_KEY,
      JSON.stringify({
        classic: { ...skinToDesktopTheme(stockDefaultSkin), label: 'Classic Anakot' },
        mono: { ...skinToDesktopTheme({ ...stockDefaultSkin, name: 'mono' }) }
      })
    )

    const run = await launch(stockDefaultSkin)
    run.connect()

    const names = (run.api.theme?.availableThemes ?? []).map(t => t.name)
    expect(names.filter(name => RETIRED_SKINS.has(name))).toEqual([])
    expect(JSON.parse(window.localStorage.getItem(BACKEND_THEMES_KEY) ?? '{}')).toEqual({})
  })

  it('a shipped pick is still persisted and survives connect, reconnect and relaunch', async () => {
    let run = await launch(stockDefaultSkin)

    act(() => run.api.theme?.setMode('dark'))
    act(() => run.api.theme?.setTheme('noir'))
    expect(paintedSkin()).toBe('noir')
    expect(cssVar('--theme-background-seed')).toBe('#09090b')

    run.connect()
    run.connect()
    expect(run.api.theme?.themeName).toBe('noir')

    run = await launch(stockDefaultSkin)
    expect(run.bootPaint).toBe('noir')
    run.connect()
    expect(paintedSkin()).toBe('noir')
    expect(cssVar('--theme-background-seed')).toBe('#09090b')

    act(() => run.api.theme?.setTheme('eva'))
    run = await launch(stockDefaultSkin)
    run.connect()
    expect(run.bootPaint).toBe('eva')
    expect(paintedSkin()).toBe('eva')
  })

  it('/skin default selects the Desktop default; a removed name is refused', async () => {
    const run = await launch(stockDefaultSkin)

    act(() => void run.api.skin?.('noir'))
    expect(run.api.theme?.themeName).toBe('noir')

    act(() => void run.api.skin?.('default'))
    expect(run.api.theme?.themeName).toBe(DEFAULT_SKIN_NAME)

    act(() => void run.api.skin?.('gold'))
    expect(run.api.theme?.themeName).toBe(DEFAULT_SKIN_NAME)
  })
})

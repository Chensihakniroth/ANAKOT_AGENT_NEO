/**
 * Dev-only harness for the loading screens: http://127.0.0.1:5174/boot-preview.html
 *
 * It mounts the REAL `BootScreen` (components/boot-screens) on the app's real tokens, so what
 * renders here is what a boot renders — no Electron, no gateway, no shell. Edit
 * `components/boot-screens/berserk-art.ts` (or any screen) and Vite swaps it in without a reload.
 *
 * Not part of the app: it is its own root HTML, and `vite build` only takes `index.html`, so this
 * never reaches a bundle. Delete the two files when the harness stops earning its keep.
 */
import '@/styles.css'
import '@/app/redesign/tokens/index.css'

import { useStore } from '@nanostores/react'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import { BootScreen } from '@/components/boot-screens'
import { $loadingScreen, LOADING_SCREENS, type LoadingScreen } from '@/store/loading-screen'

const NAMES: Record<LoadingScreen, string> = {
  berserk: 'Berserk mark',
  hexdump: 'Hex dump',
  terminal: 'Framed terminal',
  rain: 'Glyph rain'
}

function Preview() {
  // Opens on the mark (what this harness exists to iterate), and never writes the real
  // preference: the app's choice is the app's.
  const stored = useStore($loadingScreen)
  const [screen, setScreen] = useState<LoadingScreen>(stored === 'rain' ? 'berserk' : stored)
  const [mode, setMode] = useState<'dark' | 'light'>(
    document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  )
  const [leaving, setLeaving] = useState(false)
  const [progress, setProgress] = useState(42)
  // Bumping this remounts the screen, which is how you replay a drop-in or a burn.
  const [run, setRun] = useState(0)

  return (
    <div className="boot-preview">
      <header className="boot-preview-bar">
        <strong>loading screen</strong>
        <div className="boot-preview-screens">
          {LOADING_SCREENS.map(id => (
            <button
              data-active={id === screen}
              key={id}
              onClick={() => {
                setScreen(id)
                setLeaving(false)
                setRun(value => value + 1)
              }}
              type="button"
            >
              {NAMES[id]}
            </button>
          ))}
        </div>
        <label className="boot-preview-progress">
          progress {progress}%
          <input
            max={100}
            min={0}
            onChange={event => setProgress(Number(event.target.value))}
            type="range"
            value={progress}
          />
        </label>
        <button
          onClick={() => {
            setLeaving(true)
            window.setTimeout(() => {
              setLeaving(false)
              setRun(value => value + 1)
            }, 1600)
          }}
          type="button"
        >
          play exit
        </button>
        <button
          onClick={() => {
            setLeaving(false)
            setRun(value => value + 1)
          }}
          type="button"
        >
          replay
        </button>
        <button
          onClick={() => {
            const next = mode === 'dark' ? 'light' : 'dark'
            applyMode(next)
            setMode(next)
          }}
          type="button"
        >
          {mode === 'dark' ? 'light mode' : 'dark mode'}
        </button>
        <code>edit src/components/boot-screens/</code>
      </header>

      <main className="boot-preview-stage" key={`${screen}-${run}`}>
        <BootScreen
          headline="Starting Anakot"
          id={screen}
          leaving={leaving}
          progress={progress}
          subtitle="Dialling the gateway"
          waking={null}
        />
      </main>
    </div>
  )
}

const style = document.createElement('style')

style.textContent = `
  html, body { margin: 0; height: 100%;
    background: var(--background, #0d0c10); color: var(--foreground, #e8e6ee); }
  .boot-preview { display: grid; grid-template-rows: auto 1fr; height: 100vh;
    font: 13px/1.4 var(--dt-font-mono, ui-monospace, monospace); }
  .boot-preview-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem;
    padding: 0.6rem 0.9rem; border-bottom: 1px solid var(--border, #26242c);
    background: var(--ui-chat-surface-background, #131217); }
  .boot-preview-bar strong { letter-spacing: 0.18em; text-transform: uppercase; font-size: 11px;
    color: var(--muted-foreground, #8f8b9c); }
  .boot-preview-screens { display: flex; gap: 0.25rem; }
  .boot-preview-bar button { font: inherit; padding: 0.25rem 0.6rem; border-radius: 4px;
    border: 1px solid var(--border, #2c2a33); background: transparent; color: inherit; cursor: pointer; }
  .boot-preview-bar button:hover { border-color: var(--muted-foreground, #474354); }
  .boot-preview-screens button[data-active='true'] { background: var(--foreground, #7cd7f5);
    border-color: var(--foreground, #7cd7f5); color: var(--background, #0d0c10); font-weight: 600; }
  .boot-preview-progress { display: flex; align-items: center; gap: 0.5rem;
    color: var(--muted-foreground, #8f8b9c); }
  .boot-preview-progress input { width: 8rem; }
  .boot-preview-bar code { margin-left: auto; color: var(--muted-foreground, #6d6a7a); font-size: 11px; }
  /* No colour is pinned here: the app's own tokens paint the stage, so light mode is the real one. */
  .boot-preview-stage { display: grid; place-items: center; overflow: hidden;
    background: var(--ui-chat-surface-background, #0d0c10); }
`

document.head.append(style)

// The app paints its roles from `[data-shell='portal']`, and in the real app `applyTheme()` sets the
// values inline per mode. Nothing does that here, so the harness supplies the same tokens for each
// mode — mirroring the theme, not inventing one. Without this the CSS default ink is dark in both.
const TOKENS = {
  dark: {
    '--foreground': '#ece9f5',
    '--muted-foreground': '#8f8b9c',
    '--border': '#2c2a33',
    '--background': '#0d0c10',
    '--ui-chat-surface-background': '#131217',
    '--portal-text-brand': '#7cd7f5',
    '--ui-accent': '#7cd7f5',
    '--theme-primary': '#7cd7f5'
  },
  light: {
    '--foreground': '#17171a',
    '--muted-foreground': '#5f5c6b',
    '--border': '#d8d5cc',
    '--background': '#f7f6f2',
    '--ui-chat-surface-background': '#fbfaf7',
    '--portal-text-brand': '#0b6b86',
    '--ui-accent': '#0b6b86',
    '--theme-primary': '#0b6b86'
  }
} as const

function applyMode(mode: 'dark' | 'light') {
  const root = document.documentElement

  root.classList.toggle('dark', mode === 'dark')

  for (const [name, value] of Object.entries(TOKENS[mode])) {
    root.style.setProperty(name, value)
  }
}

document.documentElement.dataset.shell = 'portal'
applyMode(new URLSearchParams(location.search).get('mode') === 'light' ? 'light' : 'dark')

const root = document.getElementById('root')

if (root) {
  createRoot(root).render(<Preview />)
}
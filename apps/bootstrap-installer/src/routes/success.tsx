import { AlertCircle } from 'lucide-react'
import { type CSSProperties } from 'react'
import { useState } from 'react'

import { HackeryButton } from '../components/hackery-button'
import { LaunchStillOpenError } from '../lib/launch'
import { launchAnakotDesktop } from '../store'

interface LaunchFailure {
  title: string
  message: string
}

/*
 * Success screen. ANAKOT AGENT wordmark stays as the visual anchor
 * (same Rostex `.wordmark` treatment as Welcome + the desktop chat intro),
 * with a status line below.
 *
 * Launching the desktop can fail (e.g. Stage-Desktop was skipped and
 * Anakot.exe doesn't exist). We catch the Tauri error and surface it
 * inline rather than silently doing nothing — the previous version
 * had `onClick={() => void launchAnakotDesktop()}` which swallowed
 * the rejection and left the user staring at an unresponsive button.
 */
export default function Success() {
  const [error, setError] = useState<LaunchFailure | null>(null)
  const [launching, setLaunching] = useState(false)

  async function handleLaunch() {
    setError(null)
    setLaunching(true)

    try {
      await launchAnakotDesktop()
      // On success the installer exits and control never returns here; a
      // launch whose exit stalls rejects with LaunchStillOpenError instead.
    } catch (e) {
      const title =
        e instanceof LaunchStillOpenError ? 'Setup is still open' : 'Couldn’t launch the desktop app'

      setError({ title, message: e instanceof Error ? e.message : String(e) })
      setLaunching(false)
    }
  }

  return (
    <div className="anakot-fade-in flex h-full flex-col items-center justify-center gap-8 px-12 py-10">
      <div className="w-full max-w-2xl min-w-0 text-center">
        <p
          className="wordmark fit-text mx-auto mb-4 w-full text-midground mix-blend-plus-lighter dark:text-foreground/90"
          style={
            {
              '--fit-text-line-height': '0.9',
              '--fit-text-max': '5rem',
              '--fit-text-min': '2.25rem'
            } as CSSProperties
          }
        >
          <span>
            <span>Anakot is ready</span>
          </span>
          <span aria-hidden="true">Anakot is ready</span>
        </p>

        <p className="m-0 text-center text-base leading-normal tracking-tight text-muted-foreground">
          You can launch from here, or any time from your terminal with{' '}
          <code className="font-mono text-sm text-foreground/80">anakot desktop</code>.
        </p>
      </div>

      <HackeryButton
        disabled={launching}
        label={launching ? 'Launching' : 'Launch'}
        loading={launching}
        onClick={() => void handleLaunch()}
      />

      {error && (
        <div className="flex max-w-2xl items-start gap-2 text-sm" role="alert">
          <AlertCircle className="mt-0.5 shrink-0 text-destructive" size={16} />
          <div className="min-w-0">
            <div className="font-medium text-destructive">{error.title}</div>
            <div className="mt-0.5 text-muted-foreground">{error.message}</div>
          </div>
        </div>
      )}
    </div>
  )
}

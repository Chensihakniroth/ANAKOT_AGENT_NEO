/**
 * The loading screens the connecting overlay can wear (Appearance › Loading screen).
 *
 * Four designs, each owning its whole look and its own exit:
 *
 *  - `berserk`  the Berserk wordmark traced from an image (`./berserk-art.ts`), rows
 *               dropping in and burning away from the right when the gateway answers;
 *  - `hexdump`  the boot as a memory image, the offset climbing as it loads;
 *  - `terminal` a framed window that types the boot out, ending on `✓ ready`;
 *  - `rain`     columns of glyphs falling behind the decoded word, a scanline crossing.
 *
 * The overlay owns *when* — the boot's real progress, the exit phase and the fade
 * (`components/gateway-connecting-overlay.tsx`). A screen owns *what*: it is handed
 * `leaving` and plays its own exit, then the overlay waits `BOOT_SCREEN_LEAVE_MS[id]`
 * before it fades, so a screen that needs longer to wind down can say so.
 *
 * Every screen renders `BootCopy` somewhere visible: the visuals are decoration, so
 * the words live in one status region — which app is starting, then the honest line.
 */
import { type ComponentType, useEffect, useMemo, useRef, useState } from 'react'

import { DecodeText } from '@/components/ui/decode-text'
import { prefersReducedMotion } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'
import type { LoadingScreen } from '@/store/loading-screen'

import { BERSERK_ART } from './berserk-art'
import './boot-screens.css'

export interface BootScreenProps {
  /** The gateway answered: play the exit. */
  leaving: boolean
  /** The boot's own progress, 0–100. */
  progress: number
  /** Which app is opening, for the status region. */
  headline: string
  /** The honest line under it. */
  subtitle: string
  /** A waking machine's line, when there is one. */
  waking: string | null
}

/** How long each screen's exit runs before the overlay may start fading. */
export const BOOT_SCREEN_LEAVE_MS: Record<LoadingScreen, number> = {
  berserk: 900,
  hexdump: 460,
  terminal: 620,
  rain: 900
}

/** The words: hidden decode beside it, this is what a screen reader hears. */
function BootCopy({ headline, subtitle, waking }: Pick<BootScreenProps, 'headline' | 'subtitle' | 'waking'>) {
  return (
    <div className="boot-copy" role="status">
      <span className="sr-only">{headline}</span>
      <p className="boot-subtitle">{subtitle}</p>
      {waking && <p className="boot-waking">{waking}</p>}
    </div>
  )
}

const NOISE = '░▒▓#%&@*+=/\\|'

function burnedRow(source: string, scorched: number): string {
  const cut = source.length - scorched

  return Array.from(source, (ch, x) => {
    if (ch === ' ') {
      return ch
    }

    if (x >= cut) {
      return NOISE[(Math.random() * NOISE.length) | 0]
    }

    return Math.random() < 0.05 ? NOISE[(Math.random() * NOISE.length) | 0] : ch
  }).join('')
}

function BerserkMark({ leaving, ...copy }: BootScreenProps) {
  const [art, setArt] = useState<readonly string[]>(BERSERK_ART)
  // Bumped whenever the screen returns to its live state, so the rows replay their
  // drop-in instead of sitting still on a second run (the dev preview loop does).
  const [run, setRun] = useState(0)

  useEffect(() => {
    if (!leaving) {
      setArt(BERSERK_ART)
      setRun(n => n + 1)

      return
    }

    // Reduced motion: the mark is simply gone, in one frame. The overlay leaves on the connect
    // frame under the same setting, so there is no time to watch a burn anyway.
    if (prefersReducedMotion()) {
      const widest = Math.max(...BERSERK_ART.map(row => row.length))
      setArt(BERSERK_ART.map(row => burnedRow(row, widest)))

      return
    }

    // Scorch the mark away from the right edge, six columns a tick.
    let scorched = 0
    const widest = Math.max(...BERSERK_ART.map(row => row.length))
    const id = window.setInterval(() => {
      scorched += 6
      setArt(BERSERK_ART.map(row => burnedRow(row, scorched)))

      if (scorched > widest) {
        window.clearInterval(id)
      }
    }, 22)

    return () => window.clearInterval(id)
  }, [leaving])

  return (
    <div className="boot-stack boot-berserk">
      <div className="boot-berserk-art">
        {art.map((row, index) => (
          <div key={`${run}-${index}`} style={{ animationDelay: `${index * 55}ms` }}>
            {row}
          </div>
        ))}
      </div>
      <div className="boot-stack-copy">
        <DecodeText
          active
          className={cn('boot-decode', leaving && 'boot-decode-out')}
          dissolve={leaving}
          loop={!leaving}
          prefix={leaving ? 0 : 4}
          text="CONNECTING"
        />
        <BootCopy {...copy} />
      </div>
    </div>
  )
}

const HEX_COLS = 16

function hexRow(offset: number): { offset: string; bytes: string[]; gutter: string } {
  const bytes = Array.from({ length: HEX_COLS }, (_, i) =>
    offset === 0 && i % 5 === 3 ? 0 : (Math.random() * 256) | 0
  )

  return {
    offset: offset.toString(16).padStart(8, '0'),
    bytes: bytes.map(byte => byte.toString(16).padStart(2, '0')),
    gutter: bytes.map(byte => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.')).join('')
  }
}

function HexDump({ leaving, ...copy }: BootScreenProps) {
  const [rows, setRows] = useState(() => Array.from({ length: 12 }, () => hexRow(0)))
  const offset = useRef(0)

  useEffect(() => {
    if (leaving) {
      return
    }

    // Reduced motion: a settled image instead of a scroll.
    if (prefersReducedMotion()) {
      setRows(Array.from({ length: 12 }, (_, index) => hexRow(index * HEX_COLS)))

      return
    }

    offset.current = 0
    setRows(Array.from({ length: 12 }, () => hexRow(0)))

    const id = window.setInterval(() => {
      offset.current += 16
      setRows(prev => [...prev.slice(1), hexRow(offset.current)])
    }, 130)

    return () => window.clearInterval(id)
  }, [leaving])

  return (
    <div className="boot-stack boot-hex">
      <div className="boot-hex-head">offset  bytes                                           ascii</div>
      {rows.map((row, index) => (
        <div className="boot-hex-row" key={index}>
          <span className="boot-hex-off">{row.offset}</span>
          <span className="boot-hex-bytes">{row.bytes.slice(0, 8).join(' ')}</span>
          <span className="boot-hex-bytes">{row.bytes.slice(8).join(' ')}</span>
          <span className="boot-hex-gutter">{`|${row.gutter}|`}</span>
        </div>
      ))}
      <BootCopy {...copy} />
    </div>
  )
}

const TERMINAL_LINES = ['anakot start', 'reading profile…', 'starting gateway…', 'attaching sessions…']
const TYPE_MS = 26

function FramedTerminal({ leaving, ...copy }: BootScreenProps) {
  const [typed, setTyped] = useState<string[]>([])
  const [current, setCurrent] = useState('')
  const [done, setDone] = useState(false)
  const [percent, setPercent] = useState(0)

  useEffect(() => {
    if (leaving) {
      setDone(true)

      return
    }

    // Reduced motion: the finished frame, laid out at once — no typing, no bar crawl.
    if (prefersReducedMotion()) {
      setTyped(TERMINAL_LINES)
      setCurrent('')
      setDone(true)
      setPercent(100)

      return
    }

    setTyped([])
    setCurrent('')
    setDone(false)
    setPercent(0)

    let line = 0
    let char = 0
    let ramp: number | null = null

    const id = window.setInterval(() => {
      const text = TERMINAL_LINES[line]

      if (char <= text.length) {
        setCurrent(text.slice(0, char))
        char += 1

        return
      }

      setTyped(prev => [...prev, text])
      setCurrent('')
      line += 1
      char = 0

      if (line >= TERMINAL_LINES.length) {
        window.clearInterval(id)
        // The typed lines are done: hand the time left to the bar, so it still lands on 100.
        ramp = window.setInterval(() => {
          setPercent(prev => (prev >= 100 ? (window.clearInterval(ramp as number), 100) : prev + 4))
        }, 60)
      }
    }, TYPE_MS)

    return () => {
      window.clearInterval(id)

      if (ramp !== null) {
        window.clearInterval(ramp)
      }
    }
  }, [leaving])

  // The last line is the progress bar, drawn in the same text as the rest.
  const filled = Math.round((percent / 100) * 16)

  return (
    <div className="boot-term">
      <div className="boot-term-bar">
        <i />
        <i />
        <i />
        <span>anakot — boot</span>
      </div>
      <div className="boot-term-body">
        {typed.map((text, index) => (
          <div className="boot-term-line" key={index}>
            <span className="boot-term-prompt">{index === 0 ? '$ ' : ''}</span>
            {text}
          </div>
        ))}
        {!done && <div className="boot-term-line">{current}</div>}
        <div className="boot-term-barline">
          {`> [${'█'.repeat(filled)}${'░'.repeat(16 - filled)}] ${percent}%`}
        </div>
        {done && (
          <div className="boot-term-line">
            <span className="boot-term-prompt">✓</span> ready
          </div>
        )}
        <BootCopy {...copy} />
      </div>
    </div>
  )
}

const RAIN_GLYPHS = '⠁⠂⠄⡀⣀⣤⣶⣿0123456789ABCDEF/\\|-_=+<>~:*'

function GlyphRain({ leaving, ...copy }: BootScreenProps) {
  // One column set per mount: re-randomising every render would make the rain stutter.
  const columns = useMemo(
    () =>
      Array.from({ length: 12 }, (_, index) => ({
        left: `${(index * 100) / 12 + 2}%`,
        duration: `${6 + Math.random() * 7}s`,
        delay: `${-Math.random() * 8}s`,
        glyphs: Array.from({ length: 26 }, () => RAIN_GLYPHS[(Math.random() * RAIN_GLYPHS.length) | 0]).join('')
      })),
    []
  )

  return (
    <div className="boot-stack boot-rain">
      <div className="boot-rain-field" aria-hidden="true">
        {columns.map((column, index) => (
          <div
            className="boot-rain-col"
            key={index}
            style={{ animationDelay: column.delay, animationDuration: column.duration, left: column.left }}
          >
            {column.glyphs}
          </div>
        ))}
      </div>
      <div className="boot-rain-scan" aria-hidden="true" />
      <div className="boot-stack-copy">
        <DecodeText
          active
          className={cn('boot-decode', leaving && 'boot-decode-out')}
          dissolve={leaving}
          loop={!leaving}
          prefix={leaving ? 0 : 4}
          text="CONNECTING"
        />
        <BootCopy {...copy} />
      </div>
    </div>
  )
}

const SCREENS: Record<LoadingScreen, ComponentType<BootScreenProps>> = {
  berserk: BerserkMark,
  hexdump: HexDump,
  terminal: FramedTerminal,
  rain: GlyphRain
}

/** The chosen screen (`store/loading-screen.ts`), handed the overlay's state. */
export function BootScreen({ id, ...props }: BootScreenProps & { id: LoadingScreen }) {
  const Screen = SCREENS[id]

  return <Screen {...props} />
}

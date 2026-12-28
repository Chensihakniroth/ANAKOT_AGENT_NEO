/**
 * The loading screens the connecting overlay can wear (Appearance › Loading screen).
 *
 * Four designs, each owning its whole look and its own exit:
 *
 *  - `berserk`  the Berserk wordmark traced from an image (`./berserk-art.ts`), glitching
 *               into place on arrival, replaying until the gateway answers, then coming
 *               apart into noise as it fades;
 *  - `hexdump`  the boot as a memory image, the offset climbing as it loads;
 *  - `terminal` a framed window that types the boot out, ending on `✓ ready`;
 *  - `rain`     columns of glyphs falling behind the decoded word.
 *
 * The overlay owns *when* — the boot's real progress, the exit phase and the fade
 * (`components/gateway-connecting-overlay.tsx`). A screen owns *what*: it is handed
 * `leaving` and plays its own exit, then the overlay waits `BOOT_SCREEN_LEAVE_MS[id]`
 * before it fades, so a screen that needs longer to wind down can say so.
 *
 * Every screen renders `BootCopy` somewhere visible: the visuals are decoration, so
 * the words live in one status region — which app is starting, then the honest line.
 */
import './boot-screens.css'

import { type ComponentType, useEffect, useMemo, useRef, useState } from 'react'

import { DecodeText } from '@/components/ui/decode-text'
import { prefersReducedMotion } from '@/hooks/use-media-query'
import { cn } from '@/lib/utils'
import type { LoadingScreen } from '@/store/loading-screen'

import { BERSERK_ART } from './berserk-art'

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
  // The mark comes apart into noise (360ms) as it fades where it stands (300ms), so the screen is
  // gone by 420; the overlay holds a beat, then fades.
  berserk: 420,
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

// The mark arrives the way the CONNECTING word did: noise that resolves, rather than a fade-in.
// Ink cells start as garbage and settle left-to-right while the rows settle top-down, with the odd
// band slipping a couple of columns, which is what reads as a glitch rather than as static.
const GLITCH_CHARS = '░▒▓█#$%&@*+=/\\|<>~:'
const GLITCH_TICK_MS = 40
const GLITCH_MS = 640
// The way out is shorter than the way in: it runs while the mark fades where it stands (300ms), and
// it comes apart rather than resolves — the same pass backwards.
const EXIT_GLITCH_MS = 360
// The mark holds still for a beat between replays, so the waiting screen shows the mark itself and
// not only a permanent scramble. This is the pause before the arrival plays again.
const REPLAY_REST_MS = 900

function glitchRow(row: string, settle: number, rowIndex: number): string {
  const noise = () => GLITCH_CHARS[Math.floor(Math.random() * GLITCH_CHARS.length)]
  const rowBias = (rowIndex / 11) * 0.35
  let line = ''

  for (let x = 0; x < row.length; x += 1) {
    const char = row[x]
    const local = Math.min(1, Math.max(0, settle * 1.8 - rowBias - (x / row.length) * 0.7))

    if (char === ' ') {
      // A little stray noise outside the letters, so the glitch has an edge to it.
      line += local < 0.6 && Math.random() < 0.006 ? noise() : char

      continue
    }

    line += Math.random() > local ? noise() : char
  }

  const slipChance = settle < 0.75 ? (0.75 - settle) * 0.5 : 0

  if (Math.random() >= slipChance) {
    return line
  }

  const slip = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 3))

  return slip > 0
    ? ' '.repeat(slip) + line.slice(0, Math.max(0, line.length - slip))
    : line.slice(-slip) + ' '.repeat(-slip)
}

function BerserkMark({ leaving, ...copy }: BootScreenProps) {
  // The mark's whole life is the glitch: it replays its arrival over and over while it waits for the
  // gateway, and the exit is the same pass run backwards (`data-leaving` carries the fade).
  const [glitching, setGlitching] = useState<readonly string[] | null>(null)

  useEffect(() => {
    // Reduced motion: the mark is simply there, whole, and simply gone.
    if (prefersReducedMotion()) {
      setGlitching(null)

      return
    }

    const resolveTicks = Math.ceil(GLITCH_MS / GLITCH_TICK_MS)
    const restTicks = Math.ceil(REPLAY_REST_MS / GLITCH_TICK_MS)

    // The exit: one pass, backwards, and never reset — the last noise frame is what the fade takes.
    if (leaving) {
      let tick = 0

      setGlitching(BERSERK_ART.map((row, index) => glitchRow(row, 1, index)))

      const id = window.setInterval(() => {
        tick += 1

        const progress = (tick * GLITCH_TICK_MS) / EXIT_GLITCH_MS

        if (progress >= 1) {
          window.clearInterval(id)

          return
        }

        setGlitching(BERSERK_ART.map((row, index) => glitchRow(row, 1 - progress, index)))
      }, GLITCH_TICK_MS)

      return () => window.clearInterval(id)
    }

    // Waiting: resolve, hold the mark for a beat so it is legible, then resolve again — until the
    // gateway answers and `leaving` flips. One interval, so there is nothing to leak or unschedule.
    const cycleTicks = resolveTicks + restTicks
    let tick = 0

    setGlitching(BERSERK_ART.map((row, index) => glitchRow(row, 0, index)))

    const id = window.setInterval(() => {
      tick += 1

      const phase = tick % cycleTicks

      if (phase === 0) {
        setGlitching(BERSERK_ART.map((row, index) => glitchRow(row, 0, index)))

        return
      }

      if (phase >= resolveTicks) {
        setGlitching(null)

        return
      }

      setGlitching(BERSERK_ART.map((row, index) => glitchRow(row, phase / resolveTicks, index)))
    }, GLITCH_TICK_MS)

    return () => window.clearInterval(id)
  }, [leaving])

  return (
    <div className="boot-stack boot-berserk">
      <div className="boot-berserk-art" data-leaving={leaving || undefined}>
        {(glitching ?? BERSERK_ART).map((row, index) => (
          <div key={index}>{row}</div>
        ))}
      </div>
      {/* The mark is the whole screen. The boot is still announced — the headline and the honest
          line — but nothing is drawn beside the art. */}
      <div className="sr-only">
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

  // The disable is for the offset counter below: this screen's own scroll position, not an atom mirror.
  // eslint-disable-next-line hermes-desktop/no-atom-mirrored-ref -- legitimate non-atom ref write (see eslint rule comment)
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

// Enough columns that the field reads as rain on a wide window, and a trail long enough to fall
// across the whole screen rather than a short streak in the middle.
const RAIN_COLUMNS = 20
const RAIN_TRAIL = 34

function GlyphRain({ leaving, ...copy }: BootScreenProps) {
  // One column set per mount: re-randomising every render would make the rain stutter.
  const columns = useMemo(
    () =>
      Array.from({ length: RAIN_COLUMNS }, (_, index) => ({
        left: `${(index * 100) / RAIN_COLUMNS + 1.5}%`,
        duration: `${6 + Math.random() * 7}s`,
        delay: `${-Math.random() * 8}s`,
        glyphs: Array.from({ length: RAIN_TRAIL }, () => RAIN_GLYPHS[(Math.random() * RAIN_GLYPHS.length) | 0]).join('')
      })),
    []
  )

  return (
    <div className="boot-stack boot-rain">
      <div aria-hidden="true" className="boot-rain-field">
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

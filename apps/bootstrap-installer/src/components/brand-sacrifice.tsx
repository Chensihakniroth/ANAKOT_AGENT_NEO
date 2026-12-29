import { type RefObject, useEffect, useRef } from 'react'

import { cn } from '../lib/utils'

// How far the pointer can pull each fringe, as a share of the mark's width.
const PULL = 0.006

/** Leans the mark's colour fringes toward the pointer: its offset from the mark's centre, over
 *  half the window, sets `--brand-pull-x/-y` for `.brand-sacrifice` to apply. */
function usePointerPull(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const mark = ref.current

    if (!mark) {
      return
    }

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let frame = 0

    const rest = () => {
      cancelAnimationFrame(frame)
      delete mark.dataset.pulled
      mark.style.removeProperty('--brand-pull-x')
      mark.style.removeProperty('--brand-pull-y')
    }

    const move = ({ clientX, clientY }: PointerEvent) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = mark.getBoundingClientRect()
        const reach = box.width * PULL
        const lean = (offset: number, span: number) => Math.max(-1, Math.min(1, offset / (span / 2))) * reach

        mark.dataset.pulled = ''
        mark.style.setProperty(
          '--brand-pull-x',
          `${lean(clientX - box.left - box.width / 2, window.innerWidth).toFixed(2)}px`
        )
        mark.style.setProperty(
          '--brand-pull-y',
          `${lean(clientY - box.top - box.height / 2, window.innerHeight).toFixed(2)}px`
        )
      })
    }

    // The preference can change while the mark is up, so follow it instead of reading it once.
    const follow = () => {
      if (reduced?.matches) {
        window.removeEventListener('pointermove', move)
        rest()
      } else {
        window.addEventListener('pointermove', move, { passive: true })
      }
    }

    follow()
    reduced?.addEventListener('change', follow)
    document.documentElement.addEventListener('pointerleave', rest)

    return () => {
      reduced?.removeEventListener('change', follow)
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', rest)
      rest()
    }
  }, [ref])
}

// The Brand of Sacrifice every installer screen opens with, drawn by
// `.brand-sacrifice` in the desktop stylesheet this app imports (the three
// children are the mark and its green and red fringes).
export function BrandSacrifice({ className, ...props }: React.ComponentProps<'div'>) {
  const ref = useRef<HTMLDivElement>(null)
  usePointerPull(ref)

  return (
    <div
      aria-label="Anakot Agent"
      className={cn('brand-sacrifice', className)}
      ref={ref}
      role="img"
      {...props}
    >
      <span />
      <span />
      <span />
    </div>
  )
}

import { createContext, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import { useI18n } from '@/i18n'
import { findBarKeyAction, formatMatchLabel } from '@/lib/find-in-page'
import { clearFindMatches, collectFindMatches, type FindMatch, paintFindMatches } from '@/lib/text-find'

/** Marker the ⌘F router looks for on the focused element's ancestors. */
export const PREVIEW_FIND_ATTR = 'data-preview-find'

const PREVIEW_FIND_EVENT = 'anakot:preview-find'

/** What the preview host can ask a document view to do with its zoom. */
export type PreviewZoomCommand = 'in' | 'out' | 'reset'

/**
 * The host's side of the preview's zoom: a small bus each view subscribes to,
 * so ⌘± / ⌘0 reach whichever document view is mounted without a global store.
 */
export interface PreviewZoomBus {
  emit: (command: PreviewZoomCommand) => void
  subscribe: (handler: (command: PreviewZoomCommand) => void) => () => void
}

export const PreviewZoomContext = createContext<PreviewZoomBus | null>(null)

function createZoomBus(): PreviewZoomBus {
  const handlers = new Set<(command: PreviewZoomCommand) => void>()

  return {
    emit: command => {
      for (const handler of handlers) {
        handler(command)
      }
    },
    subscribe: handler => {
      handlers.add(handler)

      return () => {
        handlers.delete(handler)
      }
    }
  }
}

function zoomCommandFromKey(event: { altKey: boolean; ctrlKey: boolean; key: string; metaKey: boolean }) {
  if ((!event.metaKey && !event.ctrlKey) || event.altKey) {
    return null
  }

  if (event.key === '0') {
    return 'reset' as const
  }

  if (event.key === '=' || event.key === '+') {
    return 'in' as const
  }

  return event.key === '-' || event.key === '_' ? ('out' as const) : null
}

/**
 * Send ⌘F to the document search when a preview owns focus, the way a focused
 * editor owns its own find. Returns false when no preview has focus, so the
 * caller falls through to the chat's find bar.
 */
export function focusPreviewFind(activeElement: Element | null = document.activeElement): boolean {
  const host = activeElement?.closest?.(`[${PREVIEW_FIND_ATTR}]`)

  if (!host) {
    return false
  }

  host.dispatchEvent(new CustomEvent(PREVIEW_FIND_EVENT))

  return true
}

/**
 * The find box for a previewed document (⌘F while the preview has focus).
 *
 * Searches the rendered document — Word pages or a sheet grid — rather than the
 * window, so matches never come from the chat behind it. Enter / ⇧Enter step,
 * Escape closes, and the counter shows where the current match sits.
 */
export function PreviewFindHost({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  const hostRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [zoomBus] = useState(createZoomBus)
  const [open, setOpen] = useState(false)
  const [openRequest, setOpenRequest] = useState(0)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<FindMatch[]>([])
  const [current, setCurrent] = useState(0)

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setMatches([])
    setCurrent(0)
    clearFindMatches()
    hostRef.current?.focus({ preventScroll: true })
  }, [])

  // ⌘F routed here by the keybind handler (the focused preview owns the chord).
  // Every request re-arms `openRequest`, so repeating ⌘F while the box is up
  // still selects the term.
  useEffect(() => {
    const host = hostRef.current

    if (!host) {
      return undefined
    }

    const onOpen = () => {
      setOpen(true)
      setOpenRequest(request => request + 1)
    }

    host.addEventListener(PREVIEW_FIND_EVENT, onOpen)

    return () => host.removeEventListener(PREVIEW_FIND_EVENT, onOpen)
  }, [])

  // Focus once the box is really in the DOM: a state update from a native
  // listener commits a tick later than the handler that asked for it.
  useEffect(() => {
    if (!open) {
      return
    }

    inputRef.current?.focus()
    inputRef.current?.select()
  }, [open, openRequest])

  const search = useCallback(() => {
    const root = contentRef.current

    if (!root || !query) {
      setMatches([])
      setCurrent(0)
      clearFindMatches()

      return
    }

    setMatches(collectFindMatches(root, query))
    setCurrent(0)
  }, [query])

  // Search whenever the term changes, and again if the document re-lays out
  // under an open search (a Word document paginates a frame after it loads).
  useEffect(() => {
    if (!open) {
      return
    }

    search()
  }, [open, search])

  useEffect(() => {
    const root = contentRef.current

    if (!open || !query || !root || typeof MutationObserver === 'undefined') {
      return undefined
    }

    let frame: null | number = null
    const observer = new MutationObserver(() => {
      frame ??= requestAnimationFrame(() => {
        frame = null
        search()
      })
    })

    observer.observe(root, { characterData: true, childList: true, subtree: true })

    return () => {
      observer.disconnect()

      if (frame !== null) {
        cancelAnimationFrame(frame)
      }
    }
  }, [open, query, search])

  // Paint the matches and bring the current one into view.
  useEffect(() => {
    if (!open || !query) {
      clearFindMatches()

      return
    }

    paintFindMatches(matches, current)
    matches[current]?.ranges[0]?.startContainer.parentElement?.scrollIntoView?.({
      block: 'center',
      inline: 'nearest'
    })
  }, [current, matches, open, query])

  useEffect(() => () => clearFindMatches(), [])

  const step = useCallback(
    (delta: number) => {
      setCurrent(index => (matches.length === 0 ? 0 : (index + delta + matches.length) % matches.length))
    },
    [matches.length]
  )

  useEffect(() => {
    if (!open) {
      return undefined
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const action = findBarKeyAction(event, { inInput: event.target === inputRef.current })

      if (!action) {
        return
      }

      event.preventDefault()
      event.stopPropagation()

      if (action === 'close') {
        close()
      } else {
        step(action === 'next' ? 1 : -1)
      }
    }

    window.addEventListener('keydown', onKeyDown, { capture: true })

    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [close, open, step])

  return (
    <PreviewZoomContext.Provider value={zoomBus}>
      <div
        className="relative h-full outline-none"
        onKeyDown={event => {
          const command = zoomCommandFromKey(event)

          if (!command) {
            return
          }

          event.preventDefault()
          zoomBus.emit(command)
        }}
        onMouseDown={event => {
          const target = event.target as HTMLElement

          if (target.closest?.('input, button, textarea, select, a, [role="tab"]')) {
            return
          }

          hostRef.current?.focus({ preventScroll: true })
        }}
        ref={hostRef}
        tabIndex={-1}
        {...{ [PREVIEW_FIND_ATTR]: '' }}
      >
        <div className="h-full" ref={contentRef}>
          {children}
        </div>
        {open && (
          <div
            className="absolute top-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground shadow-md"
            data-find-skip=""
            role="search"
          >
            <input
              aria-label={t.preview.findPlaceholder}
              className="w-40 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
              onChange={event => setQuery(event.target.value)}
              placeholder={t.preview.findPlaceholder}
              ref={inputRef}
              value={query}
            />
            <span className="min-w-10 text-right text-[11px] text-muted-foreground tabular-nums">
              {formatMatchLabel(query, current + 1, matches.length)}
            </span>
            <button
              aria-label={t.findInPage.previous}
              className="rounded px-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => step(-1)}
              type="button"
            >
              ↑
            </button>
            <button
              aria-label={t.findInPage.next}
              className="rounded px-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => step(1)}
              type="button"
            >
              ↓
            </button>
            <button
              aria-label={t.common.close}
              className="rounded px-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={close}
              type="button"
            >
              ×
            </button>
          </div>
        )}
      </div>
    </PreviewZoomContext.Provider>
  )
}

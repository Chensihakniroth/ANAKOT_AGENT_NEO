/**
 * Find text inside a rendered DOM subtree — the Office preview's pages and grid.
 *
 * The window's find bar drives Electron's `findInPage`, which searches the whole
 * window (chat and document alike), so a previewed document needs its own
 * search. This walks the text nodes, groups them by their nearest non-inline
 * ancestor (a paragraph, a cell) so a match can straddle styled run boundaries,
 * and hands back each match as the ranges covering it — ready to paint with the
 * CSS Custom Highlight API without touching the document's DOM.
 */

/** One match, as the ranges that cover it (usually one per text node it spans). */
export interface FindMatch {
  ranges: Range[]
}

/** Anything the search must not read: the find box itself, hidden layout copies. */
const SKIP_SELECTOR = '[data-find-skip], [aria-hidden="true"], script, style, noscript, input, textarea'

interface FindSegment {
  end: number
  node: Text
  start: number
}

interface FindBlock {
  segments: FindSegment[]
  text: string
}

export const FIND_HIGHLIGHT_ALL = 'preview-find'
export const FIND_HIGHLIGHT_CURRENT = 'preview-find-current'

/** Which ancestor counts as the match boundary: the nearest one that is not inline. */
function groupOf(text: Text, root: HTMLElement, inlineCache: WeakMap<Element, boolean>): Element {
  let element = text.parentElement

  while (element && element !== root) {
    let inline = inlineCache.get(element)

    if (inline === undefined) {
      const display = element.ownerDocument.defaultView?.getComputedStyle(element).display ?? 'block'
      inline = display === 'inline' || display === 'contents'
      inlineCache.set(element, inline)
    }

    if (!inline) {
      return element
    }

    element = element.parentElement
  }

  return root
}

/** Every occurrence of `query` in `root`, in document order. */
export function collectFindMatches(root: HTMLElement, query: string): FindMatch[] {
  const needle = query.toLowerCase()

  if (!needle) {
    return []
  }

  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const inlineCache = new WeakMap<Element, boolean>()
  const blocks = new Map<Element, FindBlock>()

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    const parent = text.parentElement

    if (!text.data || !parent || parent.closest(SKIP_SELECTOR)) {
      continue
    }

    const group = groupOf(text, root, inlineCache)
    let block = blocks.get(group)

    if (!block) {
      block = { segments: [], text: '' }
      blocks.set(group, block)
    }

    block.segments.push({ end: block.text.length + text.data.length, node: text, start: block.text.length })
    block.text += text.data
  }

  const matches: FindMatch[] = []

  for (const block of blocks.values()) {
    const haystack = block.text.toLowerCase()
    let from = 0

    while (from <= haystack.length - needle.length) {
      const index = haystack.indexOf(needle, from)

      if (index < 0) {
        break
      }

      const end = index + needle.length
      const ranges: Range[] = []

      for (const segment of block.segments) {
        if (segment.end <= index) {
          continue
        }

        if (segment.start >= end) {
          break
        }

        const range = doc.createRange()
        range.setStart(segment.node, Math.max(index, segment.start) - segment.start)
        range.setEnd(segment.node, Math.min(end, segment.end) - segment.start)
        ranges.push(range)
      }

      if (ranges.length > 0) {
        matches.push({ ranges })
      }

      from = end
    }
  }

  return matches
}

interface HighlightRegistry {
  delete(name: string): boolean
  set(name: string, highlight: unknown): void
}

function highlightRegistry(): HighlightRegistry | null {
  const registry = (globalThis.CSS as unknown as { highlights?: HighlightRegistry } | undefined)?.highlights
  const ctor = (globalThis as { Highlight?: new (...ranges: AbstractRange[]) => unknown }).Highlight

  return registry && typeof ctor === 'function' ? registry : null
}

/** Paint every match, with the current one standing out — nothing touches the DOM. */
export function paintFindMatches(matches: FindMatch[], current: number): void {
  const registry = highlightRegistry()
  const ctor = (globalThis as { Highlight?: new (...ranges: AbstractRange[]) => unknown }).Highlight

  if (!registry || !ctor) {
    return
  }

  const all = matches.flatMap(match => match.ranges)
  const active = matches[current]?.ranges ?? []

  registry.set(FIND_HIGHLIGHT_ALL, new ctor(...all))

  if (active.length > 0) {
    registry.set(FIND_HIGHLIGHT_CURRENT, new ctor(...active))
  } else {
    registry.delete(FIND_HIGHLIGHT_CURRENT)
  }
}

export function clearFindMatches(): void {
  const registry = highlightRegistry()

  registry?.delete(FIND_HIGHLIGHT_ALL)
  registry?.delete(FIND_HIGHLIGHT_CURRENT)
}

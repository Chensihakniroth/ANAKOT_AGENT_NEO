/**
 * Live-caption arithmetic for the Overview's Live tab: which sentence of the spoken reply is
 * sounding on the playback clock, and how far through its words the voice has got. Pure — the
 * player owns the clock and the store, this only maps seconds to a cursor.
 */

/** One spoken sentence placed on the playback clock (seconds, the AudioContext's own). */
export interface CaptionSpan {
  /** End of the sentence on the playback clock. */
  endAt: number
  /** Start of the sentence on the playback clock. */
  startAt: number
  /** The sentence's words as the voice reads them. */
  text: string
}

export interface CaptionCursor {
  /** Index of the sounding span: 0 before the first has started, -1 when there are none. */
  index: number
  /** 0..1 through the sounding span. */
  progress: number
}

/** The span sounding at `now` (seconds on the spans' clock) and the fraction of it spoken. */
export function captionCursorAt(spans: readonly CaptionSpan[], now: number): CaptionCursor {
  if (spans.length === 0) {
    return { index: -1, progress: 0 }
  }

  for (let index = spans.length - 1; index >= 0; index -= 1) {
    const span = spans[index]

    if (now >= span.startAt) {
      const length = span.endAt - span.startAt
      const progress = length > 0 ? Math.min(1, Math.max(0, (now - span.startAt) / length)) : 1

      return { index, progress }
    }
  }

  // Before the first sentence starts: the first line is the one about to be spoken.
  return { index: 0, progress: 0 }
}

export function captionWords(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
}

/** Index of the word sounding at `progress` (0..1) inside `words`, weighted by character share. */
export function captionWordAt(words: readonly string[], progress: number): number {
  const total = words.reduce((sum, word) => sum + word.length, 0)

  if (total === 0 || progress <= 0) {
    return 0
  }

  const target = progress * total
  let seen = 0

  for (let index = 0; index < words.length; index += 1) {
    seen += words[index].length

    if (target <= seen) {
      return index
    }
  }

  return Math.max(0, words.length - 1)
}

/** The three caption lines the Live tab shows for a cursor over `lines`. */
export interface CaptionLines {
  active: string
  next: string
  previous: string
}

/** Slice the line window around `cursor.index`; missing neighbours are ''. */
export function captionWindow(lines: readonly string[], index: number): CaptionLines {
  if (index < 0 || index >= lines.length) {
    return { active: '', next: '', previous: '' }
  }

  return {
    active: lines[index],
    next: lines[index + 1] ?? '',
    previous: lines[index - 1] ?? ''
  }
}

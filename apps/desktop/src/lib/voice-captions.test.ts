import { describe, expect, it } from 'vitest'

import { captionCursorAt, type CaptionSpan, captionWindow, captionWordAt, captionWords } from './voice-captions'

const SPANS: CaptionSpan[] = [
  { endAt: 2, startAt: 0, text: 'One two.' },
  { endAt: 6, startAt: 2, text: 'Three four five.' }
]

describe('captionCursorAt', () => {
  it('picks the span sounding at the clock time', () => {
    expect(captionCursorAt(SPANS, 1)).toEqual({ index: 0, progress: 0.5 })
    expect(captionCursorAt(SPANS, 4)).toEqual({ index: 1, progress: 0.5 })
  })

  it('shows the first line about to be spoken before it starts', () => {
    expect(captionCursorAt(SPANS, -1)).toEqual({ index: 0, progress: 0 })
  })

  it('holds the last line at full progress once the audio has passed it', () => {
    expect(captionCursorAt(SPANS, 10)).toEqual({ index: 1, progress: 1 })
  })

  it('has no line without spans', () => {
    expect(captionCursorAt([], 5)).toEqual({ index: -1, progress: 0 })
  })
})

describe('captionWordAt', () => {
  const words = captionWords('the quick brown fox')

  it('splits on whitespace and drops empties', () => {
    expect(captionWords('  a   b ')).toEqual(['a', 'b'])
    expect(captionWords('')).toEqual([])
  })

  it('advances across the line by character share', () => {
    expect(captionWordAt(words, 0)).toBe(0)
    expect(captionWordAt(words, 0.5)).toBe(1)
    expect(captionWordAt(words, 0.99)).toBe(3)
  })

  it('never returns an index past the last word', () => {
    expect(captionWordAt(words, 1)).toBe(3)
    expect(captionWordAt(words, 7)).toBe(3)
    expect(captionWordAt([], 0.5)).toBe(0)
  })
})

describe('captionWindow', () => {
  const lines = ['one', 'two', 'three']

  it('returns the previous, active and next lines around the cursor', () => {
    expect(captionWindow(lines, 1)).toEqual({ active: 'two', next: 'three', previous: 'one' })
  })

  it('leaves missing neighbours empty', () => {
    expect(captionWindow(lines, 0)).toEqual({ active: 'one', next: 'two', previous: '' })
    expect(captionWindow(lines, 2)).toEqual({ active: 'three', next: '', previous: 'two' })
    expect(captionWindow(lines, -1)).toEqual({ active: '', next: '', previous: '' })
  })
})

import { describe, expect, it } from 'vitest'

import { pageEntryHeight, paginateBlocks } from './docx-pagination'

const blocks = (...heights: number[]): { height: number }[] => heights.map(height => ({ height }))

describe('paginateBlocks', () => {
  it('fills a page until the next block would overflow', () => {
    expect(paginateBlocks(blocks(40, 40, 40, 40), 100)).toEqual([
      [0, 1],
      [2, 3]
    ])
  })

  it('never leaves an empty page behind a block that exactly fills one', () => {
    expect(paginateBlocks(blocks(50, 50, 50), 100)).toEqual([[0, 1], [2]])
  })

  it('honours a page break the document asks for', () => {
    const metrics = [
      { height: 10 },
      { height: 10, breakBefore: true },
      { height: 10, breakAfter: true },
      { height: 10 }
    ]

    expect(paginateBlocks(metrics, 500)).toEqual([[0], [1, 2], [3]])
  })

  it('gives a block taller than a page its own page', () => {
    expect(paginateBlocks(blocks(10, 400, 10), 100)).toEqual([[0], [1], [2]])
  })

  it('keeps a heading with the block it introduces instead of stranding it at the foot of a page', () => {
    const metrics = [{ height: 60 }, { height: 20, keepWithNext: true }, { height: 40 }, { height: 20 }]

    // 60 fits alone; the heading (20) plus its paragraph (40) do not, so both move down.
    expect(paginateBlocks(metrics, 70)).toEqual([[0], [1, 2], [3]])
  })

  it('chains keepWithNext blocks and starts a new page after a break they carry', () => {
    const metrics = [
      { height: 30, keepWithNext: true },
      { height: 30, keepWithNext: true },
      { breakBefore: true, height: 30 },
      { height: 30 }
    ]

    expect(paginateBlocks(metrics, 100)).toEqual([
      [0, 1],
      [2, 3]
    ])
  })

  it('leaves no empty page when a break lands at the end of the document', () => {
    expect(paginateBlocks([{ height: 10 }, { breakAfter: true, height: 10 }], 100)).toEqual([[0, 1]])
  })

  it('falls back to one page when nothing could be measured', () => {
    expect(paginateBlocks(blocks(0, 0, 0), 100)).toEqual([[0, 1, 2]])
    expect(paginateBlocks(blocks(10), 0)).toEqual([[0]])
  })

  it('returns no pages for an empty document', () => {
    expect(paginateBlocks([], 100)).toEqual([])
  })

  it('leaves a table that fits on one page as a plain block entry', () => {
    const metrics = [{ height: 100, parts: { headerParts: 1, heights: [50, 100] } }]

    expect(paginateBlocks(metrics, 300)).toEqual([[0]])
  })

  it('breaks a table between rows and repeats its header rows on the following pages', () => {
    const metrics = [{ height: 100 }, { height: 450, parts: { headerParts: 1, heights: [50, 100, 100, 100, 100] } }]

    expect(paginateBlocks(metrics, 300)).toEqual([
      [0, { block: 1, from: 0, to: 2 }],
      [{ block: 1, from: 2, to: 4 }],
      [{ block: 1, from: 4, to: 5 }]
    ])
  })

  it('moves a table to a fresh page instead of leaving it unfilled when no row fits', () => {
    const metrics = [{ height: 290 }, { height: 150, parts: { headerParts: 0, heights: [50, 50, 50] } }]

    // 10 px left on page 1 cannot hold a row, so the whole table starts page 2.
    expect(paginateBlocks(metrics, 300)).toEqual([[0], [1]])
  })

  it('gives a single row taller than a page a page of its own', () => {
    const metrics = [{ height: 50, parts: { headerParts: 0, heights: [40, 400, 40] } }]

    expect(paginateBlocks(metrics, 200)).toEqual([
      [{ block: 0, from: 0, to: 1 }],
      [{ block: 0, from: 1, to: 2 }],
      [{ block: 0, from: 2, to: 3 }]
    ])
  })

  it('reports the height each page entry occupies', () => {
    const table = { height: 450, parts: { headerParts: 1, heights: [50, 100, 100, 100, 100] } }

    expect(pageEntryHeight(0, { height: 30 })).toBe(30)
    expect(pageEntryHeight({ block: 0, from: 0, to: 2 }, table)).toBe(150)
    expect(pageEntryHeight({ block: 0, from: 2, to: 4 }, table)).toBe(250)
    expect(pageEntryHeight({ block: 0, from: 4, to: 5 }, table)).toBe(150)
  })

  it('breaks a paragraph between lines instead of pushing it whole to the next page', () => {
    const metrics = [
      { height: 250 },
      { height: 150, parts: { headerParts: 0, heights: [25, 25, 25, 25, 25, 25], minParts: 2 } }
    ]

    expect(paginateBlocks(metrics, 300)).toEqual([[0, { block: 1, from: 0, to: 2 }], [{ block: 1, from: 2, to: 6 }]])
  })

  it('moves a paragraph down rather than leave a single line behind (widow floor)', () => {
    const metrics = [
      { height: 270 },
      { height: 100, parts: { headerParts: 0, heights: [20, 20, 20, 20, 20], minParts: 2 } }
    ]

    // Only one line fits in the 30 px left: the whole paragraph starts page 2.
    expect(paginateBlocks(metrics, 300)).toEqual([[0], [1]])
  })

  it('gives up a line on the first page so the next page keeps two lines (orphan floor)', () => {
    const metrics = [
      { height: 200 },
      { height: 120, parts: { headerParts: 0, heights: [20, 20, 20, 20, 20, 20], minParts: 2 } }
    ]

    expect(paginateBlocks(metrics, 300)).toEqual([[0, { block: 1, from: 0, to: 4 }], [{ block: 1, from: 4, to: 6 }]])
  })
})

import { describe, expect, it } from 'vitest'

import { paginateBlocks } from './docx-pagination'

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

  it('falls back to one page when nothing could be measured', () => {
    expect(paginateBlocks(blocks(0, 0, 0), 100)).toEqual([[0, 1, 2]])
    expect(paginateBlocks(blocks(10), 0)).toEqual([[0]])
  })

  it('returns no pages for an empty document', () => {
    expect(paginateBlocks([], 100)).toEqual([])
  })
})

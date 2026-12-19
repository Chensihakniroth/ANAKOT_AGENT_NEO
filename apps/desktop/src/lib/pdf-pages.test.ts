import { describe, expect, it } from 'vitest'

import { countPdfPages } from './pdf-pages'

const dataUrl = (text: string) => `data:application/pdf;base64,${Buffer.from(text).toString('base64')}`

describe('countPdfPages', () => {
  it('counts page objects and ignores the pages tree node', () => {
    const pdf = [
      '1 0 obj << /Type /Pages /Count 3 >> endobj',
      '2 0 obj << /Type /Page /Parent 1 0 R >> endobj',
      '3 0 obj << /Type /Page /Parent 1 0 R >> endobj',
      '4 0 obj << /Type /Page /Parent 1 0 R >> endobj'
    ].join('\n')

    expect(countPdfPages(dataUrl(pdf))).toBe(3)
  })

  it('answers 0 for anything that is not a decodable PDF data URL', () => {
    expect(countPdfPages('not-a-data-url')).toBe(0)
    expect(countPdfPages('data:application/pdf;base64,@@@')).toBe(0)
    expect(countPdfPages(dataUrl('no page objects here'))).toBe(0)
  })
})

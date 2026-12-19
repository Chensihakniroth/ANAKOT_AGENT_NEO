import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { DocxPreviewModel, XlsxPreviewModel } from '@/lib/office-preview'

import { DocxPreview, OfficePreview, XlsxPreview } from './preview-office'

const DOCX_MODEL: DocxPreviewModel = {
  blocks: [
    { kind: 'paragraph', level: 1, runs: [{ text: 'Quarterly Report' }] },
    { kind: 'paragraph', runs: [{ text: 'Hello ' }, { bold: true, text: 'world' }] },
    { kind: 'paragraph', list: true, runs: [{ text: 'First item' }] },
    {
      bordered: true,
      columnWidthsPt: [120, 90],
      kind: 'table',
      rows: [
        [
          { runs: [{ bold: true, text: 'Region' }], text: 'Region' },
          { runs: [{ bold: true, text: 'Sales' }], text: 'Sales' }
        ],
        [{ runs: [{ text: 'North' }], text: 'North' }, { runs: [{ text: '120' }], text: '120' }]
      ]
    }
  ],
  kind: 'docx',
  truncated: false
}

const XLSX_MODEL: XlsxPreviewModel = {
  kind: 'xlsx',
  sheets: [
    {
      name: 'Sales',
      rows: [
        [{ value: 'Item' }, { value: 'Qty' }],
        [{ value: 'Widget' }, { numeric: true, value: '42' }]
      ],
      truncated: false
    },
    { name: 'Notes', rows: [[{ value: 'note text' }]], truncated: false }
  ]
}

describe('DocxPreview', () => {
  afterEach(cleanup)

  it('renders headings, styled runs, list items and tables', () => {
    const { container } = render(<DocxPreview model={DOCX_MODEL} />)

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Quarterly Report')
    expect(container.querySelector('strong')?.textContent).toBe('world')
    expect(screen.getByText('First item')).toBeTruthy()
    expect(screen.getByText('North')).toBeTruthy()
    expect(container.querySelectorAll('table tr')).toHaveLength(2)
  })

  it('says so when the document has no visible text', () => {
    render(<DocxPreview model={{ blocks: [], kind: 'docx', truncated: false }} />)

    expect(screen.getByText('This document has no visible text')).toBeTruthy()
  })

  it('notes when the document was cut short', () => {
    render(<DocxPreview model={{ ...DOCX_MODEL, truncated: true }} />)

    expect(screen.getByText('Showing the first part of this file.')).toBeTruthy()
  })
})

describe('XlsxPreview', () => {
  afterEach(cleanup)

  it('shows a spreadsheet grid with column letters and row numbers', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    expect(screen.getByRole('columnheader', { name: 'A' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'B' })).toBeTruthy()
    expect(screen.getByRole('cell', { name: 'Widget' })).toBeTruthy()
    expect(screen.getByText('42')).toBeTruthy()
  })

  it('switches sheets from the tab bar', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }))

    expect(screen.getByRole('cell', { name: 'note text' })).toBeTruthy()
    expect(screen.queryByRole('cell', { name: 'Widget' })).toBeNull()
  })

  it('omits the tab bar for a single-sheet workbook and reports an empty sheet', () => {
    render(<XlsxPreview model={{ kind: 'xlsx', sheets: [{ name: 'Empty', rows: [], truncated: false }] }} />)

    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByText('This sheet is empty')).toBeTruthy()
  })
})

describe('OfficePreview', () => {
  afterEach(cleanup)

  it('renders the sheet view for a workbook model', () => {
    render(<OfficePreview model={XLSX_MODEL} />)

    expect(screen.getByRole('tab', { name: 'Sales' })).toBeTruthy()
  })
})

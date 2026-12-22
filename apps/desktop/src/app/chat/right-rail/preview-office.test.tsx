import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { writeClipboardText } from '@/lib/clipboard'
import { openExternalLink } from '@/lib/external-link'
import type { DocxPreviewModel, XlsxPreviewModel } from '@/lib/office-preview'

import { DocxPreview } from './docx-preview'
import { focusPreviewFind } from './preview-find'
import { OfficePreview, XlsxPreview } from './preview-office'

vi.mock('@/lib/clipboard', () => ({ writeClipboardText: vi.fn(async () => undefined) }))
vi.mock('@/lib/external-link', () => ({ openExternalLink: vi.fn() }))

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
        [
          { runs: [{ text: 'North' }], text: 'North' },
          { runs: [{ text: '120' }], text: '120' }
        ]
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

  it('preserves styled paragraphs and nested tables inside Word table cells', () => {
    const model: DocxPreviewModel = {
      blocks: [
        {
          kind: 'table',
          rows: [
            [
              {
                blocks: [
                  { kind: 'paragraph', runs: [{ italic: true, text: 'Cell paragraph' }] },
                  {
                    kind: 'table',
                    rows: [[{ runs: [{ text: 'Nested cell' }], text: 'Nested cell' }]]
                  }
                ],
                runs: [{ italic: true, text: 'Cell paragraph' }, { text: 'Nested cell' }],
                text: 'Cell paragraph\nNested cell'
              }
            ]
          ]
        }
      ],
      kind: 'docx',
      truncated: false
    }
    const { container } = render(<DocxPreview model={model} />)

    expect(container.querySelector('td em')?.textContent).toBe('Cell paragraph')
    expect(container.querySelector('td table td')?.textContent).toBe('Nested cell')
  })

  it('aligns a running header on its tab stops instead of a default tab', () => {
    const model: DocxPreviewModel = {
      blocks: [
        {
          kind: 'paragraph',
          runs: [{ text: 'Linux Administration I' }, { text: '\t' }, { text: 'Midterm report' }],
          tabStops: [{ align: 'right', positionPt: 491.75 }]
        }
      ],
      kind: 'docx',
      truncated: false
    }
    render(<DocxPreview model={model} />)

    const trailing = screen.getByText('Midterm report').parentElement

    expect(trailing?.style.textAlign).toBe('right')
    expect(trailing?.style.flex).toBe('1 1 auto')
    expect(screen.getByText('Linux Administration I').parentElement?.style.flex).toBe('0 0 auto')
  })

  it('preserves image proportions when the available cell width constrains the image', () => {
    const model: DocxPreviewModel = {
      blocks: [
        {
          kind: 'paragraph',
          runs: [{ image: { heightPx: 100, src: 'data:image/png;base64,AA==', widthPx: 200 }, text: '' }]
        }
      ],
      kind: 'docx',
      truncated: false
    }
    const { container } = render(<DocxPreview model={model} />)
    const image = container.querySelector('img')

    expect(image?.style.width).toBe('200px')
    expect(image?.style.height).toBe('auto')
    expect(image?.style.maxWidth).toBe('100%')
  })

  it('lays the document out as pages with a live page number in the footer', () => {
    const { container } = render(
      <DocxPreview
        model={{
          ...DOCX_MODEL,
          footer: {
            blocks: [
              {
                kind: 'paragraph',
                runs: [
                  { text: 'Page ' },
                  { field: 'page', text: '' },
                  { text: ' of ' },
                  { field: 'totalPages', text: '' }
                ]
              }
            ]
          }
        }}
      />
    )

    // The footer's runs are separate spans; read the line they form.
    expect(screen.getByText(/^Page$/).parentElement?.textContent).toBe('Page 1 of 1')
    // The footer sits on a page sheet (white, shadowed) of its own.
    expect(screen.getByText(/^Page$/).closest('div[class*="shadow-sm"]')).not.toBeNull()
  })

  it('re-lays out the newly opened document instead of reusing the previous page map', async () => {
    const { rerender } = render(<DocxPreview model={DOCX_MODEL} />)
    const next: DocxPreviewModel = {
      ...DOCX_MODEL,
      blocks: [...DOCX_MODEL.blocks, { kind: 'paragraph', runs: [{ text: 'New document tail' }] }]
    }

    rerender(<DocxPreview model={next} />)

    expect(await screen.findByText('New document tail')).toBeTruthy()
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

describe('DocxPreview links, zoom and page jumper', () => {
  afterEach(cleanup)

  it('opens a Word hyperlink in the system browser instead of navigating the app', () => {
    const model: DocxPreviewModel = {
      blocks: [
        { kind: 'paragraph', runs: [{ text: 'See ' }, { link: 'https://example.com/guide', text: 'the guide' }] }
      ],
      kind: 'docx',
      truncated: false
    }

    render(<DocxPreview model={model} />)
    const anchor = screen.getByRole('link', { name: 'the guide' })

    expect(anchor.getAttribute('href')).toBe('https://example.com/guide')
    fireEvent.click(anchor)
    expect(vi.mocked(openExternalLink)).toHaveBeenCalledWith('https://example.com/guide')
  })

  it('steps the page zoom and returns to fit on reset', () => {
    render(<DocxPreview model={DOCX_MODEL} />)
    const resetZoom = () => screen.getByRole('button', { name: 'Reset zoom' }).textContent
    const fit = resetZoom()

    expect(fit).toBe('30%')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(resetZoom()).toBe('38%')
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
    expect(resetZoom()).toBe(fit)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(resetZoom()).toBe('22%')
  })

  it('shows which page is on screen and clamps a typed page number', () => {
    render(<DocxPreview model={DOCX_MODEL} />)
    const page = () => screen.getByLabelText('Page') as HTMLInputElement

    expect(page().value).toBe('1')
    expect(screen.getByText('/ 1')).toBeTruthy()

    fireEvent.change(page(), { target: { value: '9' } })
    fireEvent.keyDown(page(), { key: 'Enter' })
    expect(page().value).toBe('1')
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

describe('XlsxPreview cell selection', () => {
  afterEach(() => {
    cleanup()
    vi.mocked(writeClipboardText).mockClear()
  })

  const scrollBox = () => document.querySelector('[tabindex="0"]') as HTMLDivElement

  const select = (name: string, init: { shiftKey?: boolean } = {}) => {
    const cell = screen.getByRole('cell', { name })
    fireEvent.mouseDown(cell, init)
    return cell
  }

  it('marks a clicked cell and copies just that cell', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    const cell = select('Widget')

    expect(cell.style.boxShadow).toContain('#107c41')

    fireEvent.keyDown(scrollBox(), { ctrlKey: true, key: 'c' })

    expect(writeClipboardText).toHaveBeenCalledWith('Widget')
  })

  it('shift-clicks a range and copies it as TSV rows', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    select('Item')
    select('42', { shiftKey: true })

    fireEvent.keyDown(scrollBox(), { ctrlKey: true, key: 'c' })

    expect(writeClipboardText).toHaveBeenCalledWith('Item\tQty\nWidget\t42')
  })

  it('drags across cells to extend the range', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    select('Widget')
    fireEvent.mouseEnter(screen.getByRole('cell', { name: '42' }))
    fireEvent.mouseUp(scrollBox())
    fireEvent.keyDown(scrollBox(), { metaKey: true, key: 'c' })

    expect(writeClipboardText).toHaveBeenCalledWith('Widget\t42')
  })

  it('moves the selection with the arrow keys and clears it with Escape', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    select('Item')
    fireEvent.keyDown(scrollBox(), { key: 'ArrowRight' })

    expect(screen.getByRole('cell', { name: 'Qty' }).style.boxShadow).toContain('#107c41')
    expect(screen.getByRole('cell', { name: 'Item' }).style.boxShadow).toBe('')

    fireEvent.keyDown(scrollBox(), { key: 'Escape' })

    expect(screen.getByRole('cell', { name: 'Qty' }).style.boxShadow).toBe('')
  })
})

describe('XlsxPreview zoom', () => {
  afterEach(cleanup)

  const zoomLabel = () => screen.getByRole('button', { name: 'Reset zoom' }).textContent

  it('zooms the grid in and out and resets to 100%', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    expect(zoomLabel()).toBe('100%')

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))

    expect(zoomLabel()).toBe('110%')
    expect((document.querySelector('[style*="zoom"]') as HTMLElement).style.zoom).toBe('110%')

    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))

    expect(zoomLabel()).toBe('100%')

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))

    expect(zoomLabel()).toBe('90%')
  })

  it('stops at the ends of the zoom range', () => {
    render(<XlsxPreview model={XLSX_MODEL} />)

    for (let step = 0; step < 4; step += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    }

    expect(zoomLabel()).toBe('75%')
    expect((screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('OfficePreview', () => {
  afterEach(cleanup)

  it('renders the sheet view for a workbook model', () => {
    render(<OfficePreview model={XLSX_MODEL} />)

    expect(screen.getByRole('tab', { name: 'Sales' })).toBeTruthy()
  })

  it('searches the document itself when the preview owns ⌘F', () => {
    const { container } = render(<OfficePreview model={DOCX_MODEL} />)
    const host = container.querySelector<HTMLElement>('[data-preview-find]')

    expect(host).toBeTruthy()
    host?.focus()
    let routed = false

    act(() => {
      routed = focusPreviewFind()
    })

    expect(routed).toBe(true)
    const input = screen.getByPlaceholderText('Find in document')
    fireEvent.change(input, { target: { value: 'world' } })
    expect(screen.getByText('1/1')).toBeTruthy()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByPlaceholderText('Find in document')).toBeNull()
  })

  it('leaves ⌘F to the chat when no preview is focused', () => {
    expect(focusPreviewFind(document.body)).toBe(false)
  })
})

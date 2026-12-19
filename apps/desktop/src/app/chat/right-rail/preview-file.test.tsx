import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setAlwaysExternalLinks } from '@/store/external-links'
import { $previewTabs } from '@/store/preview'

import { MarkdownPreview, OfficeFilePreview } from './preview-file'

// Behavior tests for the .md file preview renderer: input markdown goes
// through normalizeFilePreviewMath -> Streamdown (+ KaTeX math plugin) and must
// come out as real rendered elements, matching what the chat transcript
// renderer produces. Guards the regression where the preview was a bare
// Streamdown pass with no math plugin and no table/img/a components.
describe('MarkdownPreview', () => {
  afterEach(() => {
    cleanup()
  })

  it('renders block and inline math through KaTeX', () => {
    // KaTeX marks its output; raw "$" delimiters must be gone.
    const { container } = render(
      <MarkdownPreview
        text={'Formula:\n\n$$\nx = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}\n$$\n\nInline $a^2 + b^2 = c^2$ too.'}
      />
    )

    expect(container.querySelector('.katex')).not.toBeNull()
    expect(screen.queryByText(/\$\$/)).toBeNull()
  })

  it('renders GFM tables with header and body cells', () => {
    const { container } = render(<MarkdownPreview text={'| h1 | h2 |\n| --- | --- |\n| a | b |'} />)

    const table = container.querySelector('table')
    expect(table).not.toBeNull()
    expect(table?.querySelector('thead th')?.textContent).toBe('h1')
    expect(table?.querySelector('tbody td')?.textContent).toBe('a')
  })

  it('renders images with alt text', () => {
    const { container } = render(<MarkdownPreview text={'![a chart](https://example.com/chart.png)'} />)

    const img = container.querySelector('img')
    expect(img?.getAttribute('alt')).toBe('a chart')
    expect(img?.getAttribute('src')).toBe('https://example.com/chart.png')
  })

  it('opens an https link in the in-app browser instead of a blank window', async () => {
    $previewTabs.set([])
    setAlwaysExternalLinks(false)
    render(<MarkdownPreview text={'[docs](https://example.com/docs)'} />)

    const anchor = screen.getByRole('link', { name: 'docs' })
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })

    anchor.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)

    await waitFor(() => {
      expect(
        $previewTabs.get().some(tab => tab.target.kind === 'url' && tab.target.url === 'https://example.com/docs')
      ).toBe(true)
    })
  })

  it('scrolls a table-of-contents link to its heading without changing the app route', () => {
    $previewTabs.set([])

    const hash = window.location.hash
    const scroll = vi.fn()

    HTMLElement.prototype.scrollIntoView = scroll

    const { container } = render(
      <MarkdownPreview text={'## Managed Tiered KV Cache\n\n[jump](#managed-tiered-kv-cache)'} />
    )

    const heading = container.querySelector('#managed-tiered-kv-cache')

    expect(heading?.tagName).toBe('H2')
    fireEvent.click(screen.getByRole('link', { name: 'jump' }))
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(window.location.hash).toBe(hash)
    expect($previewTabs.get()).toEqual([])
  })

  it('scrolls to a heading whose TOC link uses a different Unicode normalization', () => {
    const scroll = vi.fn()

    HTMLElement.prototype.scrollIntoView = scroll

    render(<MarkdownPreview text={'## \u30D3\n\n[jump](#\u30D2\u3099)'} />)

    fireEvent.click(screen.getByRole('link', { name: 'jump' }))
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('opens a relative markdown link as the sibling file', async () => {
    $previewTabs.set([])
    render(<MarkdownPreview filePath="/vault/notes/index.md" text={'[next](../other.md)'} />)

    fireEvent.click(screen.getByRole('link', { name: 'next' }))

    await waitFor(() => {
      expect($previewTabs.get().some(tab => tab.target.kind === 'file' && tab.target.path === '/vault/other.md')).toBe(
        true
      )
    })
  })

  it('does not navigate a scriptable link', () => {
    $previewTabs.set([])

    const { container } = render(<MarkdownPreview text={'[bad](javascript:alert(1))'} />)

    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
    expect($previewTabs.get()).toEqual([])
  })
})

describe('OfficeFilePreview', () => {
  afterEach(() => {
    cleanup()
    delete (window as never as { anakotDesktop?: unknown }).anakotDesktop
  })

  it('renders a .docx target as a document instead of refusing it as binary', async () => {
    const bytes = zipSync({
      'word/document.xml': strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quarterly Report</w:t></w:r></w:p>' +
          '</w:body></w:document>'
      )
    })
    const readFileDataUrl = vi.fn(
      async () => `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`
    )

    Object.defineProperty(window, 'anakotDesktop', { configurable: true, value: { readFileDataUrl } })

    render(
      <OfficeFilePreview
        reloadKey={0}
        target={{
          binary: true,
          byteSize: 2048,
          kind: 'file',
          label: 'report.docx',
          language: 'text',
          path: '/work/report.docx',
          previewKind: 'docx',
          source: '/work/report.docx',
          url: 'file:///work/report.docx'
        }}
      />
    )

    const heading = await screen.findByRole('heading', { level: 1 })

    expect(heading.textContent).toBe('Quarterly Report')
    expect(readFileDataUrl).toHaveBeenCalledWith('/work/report.docx')
  })

  it('shows the Word file as LibreOffice pages, without a PDF viewer toolbar', async () => {
    const renderOfficePdf = vi.fn(async () => ({
      dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4 pages').toString('base64')}`,
      ok: true as const
    }))
    const createObjectURL = vi.fn(() => 'blob:office-pages')
    const revokeObjectURL = vi.fn()

    Object.defineProperty(window, 'anakotDesktop', { configurable: true, value: { renderOfficePdf } })
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })

    const { unmount } = render(
      <OfficeFilePreview
        reloadKey={0}
        target={{
          binary: true,
          byteSize: 2048,
          kind: 'file',
          label: 'report.docx',
          path: '/work/report.docx',
          previewKind: 'docx',
          source: '/work/report.docx',
          url: 'file:///work/report.docx'
        }}
      />
    )

    const frame = await screen.findByTitle('report.docx')

    expect(frame.tagName).toBe('IFRAME')
    expect(frame.getAttribute('src')).toBe('blob:office-pages#page=1&toolbar=0&navpanes=0&view=FitH')
    expect(renderOfficePdf).toHaveBeenCalledWith('/work/report.docx')
    expect(screen.queryByText(/Simplified layout/)).toBeNull()
    expect(createObjectURL).toHaveBeenCalledTimes(1)

    unmount()

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:office-pages')
  })

  it('offers page-by-page navigation over the LibreOffice pages', async () => {
    const pdf = [
      '%PDF-1.4',
      '1 0 obj << /Type /Pages /Count 3 >> endobj',
      '2 0 obj << /Type /Page >> endobj',
      '3 0 obj << /Type /Page >> endobj',
      '4 0 obj << /Type /Page >> endobj'
    ].join('\n')
    const renderOfficePdf = vi.fn(async () => ({
      dataUrl: `data:application/pdf;base64,${Buffer.from(pdf).toString('base64')}`,
      ok: true as const
    }))

    Object.defineProperty(window, 'anakotDesktop', { configurable: true, value: { renderOfficePdf } })
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:pages') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })

    render(
      <OfficeFilePreview
        reloadKey={0}
        target={{
          binary: true,
          byteSize: 2048,
          kind: 'file',
          label: 'report.docx',
          path: '/work/report.docx',
          previewKind: 'docx',
          source: '/work/report.docx',
          url: 'file:///work/report.docx'
        }}
      />
    )

    const frame = (await screen.findByTitle('report.docx')) as HTMLIFrameElement

    expect(screen.getByText('1 / 3')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    expect(screen.getByText('2 / 3')).toBeTruthy()
    expect(frame.getAttribute('src')).toBe('blob:pages#page=2&toolbar=0&navpanes=0&view=FitH')
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('searches inside the Word pages with Ctrl+F', async () => {
    const pdf = [
      '%PDF-1.4',
      '1 0 obj << /Type /Pages /Count 2 >> endobj',
      '2 0 obj << /Type /Page >> endobj',
      '3 0 obj << /Type /Page >> endobj'
    ].join('\n')
    const renderOfficePdf = vi.fn(async () => ({
      dataUrl: `data:application/pdf;base64,${Buffer.from(pdf).toString('base64')}`,
      ok: true as const
    }))

    Object.defineProperty(window, 'anakotDesktop', { configurable: true, value: { renderOfficePdf } })
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:found') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })

    render(
      <OfficeFilePreview
        reloadKey={0}
        target={{
          binary: true,
          byteSize: 2048,
          kind: 'file',
          label: 'report.docx',
          path: '/work/report.docx',
          previewKind: 'docx',
          source: '/work/report.docx',
          url: 'file:///work/report.docx'
        }}
      />
    )

    const frame = (await screen.findByTitle('report.docx')) as HTMLIFrameElement

    fireEvent.keyDown(window, { ctrlKey: true, key: 'f' })

    const input = screen.getByLabelText('Find in document') as HTMLInputElement

    expect(document.activeElement).toBe(input)

    fireEvent.change(input, { target: { value: 'Widget' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(frame.getAttribute('src')).toBe('blob:found#page=1&toolbar=0&navpanes=0&view=FitH&search=Widget')

    fireEvent.keyDown(input, { key: 'Escape' })

    expect(frame.getAttribute('src')).toBe('blob:found#page=1&toolbar=0&navpanes=0&view=FitH')
  })

  it('falls back to the in-app Word renderer when LibreOffice cannot lay the file out', async () => {
    const bytes = zipSync({
      'word/document.xml': strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Fallback Heading</w:t></w:r></w:p>' +
          '</w:body></w:document>'
      )
    })
    const renderOfficePdf = vi.fn(async () => ({ ok: false as const, reason: 'missing-soffice' as const }))
    const readFileDataUrl = vi.fn(
      async () => `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`
    )

    Object.defineProperty(window, 'anakotDesktop', { configurable: true, value: { readFileDataUrl, renderOfficePdf } })

    render(
      <OfficeFilePreview
        reloadKey={0}
        target={{
          binary: true,
          byteSize: 2048,
          kind: 'file',
          label: 'report.docx',
          path: '/work/report.docx',
          previewKind: 'docx',
          source: '/work/report.docx',
          url: 'file:///work/report.docx'
        }}
      />
    )

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Fallback Heading')
    expect(renderOfficePdf).toHaveBeenCalledWith('/work/report.docx')
    // The approximation is labelled as one.
    expect(screen.getByText(/Simplified layout/)).toBeTruthy()
  })

  it('keeps spreadsheets as a sheet grid even when LibreOffice is available', async () => {
    const bytes = zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="Sales" sheetId="1" r:id="rId1"/></sheets></workbook>'
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
          '<row r="1"><c r="A1" t="inlineStr"><is><t>Widget</t></is></c></row>' +
          '</sheetData></worksheet>'
      )
    })
    const renderOfficePdf = vi.fn()
    const readFileDataUrl = vi.fn(
      async () => `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`
    )

    Object.defineProperty(window, 'anakotDesktop', { configurable: true, value: { readFileDataUrl, renderOfficePdf } })

    render(
      <OfficeFilePreview
        reloadKey={0}
        target={{
          binary: true,
          byteSize: 2048,
          kind: 'file',
          label: 'book.xlsx',
          path: '/work/book.xlsx',
          previewKind: 'xlsx',
          source: '/work/book.xlsx',
          url: 'file:///work/book.xlsx'
        }}
      />
    )

    expect(await screen.findByRole('cell', { name: 'Widget' })).toBeTruthy()
    expect(renderOfficePdf).not.toHaveBeenCalled()
  })

  it('explains a .xlsx whose bytes are not a workbook instead of showing raw binary', async () => {
    const readFileDataUrl = vi.fn(
      async () => `data:application/octet-stream;base64,${Buffer.from('broken').toString('base64')}`
    )

    Object.defineProperty(window, 'anakotDesktop', { configurable: true, value: { readFileDataUrl } })

    render(
      <OfficeFilePreview
        reloadKey={0}
        target={{
          binary: true,
          kind: 'file',
          label: 'broken.xlsx',
          path: '/work/broken.xlsx',
          previewKind: 'xlsx',
          source: '/work/broken.xlsx',
          url: 'file:///work/broken.xlsx'
        }}
      />
    )

    expect(
      await screen.findByText(`broken.xlsx may be damaged or use a format Anakot doesn't preview yet.`)
    ).toBeTruthy()
  })
})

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

  it('shows the LibreOffice-laid PDF when the machine can render one', async () => {
    const pdfBytes = '%PDF-1.4 libreoffice layout'
    const renderOfficePdf = vi.fn(async () => ({
      dataUrl: `data:application/pdf;base64,${Buffer.from(pdfBytes).toString('base64')}`,
      ok: true as const
    }))
    const createObjectURL = vi.fn(() => 'blob:office-pdf')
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
    expect(frame.getAttribute('src')).toBe('blob:office-pdf')
    expect(renderOfficePdf).toHaveBeenCalledWith('/work/report.docx')
    expect(createObjectURL).toHaveBeenCalledTimes(1)

    unmount()

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:office-pdf')
  })

  it('falls back to the in-app renderer when LibreOffice is missing', async () => {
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

    const heading = await screen.findByRole('heading', { level: 1 })

    expect(heading.textContent).toBe('Fallback Heading')
    expect(renderOfficePdf).toHaveBeenCalledWith('/work/report.docx')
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

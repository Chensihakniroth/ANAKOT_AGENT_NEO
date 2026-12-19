// Dev-only harness: renders the real preview-pane Office component in a plain
// browser tab so the .docx / .xlsx renderer can be looked at without Electron.
// Serve with `pnpm exec vite --host 127.0.0.1 --port 5199` and open
// http://127.0.0.1:5199/src/dev/office-preview-demo.html
import '@/styles.css'
import '@/app/redesign/tokens/index.css'

import { strToU8, zipSync } from 'fflate'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { OfficePreview } from '@/app/chat/right-rail/preview-office'
import { officePreviewKindForPath, type OfficePreviewModel, parseOfficeDocument } from '@/lib/office-preview'
import { ThemeProvider, useTheme } from '@/themes'

// <ThemeProvider> is the real one, so its stores (profiles, connection) call
// `window.anakotDesktop.api` for background refreshes. There is no Electron main
// in a browser tab: answer with an empty profile list so those refreshes resolve
// instead of spamming the console (the page never shows profiles).
const nativeBridge = (window as { anakotDesktop?: Record<string, unknown> }).anakotDesktop

if (!nativeBridge) {
  Object.defineProperty(window, 'anakotDesktop', {
    configurable: true,
    value: {
      api: async (request: { path?: string }) => (request?.path === '/api/profiles' ? { profiles: [] } : {})
    }
  })
}

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'

const SAMPLE_DOCX_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quarterly Report</w:t></w:r></w:p>
    <w:p>
      <w:r><w:t xml:space="preserve">Revenue grew </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>12%</w:t></w:r>
      <w:r><w:t xml:space="preserve"> quarter over quarter, driven by the </w:t></w:r>
      <w:r><w:rPr><w:i/></w:rPr><w:t>enterprise</w:t></w:r>
      <w:r><w:t xml:space="preserve"> tier.</w:t></w:r>
    </w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Highlights</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Three new logos signed in the region</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Churn held under 2%</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>By region</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Region</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Q3</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Q4</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>North</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>120</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>138</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>South</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>96</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>104</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:p><w:r><w:t xml:space="preserve">Prepared by the finance team. </w:t></w:r><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>Internal only</w:t></w:r></w:p>
  </w:body>
</w:document>`

function sampleDocx(): Uint8Array {
  return zipSync({ 'word/document.xml': strToU8(SAMPLE_DOCX_XML) })
}

function sampleXlsx(): Uint8Array {
  return zipSync({
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="${SHEET_NS}" xmlns:r="${REL_NS}">
  <sheets>
    <sheet name="Sales" sheetId="1" r:id="rId1"/>
    <sheet name="Notes" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`),
    'xl/sharedStrings.xml': strToU8(`<sst xmlns="${SHEET_NS}">
  <si><t>Item</t></si>
  <si><t>Qty</t></si>
  <si><t>Shipped</t></si>
  <si><r><t>Widget</t></r><r><t xml:space="preserve"> Pro</t></r></si>
</sst>`),
    'xl/styles.xml': strToU8(`<styleSheet xmlns="${SHEET_NS}">
  <cellXfs count="2">
    <xf numFmtId="0"/>
    <xf numFmtId="14"/>
  </cellXfs>
</styleSheet>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${SHEET_NS}"><sheetData>
  <row r="1">
    <c r="A1" t="s"><v>0</v></c>
    <c r="B1" t="s"><v>1</v></c>
    <c r="C1" t="s"><v>2</v></c>
  </row>
  <row r="2">
    <c r="A2" t="s"><v>3</v></c>
    <c r="B2"><v>42</v></c>
    <c r="C2" s="1"><v>45292</v></c>
  </row>
  <row r="3">
    <c r="A3" t="inlineStr"><is><t>Gadget</t></is></c>
    <c r="B3"><v>17</v></c>
    <c r="C3" s="1"><v>45299</v></c>
  </row>
  <row r="5">
    <c r="A5" t="str"><v>Total</v></c>
    <c r="B5"><v>59</v></c>
    <c r="C5" t="b"><v>1</v></c>
  </row>
</sheetData></worksheet>`),
    'xl/worksheets/sheet2.xml': strToU8(`<worksheet xmlns="${SHEET_NS}"><sheetData>
  <row r="1"><c r="A1" t="str"><v>Dates shown as 2024-01-01 come from Excel serial numbers.</v></c></row>
</sheetData></worksheet>`)
  })
}

function Demo() {
  const params = new URLSearchParams(window.location.search)
  const initialKind = params.get('kind') === 'xlsx' ? 'xlsx' : 'docx'
  const [source, setSource] = useState(`sample.${initialKind}`)
  const [model, setModel] = useState<OfficePreviewModel>(() =>
    parseOfficeDocument(initialKind, initialKind === 'docx' ? sampleDocx() : sampleXlsx())
  )
  const [error, setError] = useState<string | null>(null)
  const { renderedMode, setMode } = useTheme()
  const requestedTheme = params.get('theme')

  useEffect(() => {
    if (requestedTheme === 'dark' || requestedTheme === 'light') {
      setMode(requestedTheme)
    }
  }, [requestedTheme, setMode])

  const dark = renderedMode === 'dark'

  const showSample = (kind: 'docx' | 'xlsx') => {
    setSource(`sample.${kind}`)
    setError(null)
    setModel(parseOfficeDocument(kind, kind === 'docx' ? sampleDocx() : sampleXlsx()))
  }

  const openFile = async (file: File) => {
    const kind = officePreviewKindForPath(file.name)

    if (!kind) {
      setError('Pick a .docx or .xlsx file.')

      return
    }

    try {
      setModel(parseOfficeDocument(kind, new Uint8Array(await file.arrayBuffer())))
      setError(null)
      setSource(file.name)
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : String(parseError))
    }
  }

  const button =
    'rounded-md border border-border px-2 py-1 text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground'

  return (
    <div className="min-h-screen bg-background p-6 text-foreground">
      <div className="mx-auto flex h-[calc(100vh-3rem)] max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-sm">
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 text-xs">
          <span className="mr-auto font-mono text-muted-foreground">{source}</span>
          <button className={button} onClick={() => showSample('docx')} type="button">
            Sample .docx
          </button>
          <button className={button} onClick={() => showSample('xlsx')} type="button">
            Sample .xlsx
          </button>
          <label className={`${button} cursor-pointer`}>
            Open .docx / .xlsx…
            <input
              accept=".docx,.xlsx"
              className="hidden"
              onChange={event => {
                const file = event.target.files?.[0]

                if (file) {
                  void openFile(file)
                }

                event.target.value = ''
              }}
              type="file"
            />
          </label>
          <button className={button} onClick={() => setMode(dark ? 'light' : 'dark')} type="button">
            {dark ? 'Light' : 'Dark'}
          </button>
        </header>
        {error ? (
          <div className="grid flex-1 place-items-center px-8 py-10 text-center text-xs text-muted-foreground">
            {error}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <OfficePreview model={model} />
          </div>
        )}
      </div>
    </div>
  )
}

const container = document.getElementById('root')

if (container) {
  createRoot(container).render(
    <StrictMode>
      <ThemeProvider>
        <Demo />
      </ThemeProvider>
    </StrictMode>
  )
}

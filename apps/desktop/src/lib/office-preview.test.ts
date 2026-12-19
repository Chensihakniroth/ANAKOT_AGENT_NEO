// @vitest-environment jsdom
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import {
  decodeOfficeDataUrl,
  type DocxPreviewModel,
  officeColumnLabel,
  OfficePreviewError,
  officePreviewKindForPath,
  parseOfficeDocument,
  type XlsxPreviewModel
} from './office-preview'

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'

const DOCX_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quarterly Report</w:t></w:r></w:p>
    <w:p>
      <w:r><w:t xml:space="preserve">Hello </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>world</w:t></w:r>
      <w:r><w:rPr><w:i/><w:u w:val="single"/></w:rPr><w:t>again</w:t></w:r>
    </w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>First item</w:t></w:r></w:p>
    <w:p></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Region</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Sales</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>North</w:t></w:r></w:p><w:p><w:r><w:t>Q1</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>120</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`

function docxBytes(extra: Record<string, string> = {}): Uint8Array {
  return zipSync({
    'word/document.xml': strToU8(DOCX_DOCUMENT),
    ...Object.fromEntries(Object.entries(extra).map(([name, xml]) => [name, strToU8(xml)]))
  })
}

const XLSX_FILES = {
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="${SHEET_NS}" xmlns:r="${REL_NS}">
  <sheets>
    <sheet name="Sales" sheetId="1" r:id="rId1"/>
    <sheet name="Notes" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/>
</Relationships>`,
  'xl/sharedStrings.xml': `<sst xmlns="${SHEET_NS}">
  <si><t>Item</t></si>
  <si><r><t>Widget</t></r><r><t xml:space="preserve"> Pro</t></r></si>
</sst>`,
  'xl/styles.xml': `<styleSheet xmlns="${SHEET_NS}">
  <cellXfs count="2">
    <xf numFmtId="0"/>
    <xf numFmtId="14"/>
  </cellXfs>
</styleSheet>`,
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${SHEET_NS}"><sheetData>
  <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Qty</t></is></c></row>
  <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>42</v></c></row>
  <row r="4"><c r="A4" s="1"><v>45292</v></c><c r="C4" t="b"><v>1</v></c></row>
</sheetData></worksheet>`,
  'xl/worksheets/sheet2.xml': `<worksheet xmlns="${SHEET_NS}"><sheetData>
  <row r="1"><c r="A1" t="str"><v>note text</v></c></row>
</sheetData></worksheet>`
}

function xlsxBytes(): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(XLSX_FILES).map(([name, xml]) => [name, strToU8(xml)])))
}

describe('parseOfficeDocument docx', () => {
  it('reads headings, styled runs, list items and tables in document order', () => {
    const model = parseOfficeDocument('docx', docxBytes()) as DocxPreviewModel

    expect(model.kind).toBe('docx')
    expect(model.truncated).toBe(false)
    expect(model.blocks.map(block => block.kind)).toEqual(['paragraph', 'paragraph', 'paragraph', 'table'])

    const heading = model.blocks[0]

    if (heading.kind !== 'paragraph') {
      throw new Error('expected heading paragraph')
    }

    expect(heading.level).toBe(1)
    expect(heading.runs.map(run => run.text).join('')).toBe('Quarterly Report')

    const body = model.blocks[1]

    if (body.kind !== 'paragraph') {
      throw new Error('expected body paragraph')
    }

    expect(body.runs.map(run => run.text)).toEqual(['Hello ', 'world', 'again'])
    expect(body.runs[1]?.bold).toBe(true)
    expect(body.runs[2]?.italic).toBe(true)
    expect(body.runs[2]?.underline).toBe(true)

    const list = model.blocks[2]

    if (list.kind !== 'paragraph') {
      throw new Error('expected list paragraph')
    }

    expect(list.list).toBe(true)

    const table = model.blocks[3]

    if (table.kind !== 'table') {
      throw new Error('expected table block')
    }

    expect(table.rows).toEqual([
      ['Region', 'Sales'],
      ['North\nQ1', '120']
    ])
  })

  it('maps a localized heading style through styles.xml', () => {
    const bytes = zipSync({
      'word/document.xml': strToU8(
        `<w:document xmlns:w="${WORD_NS}"><w:body><w:p><w:pPr><w:pStyle w:val="Titre1"/></w:pPr><w:r><w:t>Bonjour</w:t></w:r></w:p></w:body></w:document>`
      ),
      'word/styles.xml': strToU8(
        `<w:styles xmlns:w="${WORD_NS}"><w:style w:styleId="Titre1"><w:name w:val="heading 1"/></w:style></w:styles>`
      )
    })
    const model = parseOfficeDocument('docx', bytes) as DocxPreviewModel
    const first = model.blocks[0]

    expect(first?.kind === 'paragraph' && first.level).toBe(1)
  })

  it('returns an empty model for a document with no body content', () => {
    const bytes = zipSync({
      'word/document.xml': strToU8(`<w:document xmlns:w="${WORD_NS}"><w:body/></w:document>`)
    })

    expect(parseOfficeDocument('docx', bytes)).toEqual({ blocks: [], kind: 'docx', truncated: false })
  })

  it('rejects bytes that are not a docx package', () => {
    expect(() => parseOfficeDocument('docx', strToU8('not a zip archive'))).toThrow(OfficePreviewError)
    expect(() => parseOfficeDocument('docx', new Uint8Array())).toThrow(OfficePreviewError)
  })
})

describe('parseOfficeDocument xlsx', () => {
  it('reads every sheet by name with shared strings, inline strings, numbers, dates and gaps', () => {
    const model = parseOfficeDocument('xlsx', xlsxBytes()) as XlsxPreviewModel

    expect(model.kind).toBe('xlsx')
    expect(model.sheets.map(sheet => sheet.name)).toEqual(['Sales', 'Notes'])

    const sales = model.sheets[0]

    expect(sales?.rows[0].map(cell => cell.value)).toEqual(['Item', 'Qty', ''])
    expect(sales?.rows[1].map(cell => cell.value)).toEqual(['Widget Pro', '42', ''])
    expect(sales?.rows[1][1]?.numeric).toBe(true)
    // Row 3 is absent in the file; the grid keeps the gap so row numbers stay truthful.
    expect(sales?.rows[2].map(cell => cell.value)).toEqual(['', '', ''])
    expect(sales?.rows[3].map(cell => cell.value)).toEqual(['2024-01-01', '', 'TRUE'])
    expect(sales?.truncated).toBe(false)

    expect(model.sheets[1]?.rows[0][0]).toEqual({ value: 'note text' })
  })

  it('rejects a zip without a workbook', () => {
    const bytes = zipSync({ 'xl/worksheets/sheet1.xml': strToU8('<worksheet/>') })

    expect(() => parseOfficeDocument('xlsx', bytes)).toThrow(OfficePreviewError)
  })
})

describe('office preview helpers', () => {
  it('labels spreadsheet columns the way Excel does', () => {
    expect([0, 1, 25, 26, 27, 52].map(officeColumnLabel)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'BA'])
  })

  it('maps Office extensions to preview kinds and ignores legacy formats', () => {
    expect(officePreviewKindForPath('/work/report.docx')).toBe('docx')
    expect(officePreviewKindForPath('file:///work/book.XLSX')).toBe('xlsx')
    expect(officePreviewKindForPath('/work/report.doc')).toBeNull()
    expect(officePreviewKindForPath('/work/report.xls')).toBeNull()
  })

  it('decodes the base64 data URL the preview bridge returns', () => {
    const bytes = docxBytes()
    const dataUrl = `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`

    expect(Array.from(decodeOfficeDataUrl(dataUrl).slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
  })

  it('refuses a non-data URL payload', () => {
    expect(() => decodeOfficeDataUrl('not-a-data-url')).toThrow(OfficePreviewError)
  })
})

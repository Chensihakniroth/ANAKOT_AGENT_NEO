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
    expect(model.blocks.map(block => block.kind)).toEqual(['paragraph', 'paragraph', 'paragraph', 'paragraph', 'table'])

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

    const blank = model.blocks[3]

    if (blank.kind !== 'paragraph') {
      throw new Error('expected empty paragraph')
    }

    expect(blank.runs).toEqual([])

    const table = model.blocks[4]

    if (table.kind !== 'table') {
      throw new Error('expected table block')
    }

    expect(table.rows.map(row => row.map(cell => cell.text))).toEqual([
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

    expect(parseOfficeDocument('docx', bytes)).toMatchObject({ blocks: [], kind: 'docx', truncated: false })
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

const STYLED_DOCX_DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/><w:spacing w:before="0" w:after="200"/><w:jc w:val="center"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Georgia"/><w:color w:val="1E6B52"/><w:sz w:val="64"/></w:rPr><w:t>Styled Title</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:spacing w:before="0" w:after="80" w:line="276" w:lineRule="auto"/><w:ind w:left="360" w:firstLine="180"/></w:pPr>
      <w:r><w:rPr><w:b w:val="0"/><w:color w:val="8B8E84"/><w:sz w:val="19"/></w:rPr><w:t>Caption text</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="952500"/><wp:docPr id="1" name="Picture 1" descr="Screenshot"/>
        <a:graphic><a:graphicData><a:blip r:embed="rId9"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>
    </w:p>
    <w:tbl>
      <w:tblPr>
        <w:jc w:val="center"/>
        <w:tblBorders><w:top w:val="single"/><w:left w:val="single"/><w:bottom w:val="single"/><w:right w:val="single"/></w:tblBorders>
      </w:tblPr>
      <w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="3600"/></w:tblGrid>
      <w:tr>
        <w:tc><w:tcPr><w:shd w:val="clear" w:fill="EEF3EC"/><w:gridSpan w:val="2"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Merged header</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Tall</w:t></w:r></w:p></w:tc>
        <w:tc><w:tcPr><w:vAlign w:val="center"/></w:tcPr><w:p><w:r><w:t>Right</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Nested</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>
        <w:tc><w:tcPr><w:tcBorders><w:bottom w:val="single" w:sz="4" w:color="D8D2C5"/><w:top w:val="nil"/></w:tcBorders></w:tcPr><w:p><w:r><w:t>Below</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:sectPr>
      <w:pgSz w:w="11909" w:h="16834"/>
      <w:pgMar w:top="1037" w:right="1037" w:bottom="864" w:left="1037"/>
    </w:sectPr>
  </w:body>
</w:document>`

const STYLED_DOCX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${WORD_NS}">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="200"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri"/><w:color w:val="20221F"/><w:sz w:val="22"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="Calibri"/><w:b/><w:sz w:val="32"/></w:rPr>
  </w:style>
</w:styles>`

const STYLED_DOCX_THEME = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements>
  <a:fontScheme><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Cambria"/></a:minorFont></a:fontScheme>
</a:themeElements></a:theme>`

function styledDocxBytes(): Uint8Array {
  return zipSync({
    '_rels/.rels': strToU8(''),
    'word/document.xml': strToU8(STYLED_DOCX_DOCUMENT),
    'word/media/image1.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    'word/styles.xml': strToU8(STYLED_DOCX_STYLES),
    'word/theme/theme1.xml': strToU8(STYLED_DOCX_THEME),
    'word/_rels/document.xml.rels': strToU8(
      `<Relationships xmlns="${PACKAGE_REL_NS}"><Relationship Id="rId9" Type="image" Target="media/image1.png"/></Relationships>`
    )
  })
}

describe('parseOfficeDocument docx formatting', () => {
  it('reads the page box, the base style and per-run character formatting', () => {
    const model = parseOfficeDocument('docx', styledDocxBytes()) as DocxPreviewModel

    expect(model.page).toEqual({
      footerDistancePt: 36,
      heightPt: 841.7,
      headerDistancePt: 36,
      marginBottomPt: 43.2,
      marginLeftPt: 51.85,
      marginRightPt: 51.85,
      marginTopPt: 51.85,
      widthPt: 595.45
    })
    // The document's Normal style wins over the theme default for the page font.
    expect(model.defaultFont).toBe('Calibri')
    expect(model.defaultSizePt).toBe(11)
    expect(model.defaultColor).toBe('#20221f')

    const heading = model.blocks[0]

    if (heading.kind !== 'paragraph') {
      throw new Error('expected heading paragraph')
    }

    expect(heading.level).toBe(1)
    expect(heading.align).toBe('center')
    expect(heading.spaceAfterPt).toBe(10)
    expect(heading.runs[0]).toEqual({ bold: true, color: '#1e6b52', font: 'Georgia', sizePt: 32, text: 'Styled Title' })

    const caption = model.blocks[1]

    if (caption.kind !== 'paragraph') {
      throw new Error('expected caption paragraph')
    }

    expect(caption.lineHeight).toBe(1.15)
    expect(caption.indentLeftPt).toBe(18)
    expect(caption.firstLinePt).toBe(9)
    expect(caption.runs[0]?.color).toBe('#8b8e84')
    expect(caption.runs[0]?.sizePt).toBe(9.5)
    // An explicit `<w:b w:val="0"/>` clears the bold inherited from a style.
    expect(caption.runs[0]?.bold).toBe(false)
  })

  it('embeds media as data URLs at the size the document asks for', () => {
    const model = parseOfficeDocument('docx', styledDocxBytes()) as DocxPreviewModel
    const image = model.blocks.flatMap(block => (block.kind === 'paragraph' ? block.runs : [])).find(run => run.image)

    expect(image?.image?.src.startsWith('data:image/png;base64,')).toBe(true)
    expect(image?.image?.alt).toBe('Screenshot')
    expect(image?.image?.widthPx).toBe(200)
    expect(image?.image?.heightPx).toBe(100)
  })

  it('reads table borders, grid widths, shading, vertical merges and column spans', () => {
    const model = parseOfficeDocument('docx', styledDocxBytes()) as DocxPreviewModel
    const table = model.blocks.find(block => block.kind === 'table')

    if (!table || table.kind !== 'table') {
      throw new Error('expected a table block')
    }

    expect(table.bordered).toBe(true)
    expect(table.align).toBe('center')
    expect(table.columnWidthsPt).toEqual([120, 180])
    expect(table.rows[0][0]).toMatchObject({ colSpan: 2, shading: '#eef3ec', text: 'Merged header' })
    expect(table.rows[0][0].blocks?.[0]).toMatchObject({
      align: 'center',
      kind: 'paragraph',
      runs: [{ bold: true, text: 'Merged header' }],
      spaceAfterPt: 6
    })
    expect(table.rows[1][0]).toMatchObject({ rowSpan: 2, text: 'Tall' })
    expect(table.rows[2]).toHaveLength(1)
    expect(table.rows[2][0].text).toBe('Below')
    expect(table.rows[2][0]).toMatchObject({ borderBottom: '0.5pt solid #d8d2c5' })
    expect(table.rows[2][0].borderTop).toBeUndefined()
    expect(table.rows[1][1]).toMatchObject({ text: 'Right\nNested', verticalAlign: 'middle' })
    expect(table.rows[1][1].blocks?.[1]).toMatchObject({ kind: 'table', rows: [[{ text: 'Nested' }]] })
  })
})

const STYLED_XLSX_FILES = {
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="${SHEET_NS}" xmlns:r="${REL_NS}"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
  'xl/styles.xml': `<styleSheet xmlns="${SHEET_NS}">
  <numFmts><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts>
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF202020"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF1E6B52"/><name val="Georgia"/></font>
  </fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8F1EA"/></patternFill></fill></fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/></border>
    <border><left style="thin"/><right/><top/><bottom style="thin"/></border>
  </borders>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
    <xf numFmtId="0" fontId="1" fillId="1" borderId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="10" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment horizontal="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`,
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${SHEET_NS}">
  <sheetViews><sheetView showGridLines="0"><pane xSplit="1" ySplit="2" topLeftCell="B3" state="frozen"/></sheetView></sheetViews>
  <cols><col min="1" max="1" width="18" customWidth="1"/><col min="2" max="3" width="9" customWidth="1"/></cols>
  <sheetData>
    <row r="1" ht="30" customHeight="1"><c r="A1" s="1" t="inlineStr"><is><t>Quarterly budget</t></is></c></row>
    <row r="2"><c r="A2" s="2" t="inlineStr"><is><t>Item</t></is></c><c r="B2" s="2" t="inlineStr"><is><t>Share</t></is></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>Rent</t></is></c><c r="B3" s="2"><v>0.415</v></c><c r="C3" s="3"><v>1250</v></c></row>
    <row r="4"><c r="A4" t="inlineStr"><is><t>Total</t></is></c><c r="C4" s="4"><v>3012.5</v></c></row>
  </sheetData>
  <mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>
</worksheet>`
}

function styledXlsxBytes(): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(STYLED_XLSX_FILES).map(([name, xml]) => [name, strToU8(xml)])))
}

describe('parseOfficeDocument xlsx formatting', () => {
  it('carries fonts, fills, borders, alignment and number formats onto cells', () => {
    const model = parseOfficeDocument('xlsx', styledXlsxBytes()) as XlsxPreviewModel

    expect(model.sheets).toHaveLength(1)

    const sheet = model.sheets[0]

    expect(sheet.rows[0][0]).toMatchObject({
      bold: true,
      colSpan: 3,
      fill: '#e8f1ea',
      fontName: 'Georgia',
      fontSizePt: 14,
      value: 'Quarterly budget'
    })
    expect(sheet.rows[1][0]).toMatchObject({ align: 'center', borders: { bottom: true, left: true }, wrap: true })
    // 41.5% arrives as the serial 0.415 through the built-in `0.00%` format.
    expect(sheet.rows[2][1]).toMatchObject({ numeric: true, value: '41.50%' })
    // A custom `"$"#,##0.00` code keeps Excel's currency and thousands separators.
    expect(sheet.rows[2][2]?.value).toBe('$1,250.00')
    // Built-in format 4 is `#,##0.00`.
    expect(sheet.rows[3][2]?.value).toBe('3,012.50')
  })

  it('reads column widths, row heights, frozen panes and hidden gridlines', () => {
    const sheet = (parseOfficeDocument('xlsx', styledXlsxBytes()) as XlsxPreviewModel).sheets[0]

    expect(sheet.columnWidths?.slice(0, 3)).toEqual([131, 68, 68])
    expect(sheet.rowHeights?.[0]).toBe(40)
    expect(sheet.frozenRows).toBe(2)
    expect(sheet.frozenCols).toBe(1)
    expect(sheet.hideGridLines).toBe(true)
    // Columns covered by a merged range render nothing of their own.
    expect(sheet.rows[0][1]?.covered).toBe(true)
  })
})

describe('parseOfficeDocument xlsx hidden rows and columns', () => {
  const hiddenBytes = () =>
    zipSync({
      'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`),
      'xl/styles.xml': strToU8(
        `<styleSheet xmlns="${SHEET_NS}"><cellXfs count="1"><xf numFmtId="0"/></cellXfs></styleSheet>`
      ),
      'xl/workbook.xml': strToU8(`<workbook xmlns="${SHEET_NS}" xmlns:r="${REL_NS}">
  <sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>
</workbook>`),
      'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${SHEET_NS}">
  <cols>
    <col min="1" max="1" width="10"/>
    <col min="2" max="2" width="20" hidden="1"/>
    <col min="3" max="3" width="30"/>
  </cols>
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>Span</t></is></c>
      <c r="B1" t="inlineStr"><is><t>Gone</t></is></c>
      <c r="C1" t="inlineStr"><is><t>Gone too</t></is></c>
    </row>
    <row r="2" hidden="1"><c r="A2" t="inlineStr"><is><t>Hidden row</t></is></c></row>
    <row r="3">
      <c r="A3" t="inlineStr"><is><t>Bottom</t></is></c>
      <c r="C3" t="inlineStr"><is><t>Right</t></is></c>
    </row>
  </sheetData>
  <mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>
</worksheet>`)
    })

  it('drops hidden rows and columns and counts only visible cells in a merge', () => {
    const sheet = (parseOfficeDocument('xlsx', hiddenBytes()) as XlsxPreviewModel).sheets[0]

    expect(sheet.rows).toHaveLength(2)
    expect(sheet.rows[0].map(cell => cell.value)).toEqual(['Span', ''])
    // The merge spans A:C, but only A and C are visible → two columns.
    expect(sheet.rows[0][0]?.colSpan).toBe(2)
    expect(sheet.rows[1].map(cell => cell.value)).toEqual(['Bottom', 'Right'])
  })

  it('keeps the surviving columns at their own widths', () => {
    const sheet = (parseOfficeDocument('xlsx', hiddenBytes()) as XlsxPreviewModel).sheets[0]

    // width 10 → 10*7+5 = 75; width 30 → 215. The hidden column's 20 is gone.
    expect(sheet.columnWidths).toEqual([75, 215])
  })
})

describe('parseOfficeDocument docx numbering, breaks and footer', () => {
  const numberedBytes = () =>
    zipSync({
      'word/_rels/document.xml.rels': strToU8(`<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>`),
      'word/document.xml': strToU8(`<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}"><w:body>
  <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First</w:t></w:r></w:p>
  <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Second</w:t></w:r></w:p>
  <w:p><w:r><w:t>Before break</w:t></w:r><w:r><w:br w:type="page"/></w:r></w:p>
  <w:p><w:r><w:lastRenderedPageBreak/><w:t>Fresh page</w:t></w:r></w:p>
  <w:sectPr><w:footerReference w:type="default" r:id="rId9"/></w:sectPr>
</w:body></w:document>`),
      'word/footer1.xml': strToU8(`<w:ftr xmlns:w="${WORD_NS}"><w:p>
  <w:r><w:t xml:space="preserve">Page </w:t></w:r>
  <w:r><w:fldChar w:fldCharType="begin"/><w:instrText> PAGE </w:instrText><w:fldChar w:fldCharType="separate"/><w:t>1</w:t><w:fldChar w:fldCharType="end"/></w:r>
</w:p></w:ftr>`),
      'word/numbering.xml': strToU8(`<w:numbering xmlns:w="${WORD_NS}">
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`)
    })

  it('numbers a list the way Word does and follows its page breaks', () => {
    const model = parseOfficeDocument('docx', numberedBytes()) as DocxPreviewModel
    const paragraphs = model.blocks.filter(block => block.kind === 'paragraph')

    expect(paragraphs.map(block => block.listMarker)).toEqual(['1.', '2.', undefined, undefined])
    expect(paragraphs[2]?.pageBreakAfter).toBe(true)
    expect(paragraphs[2]?.runs.map(run => run.text).join('')).toBe('Before break')
    expect(paragraphs[3]?.pageBreakBefore).toBe(true)
  })

  it('keeps the running footer with its page-number field live', () => {
    const model = parseOfficeDocument('docx', numberedBytes()) as DocxPreviewModel
    const footerRuns = model.footer?.blocks.flatMap(block => (block.kind === 'paragraph' ? block.runs : [])) ?? []

    expect(footerRuns.map(run => run.field ?? run.text)).toEqual(['Page ', 'page'])
  })
})

describe('parseOfficeDocument docx layout hints', () => {
  const layoutBytes = (body: string) =>
    zipSync({
      'word/document.xml': strToU8(`<w:document xmlns:w="${WORD_NS}"><w:body>${body}</w:body></w:document>`)
    })

  it('splits a paragraph that carries a page break so each half paginates on its own', () => {
    const model = parseOfficeDocument(
      'docx',
      layoutBytes(
        '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Before</w:t></w:r><w:r><w:br w:type="page"/></w:r><w:r><w:t>After</w:t></w:r></w:p>'
      )
    ) as DocxPreviewModel

    expect(model.blocks).toHaveLength(2)
    expect(
      model.blocks.map(block => (block.kind === 'paragraph' ? block.runs.map(run => run.text).join('') : ''))
    ).toEqual(['Before', 'After'])
    expect(model.blocks[0]).toMatchObject({ kind: 'paragraph', pageBreakAfter: true })
    expect(model.blocks[1]).toMatchObject({ kind: 'paragraph', pageBreakBefore: true })
    // The first half keeps its own formatting; the second does not repeat the trailing break.
    expect(model.blocks[0]?.kind === 'paragraph' && model.blocks[0].runs[0]?.bold).toBe(true)
    expect(model.blocks[1]?.kind === 'paragraph' && model.blocks[1].pageBreakAfter).toBeFalsy()
  })

  it('carries keepNext from the paragraph and from the style it inherits', () => {
    const model = parseOfficeDocument(
      'docx',
      zipSync({
        'word/styles.xml': strToU8(`<w:styles xmlns:w="${WORD_NS}">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/></w:pPr></w:style>
</w:styles>`),
        'word/document.xml': strToU8(`<w:document xmlns:w="${WORD_NS}"><w:body>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Styled heading</w:t></w:r></w:p>
  <w:p><w:pPr><w:keepNext/><w:pageBreakAfter/></w:pPr><w:r><w:t>Direct paragraph</w:t></w:r></w:p>
</w:body></w:document>`)
      })
    ) as DocxPreviewModel

    expect(model.blocks[0]).toMatchObject({ keepWithNext: true, kind: 'paragraph', level: 1 })
    expect(model.blocks[1]).toMatchObject({ keepWithNext: true, kind: 'paragraph', pageBreakAfter: true })
  })

  it('reads custom tab stops, the way Word lays out running headers and footers', () => {
    const model = parseOfficeDocument(
      'docx',
      layoutBytes(
        '<w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9835"/><w:tab w:val="center" w:pos="4680"/></w:tabs></w:pPr>' +
          '<w:r><w:t>Linux Administration I</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>Midterm report</w:t></w:r></w:p>'
      )
    ) as DocxPreviewModel

    // Stops come back in document order regardless of how the file listed them.
    expect(model.blocks[0]).toMatchObject({
      kind: 'paragraph',
      tabStops: [
        { align: 'center', positionPt: 234 },
        { align: 'right', positionPt: 491.75 }
      ]
    })
  })

  it('drops the space between two list paragraphs of one style when contextual spacing is on', () => {
    const model = parseOfficeDocument(
      'docx',
      zipSync({
        'word/styles.xml': strToU8(`<w:styles xmlns:w="${WORD_NS}">
  <w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="200"/></w:pPr></w:pPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:styleId="ListBullet"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:contextualSpacing/></w:pPr></w:style>
</w:styles>`),
        'word/numbering.xml': strToU8(`<w:numbering xmlns:w="${WORD_NS}">
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`),
        'word/document.xml': strToU8(`<w:document xmlns:w="${WORD_NS}"><w:body>
  <w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t>First point</w:t></w:r></w:p>
  <w:p><w:pPr><w:pStyle w:val="ListBullet"/></w:pPr><w:r><w:t>Second point</w:t></w:r></w:p>
  <w:p><w:r><w:t>After the list</w:t></w:r></w:p>
</w:body></w:document>`)
      })
    ) as DocxPreviewModel
    const paragraphs = model.blocks.filter(block => block.kind === 'paragraph')

    // Neighbours in the list share a style with contextual spacing → no gap between them.
    expect(paragraphs[0]).toMatchObject({ contextualSpacing: true, spaceAfterPt: 0 })
    expect(paragraphs[1]).toMatchObject({ contextualSpacing: true, spaceBeforePt: 0, spaceAfterPt: 10 })
    // The paragraph after the list keeps its normal spacing.
    expect(paragraphs[2]?.spaceAfterPt).toBe(10)
  })

  it('does not turn a layout record after a page-break paragraph into a blank page', () => {
    const model = parseOfficeDocument(
      'docx',
      layoutBytes(
        '<w:p><w:r><w:t>Cover</w:t></w:r></w:p>' +
          '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
          '<w:p><w:r><w:lastRenderedPageBreak/><w:t>Table of Contents</w:t></w:r></w:p>'
      )
    ) as DocxPreviewModel
    const paragraphs = model.blocks.filter(block => block.kind === 'paragraph')

    // The break-only paragraph opens page 2; Word's record of that break is not a second break.
    expect(paragraphs[1]).toMatchObject({ pageBreakBefore: true })
    expect(paragraphs[2]?.pageBreakBefore).toBeUndefined()
    expect(paragraphs[2]?.runs.map(run => run.text).join('')).toBe('Table of Contents')
  })

  it('keeps a real pageBreakBefore even when a break paragraph precedes it', () => {
    const model = parseOfficeDocument(
      'docx',
      layoutBytes(
        '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
          '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Chapter 2</w:t></w:r></w:p>'
      )
    ) as DocxPreviewModel
    const paragraphs = model.blocks.filter(block => block.kind === 'paragraph')

    expect(paragraphs[1]?.pageBreakBefore).toBe(true)
  })

  it('marks the rows Word repeats as a header when a table spans pages', () => {
    const model = parseOfficeDocument(
      'docx',
      layoutBytes(
        '<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p><w:r><w:t>Header</w:t></w:r></w:p></w:tc></w:tr>' +
          '<w:tr><w:tc><w:p><w:r><w:t>Body</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
      )
    ) as DocxPreviewModel
    const table = model.blocks.find(block => block.kind === 'table')

    expect(table).toMatchObject({ headerRows: 1, kind: 'table' })
    expect(table?.rows).toHaveLength(2)
  })

  it('uses a different first-page band when the section sets titlePg', () => {
    const bytes = zipSync({
      'word/_rels/document.xml.rels': strToU8(`<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
  <Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footerFirst.xml"/>
</Relationships>`),
      'word/document.xml': strToU8(`<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}"><w:body>
  <w:p><w:r><w:t>Cover</w:t></w:r></w:p>
  <w:sectPr><w:titlePg/><w:footerReference w:type="default" r:id="rId9"/><w:footerReference w:type="first" r:id="rId10"/></w:sectPr>
</w:body></w:document>`),
      'word/footer1.xml': strToU8(
        `<w:ftr xmlns:w="${WORD_NS}"><w:p><w:r><w:t>Running footer</w:t></w:r></w:p></w:ftr>`
      ),
      'word/footerFirst.xml': strToU8(
        `<w:ftr xmlns:w="${WORD_NS}"><w:p><w:r><w:t>Cover footer</w:t></w:r></w:p></w:ftr>`
      )
    })
    const model = parseOfficeDocument('docx', bytes) as DocxPreviewModel
    const bandText = (band?: { blocks: DocxPreviewModel['blocks'] }) =>
      band?.blocks
        .flatMap(block => (block.kind === 'paragraph' ? block.runs : []))
        .map(run => run.text)
        .join('')

    expect(model.titlePage).toBe(true)
    expect(bandText(model.footer)).toBe('Running footer')
    expect(bandText(model.firstPage?.footer)).toBe('Cover footer')
  })
})

describe('parseOfficeDocument docx hyperlinks', () => {
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}">
  <w:body>
    <w:p>
      <w:r><w:t xml:space="preserve">See </w:t></w:r>
      <w:hyperlink r:id="rId5"><w:r><w:t>the guide</w:t></w:r></w:hyperlink>
      <w:hyperlink r:id="rId6"><w:r><w:t>local notes</w:t></w:r></w:hyperlink>
    </w:p>
  </w:body>
</w:document>`
  const relationships = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId5" Type="hyperlink" Target="https://example.com/guide" TargetMode="External"/>
  <Relationship Id="rId6" Type="hyperlink" Target="file:///C:/notes.txt" TargetMode="External"/>
</Relationships>`

  it('resolves a web target and leaves a local file target as plain text', () => {
    const model = parseOfficeDocument(
      'docx',
      zipSync({
        'word/_rels/document.xml.rels': strToU8(relationships),
        'word/document.xml': strToU8(document)
      })
    ) as DocxPreviewModel
    const block = model.blocks[0]

    expect(block?.kind).toBe('paragraph')

    const runs = block?.kind === 'paragraph' ? block.runs : []

    expect(runs.map(run => [run.text, run.link])).toEqual([
      ['See ', undefined],
      ['the guide', 'https://example.com/guide'],
      ['local notes', undefined]
    ])
  })
})

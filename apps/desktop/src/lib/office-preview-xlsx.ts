import { OfficePreviewError } from './office-preview'
import type {
  OfficeAlign,
  OfficeVerticalAlign,
  XlsxCell,
  XlsxCellBorders,
  XlsxPreviewModel,
  XlsxSheet
} from './office-preview'
import { OFFICE_PREVIEW_MAX_COLUMNS, OFFICE_PREVIEW_MAX_ROWS } from './office-preview-limits'
import {
  allElements,
  attr,
  childElements,
  decodeEntry,
  flagValue,
  hexColor,
  officeAlign,
  parseRelationships,
  parseXml,
  unzipOffice
} from './office-preview-xml'

const EMPTY_CELL: XlsxCell = Object.freeze({ value: '' })

// --- .xlsx -----------------------------------------------------------------

interface XlsxFont {
  bold?: boolean
  color?: string
  italic?: boolean
  name?: string
  sizePt?: number
  strike?: boolean
  underline?: boolean
}

interface XlsxStyle {
  align?: OfficeAlign
  borders?: XlsxCellBorders
  fill?: string
  fontId?: number
  numFmtId?: number
  valign?: OfficeVerticalAlign
  wrap?: boolean
}

interface XlsxStyles {
  cellXfs: XlsxStyle[]
  fills: (string | undefined)[]
  fonts: XlsxFont[]
  numFmts: Map<number, string>
}

// Excel's indexed colour palette (ECMA-376 §18.8.27), the subset producers actually emit.
const INDEXED_COLORS: Record<number, string> = {
  0: '#000000',
  1: '#FFFFFF',
  2: '#FF0000',
  3: '#00FF00',
  4: '#0000FF',
  5: '#FFFF00',
  6: '#FF00FF',
  7: '#00FFFF',
  8: '#000000',
  9: '#FFFFFF',
  10: '#FF0000',
  11: '#00FF00',
  12: '#0000FF',
  13: '#FFFF00',
  14: '#FF00FF',
  15: '#00FFFF',
  16: '#800000',
  17: '#008000',
  18: '#000080',
  19: '#808000',
  20: '#800080',
  21: '#008080',
  22: '#C0C0C0',
  23: '#808080',
  24: '#9999FF',
  25: '#993366',
  26: '#FFFFCC',
  27: '#CCFFFF',
  28: '#660066',
  29: '#FF8080',
  30: '#0066CC',
  31: '#CCCCFF',
  32: '#000080',
  33: '#FF00FF',
  34: '#FFFF00',
  35: '#00FFFF',
  36: '#800080',
  37: '#800000',
  38: '#008080',
  39: '#0000FF',
  40: '#00CCFF',
  41: '#CCFFFF',
  42: '#CCFFCC',
  43: '#FFFF99',
  44: '#99CCFF',
  45: '#FF99CC',
  46: '#CC99FF',
  47: '#FFCC99',
  48: '#3366FF',
  49: '#33CCCC',
  50: '#99CC00',
  51: '#FFCC00',
  52: '#FF9900',
  53: '#FF6600',
  54: '#666699',
  55: '#969696',
  56: '#003366',
  57: '#339966',
  58: '#003300',
  59: '#333300',
  60: '#993300',
  61: '#993366',
  62: '#333399',
  63: '#333333',
  64: '#000000',
  65: '#FFFFFF'
}

const BUILTIN_NUMBER_FORMATS: Record<number, string> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'm/d/yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yyyy h:mm',
  37: '#,##0;(#,##0)',
  38: '#,##0;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  48: '##0.0E+0',
  49: '@'
}

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30)
const EXCEL_MAX_SERIAL = 2_958_465 // 9999-12-31

function xlsxThemeColors(themeXml: string | null): string[] {
  const colors: string[] = []

  if (!themeXml) {
    return colors
  }

  let doc: Document

  try {
    doc = parseXml(themeXml, 'theme')
  } catch {
    return colors
  }

  const scheme = allElements(doc, 'clrScheme')[0]

  if (!scheme) {
    return colors
  }

  // Spreadsheet theme indices: 0=lt1, 1=dk1, 2=lt2, 3=dk2, 4..9=accent1..6, 10=hlink, 11=folHlink.
  const order = [
    'lt1',
    'dk1',
    'lt2',
    'dk2',
    'accent1',
    'accent2',
    'accent3',
    'accent4',
    'accent5',
    'accent6',
    'hlink',
    'folHlink'
  ]

  for (const name of order) {
    const slot = childElements(scheme, name)[0]
    const srgb = hexColor(attr(childElements(slot, 'srgbClr')[0], 'val'))
    const sys = hexColor(attr(childElements(slot, 'sysClr')[0], 'lastClr'))

    colors.push(srgb ?? sys ?? '')
  }

  return colors
}

function xlsxColor(element: Element | undefined, theme: string[]): string | undefined {
  if (!element) {
    return undefined
  }

  const rgb = hexColor(attr(element, 'rgb'))

  if (rgb) {
    return rgb
  }

  const themeIndex = attr(element, 'theme')
  const themed = themeIndex !== '' ? theme[Number(themeIndex)] : undefined

  if (themed) {
    return themed
  }

  const indexed = attr(element, 'indexed')

  return indexed !== '' ? INDEXED_COLORS[Number(indexed)] : undefined
}

function xlsxFonts(doc: Document, theme: string[]): XlsxFont[] {
  const fontsEl = allElements(doc, 'fonts')[0]

  return childElements(fontsEl, 'font').map(font => {
    const size = Number(attr(childElements(font, 'sz')[0], 'val'))
    const out: XlsxFont = {}
    const bold = flagValue(childElements(font, 'b')[0])
    const italic = flagValue(childElements(font, 'i')[0])
    const underline = flagValue(childElements(font, 'u')[0])
    const strike = flagValue(childElements(font, 'strike')[0])
    const color = xlsxColor(childElements(font, 'color')[0], theme)
    const name = attr(childElements(font, 'name')[0], 'val')

    if (bold) {
      out.bold = true
    }

    if (italic) {
      out.italic = true
    }

    if (underline) {
      out.underline = true
    }

    if (strike) {
      out.strike = true
    }

    if (Number.isFinite(size) && size > 0) {
      out.sizePt = size
    }

    if (color) {
      out.color = color
    }

    if (name) {
      out.name = name
    }

    return out
  })
}

function xlsxFills(doc: Document, theme: string[]): (string | undefined)[] {
  const fillsEl = allElements(doc, 'fills')[0]

  return childElements(fillsEl, 'fill').map(fill => {
    const pattern = childElements(fill, 'patternFill')[0]
    const kind = attr(pattern, 'patternType')

    if (!pattern || (kind !== 'solid' && kind !== 'gray125') || kind === 'gray125') {
      return undefined
    }

    return xlsxColor(childElements(pattern, 'fgColor')[0], theme)
  })
}

function xlsxBorders(doc: Document): (XlsxCellBorders | undefined)[] {
  const bordersEl = allElements(doc, 'borders')[0]

  return childElements(bordersEl, 'border').map(border => {
    const out: XlsxCellBorders = {}
    let any = false

    for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
      const side = childElements(border, edge)[0]

      if (side && attr(side, 'style') && attr(side, 'style') !== 'none') {
        out[edge] = true
        any = true
      }
    }

    return any ? out : undefined
  })
}

function xlsxNumFmts(doc: Document): Map<number, string> {
  const numFmts = new Map<number, string>()

  for (const format of allElements(doc, 'numFmt')) {
    const id = Number.parseInt(attr(format, 'numFmtId'), 10)
    const code = attr(format, 'formatCode')

    if (Number.isFinite(id) && code) {
      numFmts.set(id, code)
    }
  }

  return numFmts
}

function xlsxNumberFormatCode(numFmtId: number, numFmts: Map<number, string>): string | undefined {
  const custom = numFmts.get(numFmtId)

  if (custom) {
    return custom
  }

  return BUILTIN_NUMBER_FORMATS[numFmtId]
}

function xlsxXfStyle(
  xf: Element,
  ids: { borders: (XlsxCellBorders | undefined)[]; fills: (string | undefined)[]; numFmts: Map<number, string> }
): XlsxStyle {
  const numFmtId = Number.parseInt(attr(xf, 'numFmtId'), 10)
  const fontId = Number.parseInt(attr(xf, 'fontId'), 10)
  const fillId = Number.parseInt(attr(xf, 'fillId'), 10)
  const borderId = Number.parseInt(attr(xf, 'borderId'), 10)
  const alignment = childElements(xf, 'alignment')[0]
  const style: XlsxStyle = {}

  if (Number.isFinite(numFmtId)) {
    style.numFmtId = numFmtId
  }

  if (Number.isFinite(fontId)) {
    style.fontId = fontId
  }

  const fill = Number.isFinite(fillId) ? ids.fills[fillId] : undefined

  if (fill) {
    style.fill = fill
  }

  const borders = Number.isFinite(borderId) ? ids.borders[borderId] : undefined

  if (borders) {
    style.borders = borders
  }

  const align = officeAlign(attr(alignment, 'horizontal'))

  if (align && align !== 'justify') {
    style.align = align
  }

  const vertical = attr(alignment, 'vertical')

  if (vertical === 'center') {
    style.valign = 'middle'
  } else if (vertical === 'top' || vertical === 'bottom') {
    style.valign = vertical
  }

  if (attr(alignment, 'wrapText') === '1' || attr(alignment, 'wrapText') === 'true') {
    style.wrap = true
  }

  return style
}

function xlsxStyles(stylesXml: string | null, themeXml: string | null): XlsxStyles {
  const theme = xlsxThemeColors(themeXml)
  const result: XlsxStyles = { cellXfs: [], fills: [], fonts: [], numFmts: new Map() }

  if (!stylesXml) {
    return result
  }

  let doc: Document

  try {
    doc = parseXml(stylesXml, 'styles')
  } catch {
    return result
  }

  result.numFmts = xlsxNumFmts(doc)
  result.fonts = xlsxFonts(doc, theme)
  result.fills = xlsxFills(doc, theme)

  const borders = xlsxBorders(doc)
  const cellXfs = allElements(doc, 'cellXfs')[0]

  result.cellXfs = childElements(cellXfs, 'xf').map(xf =>
    xlsxXfStyle(xf, { borders, fills: result.fills, numFmts: result.numFmts })
  )

  return result
}

function isDateNumberFormat(code: string): boolean {
  const stripped = code
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .toLowerCase()

  return /[ymdhs]/.test(stripped)
}

function excelSerialToDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > EXCEL_MAX_SERIAL) {
    return null
  }

  const date = new Date(EXCEL_EPOCH_MS + Math.round(serial * 86_400_000))

  if (Number.isNaN(date.getTime())) {
    return null
  }

  const iso = date.toISOString()
  const hasTime = Math.abs(serial - Math.trunc(serial)) > 1e-9

  return hasTime ? iso.slice(0, 16).replace('T', ' ') : iso.slice(0, 10)
}

function xlsxSplitSections(code: string): string[] {
  const sections: string[] = []
  let current = ''
  let quoted = false
  let bracketed = false

  for (const char of code) {
    if (char === '"' && !bracketed) {
      quoted = !quoted
    } else if (char === '[' && !quoted) {
      bracketed = true
    } else if (char === ']' && !quoted) {
      bracketed = false
    } else if (char === ';' && !quoted && !bracketed) {
      sections.push(current)
      current = ''
      continue
    }

    current += char
  }

  sections.push(current)

  return sections
}

/** Turn `[$฿-th-TH]`, `" USD"`, `_x` padding and `\c` escapes into the literal Excel shows. */
function xlsxFormatLiteral(raw: string): string {
  return raw
    .replace(/\[([^\]]*)\]/g, (_match, inner: string) => {
      const currency = inner.startsWith('$') ? inner.slice(1).split('-', 1)[0] : ''

      return currency
    })
    .replace(/"([^"]*)"/g, '$1')
    .replace(/_.|\*./g, '')
    .replace(/\\(.)/g, '$1')
}

function xlsxFormatNumber(raw: string, code: string): string | null {
  const value = Number(raw)

  if (!Number.isFinite(value)) {
    return null
  }

  // Dates and times first: the same serial is a different calendar string per format.
  if (isDateNumberFormat(code)) {
    return excelSerialToDate(value)
  }

  const sections = xlsxSplitSections(code)
  const negativeSection = value < 0 && sections.length > 1 ? sections[1] : undefined
  const section = negativeSection ?? sections[0] ?? ''

  if (!section || /^general$/i.test(section.trim()) || section.includes('@')) {
    return null
  }

  const percent = section.replace(/"[^"]*"/g, '').includes('%')
  const scaled = percent ? value * 100 : value
  const decimals = /\.([0#]+)/.exec(section.replace(/\[[^\]]*\]/g, ''))?.[1].length ?? 0
  const absolute = Math.abs(scaled).toFixed(decimals)

  if (/e[+-]/i.test(section.replace(/"[^"]*"/g, ''))) {
    return `${scaled < 0 ? '-' : ''}${scaled.toExponential(decimals).toUpperCase()}`
  }

  const placeholder = section.search(/[0#?]/)
  const lastPlaceholder = Math.max(...Array.from(section.matchAll(/[0#?]/g), match => match.index ?? 0))
  const prefix = placeholder > 0 ? xlsxFormatLiteral(section.slice(0, placeholder)) : ''
  const suffix = lastPlaceholder >= 0 ? xlsxFormatLiteral(section.slice(lastPlaceholder + 1)) : ''
  const grouped = /[0#?],[0#?]/.test(section)
  const [whole, fraction] = absolute.split('.')
  const integer = grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole
  const digits = fraction === undefined ? integer : `${integer}.${fraction}`

  return `${negativeSection ? '' : value < 0 ? '-' : ''}${prefix}${digits}${suffix}`
}

function xlsxColumnIndex(reference: string): number {
  let index = 0

  for (const char of reference) {
    const code = char.charCodeAt(0)
    const upper = code >= 97 && code <= 122 ? code - 32 : code

    if (upper < 65 || upper > 90) {
      break
    }

    index = index * 26 + (upper - 64)
  }

  return Math.max(0, index - 1)
}

function xlsxRowIndex(reference: string): number {
  const digits = reference.replace(/^[A-Za-z]+/, '')

  return Math.max(0, Number.parseInt(digits, 10) - 1)
}

function xlsxRichText(root: Element): string {
  let text = ''

  for (const child of childElements(root)) {
    if (child.localName === 't') {
      text += child.textContent ?? ''
    } else if (child.localName !== 'rPh' && child.localName !== 'phoneticPr') {
      text += xlsxRichText(child)
    }
  }

  return text
}

function xlsxSharedStrings(xml: string | null): string[] {
  if (!xml) {
    return []
  }

  return allElements(parseXml(xml, 'shared strings'), 'si').map(xlsxRichText)
}

interface XlsxCellContext {
  sharedStrings: string[]
  styles: XlsxStyles
}

function xlsxCellText(cell: Element, ctx: XlsxCellContext): { numeric?: boolean; value: string } | null {
  const type = attr(cell, 't')
  const raw = childElements(cell, 'v')[0]?.textContent ?? ''

  if (type === 'inlineStr') {
    const text = xlsxRichText(childElements(cell, 'is')[0] ?? cell)

    return text ? { value: text } : null
  }

  if (type === 's') {
    const text = ctx.sharedStrings[Number.parseInt(raw, 10)] ?? ''

    return text ? { value: text } : null
  }

  if (type === 'b') {
    return { value: raw === '1' ? 'TRUE' : 'FALSE' }
  }

  if (type === 'str' || type === 'e' || type === 'd') {
    return raw ? { value: raw } : null
  }

  if (raw === '') {
    // A formula with no cached result has nothing to show until the app recalculates.
    return null
  }

  const styleIndex = Number.parseInt(attr(cell, 's'), 10)
  const style = Number.isFinite(styleIndex) ? ctx.styles.cellXfs[styleIndex] : undefined
  const code = style?.numFmtId === undefined ? undefined : xlsxNumberFormatCode(style.numFmtId, ctx.styles.numFmts)
  const formatted = code ? xlsxFormatNumber(raw, code) : null

  return { numeric: true, value: formatted ?? raw }
}

function xlsxCell(cell: Element, ctx: XlsxCellContext): XlsxCell | null {
  const value = xlsxCellText(cell, ctx)

  if (!value) {
    return null
  }

  const styleIndex = Number.parseInt(attr(cell, 's'), 10)
  const style = Number.isFinite(styleIndex) ? ctx.styles.cellXfs[styleIndex] : undefined
  const out: XlsxCell = { value: value.value }

  if (value.numeric) {
    out.numeric = true
  }

  if (!style) {
    return out
  }

  const font = style.fontId === undefined ? undefined : ctx.styles.fonts[style.fontId]

  if (font) {
    if (font.bold) {
      out.bold = true
    }

    if (font.italic) {
      out.italic = true
    }

    if (font.underline) {
      out.underline = true
    }

    if (font.strike) {
      out.strike = true
    }

    if (font.color) {
      out.color = font.color
    }

    if (font.name) {
      out.fontName = font.name
    }

    if (font.sizePt) {
      out.fontSizePt = font.sizePt
    }
  }

  if (style.fill) {
    out.fill = style.fill
  }

  if (style.align) {
    out.align = style.align
  }

  if (style.valign) {
    out.valign = style.valign
  }

  if (style.wrap) {
    out.wrap = true
  }

  if (style.borders) {
    out.borders = style.borders
  }

  return out
}

function xlsxColumnWidths(doc: Document): number[] | undefined {
  const cols = childElements(allElements(doc, 'cols')[0], 'col')
  const widths: number[] = []
  let any = false

  for (const col of cols) {
    const width = Number(attr(col, 'width'))
    const min = Number.parseInt(attr(col, 'min'), 10)
    const max = Number.parseInt(attr(col, 'max'), 10)

    if (!Number.isFinite(width) || !Number.isFinite(min) || !Number.isFinite(max)) {
      continue
    }

    any = true
    const px = Math.round(width * 7) + 5

    for (let index = min - 1; index <= Math.min(max - 1, OFFICE_PREVIEW_MAX_COLUMNS - 1); index += 1) {
      widths[index] = px
    }
  }

  return any ? widths : undefined
}

function xlsxFrozen(doc: Document): { frozenCols?: number; frozenRows?: number } {
  const pane = allElements(doc, 'pane')[0]

  if (!pane || attr(pane, 'state') !== 'frozen') {
    return {}
  }

  const cols = Number.parseInt(attr(pane, 'xSplit'), 10)
  const rows = Number.parseInt(attr(pane, 'ySplit'), 10)

  return {
    ...(Number.isFinite(cols) && cols > 0 ? { frozenCols: cols } : {}),
    ...(Number.isFinite(rows) && rows > 0 ? { frozenRows: rows } : {})
  }
}

interface XlsxMerge {
  column: number
  columns: number
  row: number
  rows: number
}

function xlsxMerges(doc: Document): XlsxMerge[] {
  return childElements(allElements(doc, 'mergeCells')[0], 'mergeCell')
    .map(entry => attr(entry, 'ref'))
    .filter(Boolean)
    .map(ref => {
      const [start, end = start] = ref.split(':')

      return {
        column: xlsxColumnIndex(start),
        columns: Math.max(0, xlsxColumnIndex(end) - xlsxColumnIndex(start)),
        row: xlsxRowIndex(start),
        rows: Math.max(0, xlsxRowIndex(end) - xlsxRowIndex(start))
      }
    })
}

function applyXlsxMerges(rows: XlsxCell[][], merges: XlsxMerge[]) {
  for (const merge of merges) {
    const row = merge.row
    const column = merge.column
    const origin = rows[row]?.[column]

    if (!origin) {
      continue
    }

    rows[row][column] = {
      ...origin,
      ...(merge.columns > 0 ? { colSpan: merge.columns + 1 } : {}),
      ...(merge.rows > 0 ? { rowSpan: merge.rows + 1 } : {})
    }

    for (let r = row; r <= row + merge.rows; r += 1) {
      for (let c = column; c <= column + merge.columns; c += 1) {
        if (r === row && c === column) {
          continue
        }

        if (rows[r]?.[c]) {
          rows[r][c] = { covered: true, value: '' }
        }
      }
    }
  }
}

function xlsxRowHeights(doc: Document): number[] | undefined {
  const rows = childElements(allElements(doc, 'sheetData')[0], 'row')
  const heights: number[] = []
  let any = false

  for (const row of rows) {
    const index = Number.parseInt(attr(row, 'r'), 10)
    const height = Number(attr(row, 'ht'))

    if (!Number.isFinite(index) || !Number.isFinite(height) || height <= 0) {
      continue
    }

    any = true
    heights[index - 1] = Math.round((height * 96) / 72)
  }

  return any ? heights : undefined
}

function xlsxSheetGrid(doc: Document, ctx: XlsxCellContext): { rows: XlsxCell[][]; truncated: boolean } {
  const sheetData = allElements(doc, 'sheetData')[0]
  const grid: XlsxCell[][] = []
  let truncated = false

  if (sheetData) {
    for (const rowElement of childElements(sheetData, 'row')) {
      const rowIndex = Number.parseInt(attr(rowElement, 'r'), 10)
      const targetRow = Number.isFinite(rowIndex) && rowIndex > 0 ? rowIndex - 1 : grid.length

      if (targetRow >= OFFICE_PREVIEW_MAX_ROWS) {
        truncated = true
        break
      }

      while (grid.length <= targetRow) {
        grid.push([])
      }

      const row: XlsxCell[] = []
      let nextColumn = 0

      for (const cell of childElements(rowElement, 'c')) {
        const reference = attr(cell, 'r')
        const column = reference ? xlsxColumnIndex(reference) : nextColumn
        nextColumn = column + 1

        if (column >= OFFICE_PREVIEW_MAX_COLUMNS) {
          truncated = true

          continue
        }

        const value = xlsxCell(cell, ctx)

        if (!value) {
          continue
        }

        while (row.length <= column) {
          row.push(EMPTY_CELL)
        }

        row[column] = value
      }

      grid[targetRow] = row
    }
  }

  return { rows: trimXlsxGrid(grid), truncated }
}

function trimXlsxGrid(grid: XlsxCell[][]): XlsxCell[][] {
  let width = 0

  for (const row of grid) {
    width = Math.max(width, row.length)
  }

  const padded = grid.map(row => {
    const cells: XlsxCell[] = []

    for (let index = 0; index < width; index += 1) {
      cells.push(row[index] ?? EMPTY_CELL)
    }

    return cells
  })

  // Drop the trailing empty rows/columns spreadsheets carry from formatting-only cells.
  let lastRow = padded.length - 1

  while (lastRow >= 0 && !padded[lastRow].some(cell => cell.value !== '')) {
    lastRow -= 1
  }

  const keptRows = padded.slice(0, lastRow + 1)
  let lastColumn = width - 1

  while (lastColumn >= 0 && keptRows.every(row => row[lastColumn].value === '')) {
    lastColumn -= 1
  }

  return keptRows.map(row => row.slice(0, lastColumn + 1))
}

/** Rows and columns the workbook itself hides (`hidden="1"` on `<row>` / `<col>`). */
function xlsxHidden(doc: Document): { columns: Set<number>; rows: Set<number> } {
  const columns = new Set<number>()

  for (const col of childElements(allElements(doc, 'cols')[0], 'col')) {
    if (attr(col, 'hidden') !== '1' && attr(col, 'hidden') !== 'true') {
      continue
    }

    const min = Number.parseInt(attr(col, 'min'), 10)
    const max = Number.parseInt(attr(col, 'max'), 10)

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      continue
    }

    for (let index = min - 1; index <= Math.min(max - 1, OFFICE_PREVIEW_MAX_COLUMNS - 1); index += 1) {
      columns.add(index)
    }
  }

  const rows = new Set<number>()

  for (const row of childElements(allElements(doc, 'sheetData')[0], 'row')) {
    if (attr(row, 'hidden') !== '1' && attr(row, 'hidden') !== 'true') {
      continue
    }

    const index = Number.parseInt(attr(row, 'r'), 10)

    if (Number.isFinite(index) && index > 0) {
      rows.add(index - 1)
    }
  }

  return { columns, rows }
}

interface XlsxLayout {
  columns: number[]
  rows: number[]
}

function xlsxLayout(rowCount: number, columnCount: number, hidden: { columns: Set<number>; rows: Set<number> }) {
  const keep = (count: number, gone: Set<number>) => {
    const kept: number[] = []

    for (let index = 0; index < count; index += 1) {
      if (!gone.has(index)) {
        kept.push(index)
      }
    }

    return kept
  }

  return { columns: keep(columnCount, hidden.columns), rows: keep(rowCount, hidden.rows) } satisfies XlsxLayout
}

/** Drop hidden rows/columns, keeping each visible cell at its own coordinates. */
function cropToVisible(grid: XlsxCell[][], layout: XlsxLayout): XlsxCell[][] {
  return layout.rows.map(row => layout.columns.map(column => grid[row]?.[column] ?? EMPTY_CELL))
}

/** A merge the layout still shows: its anchor must survive, and its span counts visible cells. */
function remapMerges(merges: XlsxMerge[], layout: XlsxLayout): XlsxMerge[] {
  const remapped: XlsxMerge[] = []

  for (const merge of merges) {
    const row = layout.rows.indexOf(merge.row)
    const column = layout.columns.indexOf(merge.column)

    if (row < 0 || column < 0) {
      continue
    }

    const visibleRows = layout.rows.filter(index => index >= merge.row && index <= merge.row + merge.rows).length
    const visibleColumns = layout.columns.filter(
      index => index >= merge.column && index <= merge.column + merge.columns
    ).length

    remapped.push({
      column,
      columns: Math.max(0, visibleColumns - 1),
      row,
      rows: Math.max(0, visibleRows - 1)
    })
  }

  return remapped
}

function keepIndexed(values: number[] | undefined, kept: number[]): (number | undefined)[] | undefined {
  return values ? kept.map(index => values[index]) : undefined
}

function parseXlsxSheet(
  xml: string,
  ctx: XlsxCellContext
): { rows: XlsxCell[][]; sheet: Partial<XlsxSheet>; truncated: boolean } {
  const doc = parseXml(xml, 'worksheet')
  const { rows, truncated } = xlsxSheetGrid(doc, ctx)
  const hidden = xlsxHidden(doc)
  const isHiding = hidden.columns.size > 0 || hidden.rows.size > 0
  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0)
  const layout = isHiding ? xlsxLayout(rows.length, columnCount, hidden) : null
  const grid = layout ? cropToVisible(rows, layout) : rows

  applyXlsxMerges(grid, layout ? remapMerges(xlsxMerges(doc), layout) : xlsxMerges(doc))

  const allWidths = xlsxColumnWidths(doc)
  const allHeights = xlsxRowHeights(doc)
  const columnWidths = layout ? keepIndexed(allWidths, layout.columns) : allWidths
  const rowHeights = layout ? keepIndexed(allHeights, layout.rows) : allHeights
  const sheetView = allElements(doc, 'sheetView')[0]
  const hideGridLines = attr(sheetView, 'showGridLines') === '0' || attr(sheetView, 'showGridLines') === 'false'
  const frozen = xlsxFrozen(doc)

  return {
    rows: grid,
    sheet: {
      ...(columnWidths ? { columnWidths } : {}),
      ...frozen,
      ...(hideGridLines ? { hideGridLines: true } : {}),
      ...(rowHeights ? { rowHeights } : {})
    },
    truncated
  }
}

export function parseXlsx(bytes: Uint8Array): XlsxPreviewModel {
  const files = unzipOffice(
    bytes,
    name => name.startsWith('xl/') && (name.endsWith('.xml') || name.endsWith('.rels') || name.startsWith('xl/media/'))
  )
  const workbookXml = decodeEntry(files, 'xl/workbook.xml')

  if (!workbookXml) {
    throw new OfficePreviewError('No spreadsheet workbook was found in this file')
  }

  const workbook = parseXml(workbookXml, 'workbook')
  const relationships = parseRelationships(decodeEntry(files, 'xl/_rels/workbook.xml.rels'), 'relationships')
  const sharedStrings = xlsxSharedStrings(decodeEntry(files, 'xl/sharedStrings.xml'))
  const styles = xlsxStyles(decodeEntry(files, 'xl/styles.xml'), decodeEntry(files, 'xl/theme/theme1.xml'))
  const ctx: XlsxCellContext = { sharedStrings, styles }
  const sheets: XlsxSheet[] = []

  for (const sheetElement of allElements(workbook, 'sheet')) {
    const name = attr(sheetElement, 'name') || `Sheet ${sheets.length + 1}`
    const target = relationships.get(attr(sheetElement, 'id'))
    const sheetXml = target ? decodeEntry(files, resolveXlsxTarget(target)) : null

    if (!sheetXml) {
      sheets.push({ name, rows: [], truncated: false })

      continue
    }

    try {
      const parsed = parseXlsxSheet(sheetXml, ctx)

      sheets.push({ name, ...parsed.sheet, rows: parsed.rows, truncated: parsed.truncated })
    } catch (error) {
      // One unreadable worksheet must not blank the rest of the workbook.
      if (error instanceof OfficePreviewError) {
        sheets.push({ name, rows: [], truncated: false })
      } else {
        throw error
      }
    }
  }

  if (sheets.length === 0) {
    throw new OfficePreviewError('This workbook has no sheets')
  }

  return { kind: 'xlsx', sheets }
}

function resolveXlsxTarget(target: string): string {
  const trimmed = target.replace(/^\/+/, '')

  return trimmed.startsWith('xl/') ? trimmed : `xl/${trimmed.replace(/^\.\//, '')}`
}

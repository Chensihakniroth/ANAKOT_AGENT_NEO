import { unzipSync } from 'fflate'

export class OfficePreviewError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OfficePreviewError'
  }
}

export type OfficePreviewKind = 'docx' | 'xlsx'

export interface OfficeTextRun {
  bold?: boolean
  italic?: boolean
  text: string
  underline?: boolean
}

export interface OfficeParagraphBlock {
  kind: 'paragraph'
  level?: 1 | 2 | 3 | 4 | 5 | 6
  list?: boolean
  runs: OfficeTextRun[]
}

export interface OfficeTableBlock {
  kind: 'table'
  rows: string[][]
}

export type DocxBlock = OfficeParagraphBlock | OfficeTableBlock

export interface DocxPreviewModel {
  blocks: DocxBlock[]
  kind: 'docx'
  truncated: boolean
}

export interface XlsxCell {
  numeric?: boolean
  value: string
}

export interface XlsxSheet {
  name: string
  rows: XlsxCell[][]
  truncated: boolean
}

export interface XlsxPreviewModel {
  kind: 'xlsx'
  sheets: XlsxSheet[]
}

export type OfficePreviewModel = DocxPreviewModel | XlsxPreviewModel

/** Bounds so a huge real-world workbook or manuscript can never paint an unbounded grid. */
export const OFFICE_PREVIEW_MAX_BLOCKS = 2000
export const OFFICE_PREVIEW_MAX_ROWS = 500
export const OFFICE_PREVIEW_MAX_COLUMNS = 60

const MAX_OFFICE_ENTRY_BYTES = 24 * 1024 * 1024
const MAX_OFFICE_ENTRIES = 64
const EMPTY_CELL: XlsxCell = Object.freeze({ value: '' })
const FLAG_OFF_RE = /^(?:0|false|off|none)$/i
const HEADING_STYLE_RE = /^heading\s*([1-6])$/i
const textDecoder = new TextDecoder('utf-8')

/** The preview kind for an Office extension, or null when we do not render it. */
export function officePreviewKindForPath(pathOrUrl: string): OfficePreviewKind | null {
  const clean = pathOrUrl.split(/[?#]/, 1)[0]?.toLowerCase() ?? ''

  if (clean.endsWith('.docx')) {
    return 'docx'
  }

  if (clean.endsWith('.xlsx')) {
    return 'xlsx'
  }

  return null
}

/** A spreadsheet column letter for a zero-based column index (A, B, …, Z, AA, …). */
export function officeColumnLabel(index: number): string {
  let value = index + 1
  let label = ''

  while (value > 0) {
    const remainder = (value - 1) % 26
    label = String.fromCharCode(65 + remainder) + label
    value = Math.floor((value - 1) / 26)
  }

  return label
}

/** Decode the `data:` URL the preview bridge returns into raw bytes. */
export function decodeOfficeDataUrl(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',')

  if (comma < 0 || !dataUrl.startsWith('data:')) {
    throw new OfficePreviewError('File bytes are not a data URL')
  }

  const metadata = dataUrl.slice(5, comma)
  const payload = dataUrl.slice(comma + 1)
  const binary = metadata.toLowerCase().includes(';base64') ? atob(payload) : decodeURIComponent(payload)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }

  return bytes
}

/** Parse a .docx or .xlsx package into the block/sheet model the preview UI renders. */
export function parseOfficeDocument(kind: OfficePreviewKind, bytes: Uint8Array): OfficePreviewModel {
  if (bytes.byteLength === 0) {
    throw new OfficePreviewError('The file is empty')
  }

  try {
    return kind === 'docx' ? parseDocx(bytes) : parseXlsx(bytes)
  } catch (error) {
    if (error instanceof OfficePreviewError) {
      throw error
    }

    throw new OfficePreviewError(error instanceof Error ? error.message : 'Unrecognized file format')
  }
}

function unzipOffice(bytes: Uint8Array, accept: (name: string) => boolean): Record<string, Uint8Array> {
  let accepted = 0

  try {
    return unzipSync(bytes, {
      filter: file => {
        if (!accept(file.name) || file.originalSize > MAX_OFFICE_ENTRY_BYTES) {
          return false
        }

        accepted += 1

        return accepted <= MAX_OFFICE_ENTRIES
      }
    })
  } catch {
    throw new OfficePreviewError('The file is not a readable Office package')
  }
}

function decodeEntry(files: Record<string, Uint8Array>, name: string): string | null {
  const entry = files[name]

  return entry && entry.byteLength > 0 ? textDecoder.decode(entry) : null
}

function parseXml(xml: string, what: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')

  if (doc.getElementsByTagName('parsererror').length > 0 || doc.documentElement?.localName === 'parsererror') {
    throw new OfficePreviewError(`The ${what} part of this file is not valid XML`)
  }

  return doc
}

function childElements(element: Element, localName?: string): Element[] {
  return Array.from(element.children).filter(child => !localName || child.localName === localName)
}

function allElements(root: Document | Element, localName: string): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter(element => element.localName === localName)
}

/** Attribute lookup by local name, so `w:val` / `r:id` work whichever prefix the producer chose. */
function attr(element: Element | undefined, localName: string): string {
  if (!element) {
    return ''
  }

  for (const attribute of Array.from(element.attributes)) {
    if (attribute.localName === localName) {
      return attribute.value
    }
  }

  return ''
}

function headingLevel(styleId: string): 1 | 2 | 3 | 4 | 5 | 6 | undefined {
  const match = HEADING_STYLE_RE.exec(styleId.trim())

  if (!match) {
    return undefined
  }

  return Number(match[1]) as 1 | 2 | 3 | 4 | 5 | 6
}

// --- .docx -----------------------------------------------------------------

function parseDocx(bytes: Uint8Array): DocxPreviewModel {
  const files = unzipOffice(
    bytes,
    name => name === 'word/document.xml' || name === 'word/styles.xml' || name === 'word/_rels/document.xml.rels'
  )
  const documentXml = decodeEntry(files, 'word/document.xml')

  if (!documentXml) {
    throw new OfficePreviewError('No Word document body was found in this file')
  }

  const styleLevels = docxHeadingStyles(decodeEntry(files, 'word/styles.xml'))
  const doc = parseXml(documentXml, 'document')
  const body = doc.documentElement ? childElements(doc.documentElement, 'body')[0] : undefined

  if (!body) {
    return { blocks: [], kind: 'docx', truncated: false }
  }

  const blocks: DocxBlock[] = []
  let truncated = false

  const push = (block: DocxBlock | null) => {
    if (!block) {
      return false
    }

    if (blocks.length >= OFFICE_PREVIEW_MAX_BLOCKS) {
      truncated = true

      return false
    }

    blocks.push(block)

    return true
  }

  const visit = (container: Element): boolean => {
    for (const child of childElements(container)) {
      switch (child.localName) {
        case 'p':
          push(docxParagraph(child, styleLevels))
          break
        case 'tbl':
          push({ kind: 'table', rows: docxTableRows(child) })
          break
        // Content controls wrap real paragraphs/tables one level down; descend.
        case 'sdt':
        case 'sdtContent':
          visit(child)
          break
        default:
          break
      }

      if (truncated) {
        return false
      }
    }

    return true
  }

  visit(body)

  return { blocks, kind: 'docx', truncated }
}

function docxHeadingStyles(stylesXml: string | null): Map<string, number> {
  const levels = new Map<string, number>()

  if (!stylesXml) {
    return levels
  }

  let doc: Document

  try {
    doc = parseXml(stylesXml, 'styles')
  } catch {
    // Style names are a nicety: an unreadable styles.xml still leaves styleId matching.
    return levels
  }

  for (const style of allElements(doc, 'style')) {
    const id = attr(style, 'styleId')
    const nameElement = childElements(style, 'name')[0]
    const level = headingLevel(attr(nameElement, 'val')) ?? headingLevel(id)

    if (id && level) {
      levels.set(id, level)
    }
  }

  return levels
}

function docxParagraph(paragraph: Element, styleLevels: Map<string, number>): OfficeParagraphBlock | null {
  const runs = docxRuns(paragraph)

  if (!runs.some(run => run.text.trim().length > 0)) {
    return null
  }

  const props = childElements(paragraph, 'pPr')[0]
  const styleId = attr(props ? childElements(props, 'pStyle')[0] : undefined, 'val')
  const level = (styleLevels.get(styleId) ?? headingLevel(styleId)) as OfficeParagraphBlock['level']

  return {
    kind: 'paragraph',
    level,
    list: Boolean(props && childElements(props, 'numPr').length > 0),
    runs
  }
}

function docxRuns(container: Element): OfficeTextRun[] {
  const runs: OfficeTextRun[] = []

  const visit = (element: Element) => {
    for (const child of childElements(element)) {
      switch (child.localName) {
        case 'r':
          runs.push(...docxRun(child))
          break
        case 'hyperlink':
        case 'ins':
        case 'smartTag':
        case 'sdt':
        case 'sdtContent':
        case 'fldSimple':
          visit(child)
          break
        default:
          break
      }
    }
  }

  visit(container)

  return runs
}

function docxRunFlag(props: Element | undefined, tag: string): boolean {
  const element = props ? childElements(props, tag)[0] : undefined

  if (!element) {
    return false
  }

  const value = attr(element, 'val').trim()

  return value === '' || !FLAG_OFF_RE.test(value)
}

function docxRun(run: Element): OfficeTextRun[] {
  let text = ''

  for (const child of childElements(run)) {
    switch (child.localName) {
      case 't':
        text += child.textContent ?? ''
        break
      case 'tab':
        text += '\t'
        break
      case 'br':
      case 'cr':
        text += '\n'
        break
      case 'noBreakHyphen':
        text += '-'
        break
      default:
        break
    }
  }

  if (!text) {
    return []
  }

  const props = childElements(run, 'rPr')[0]
  const styled: OfficeTextRun = { text }

  if (docxRunFlag(props, 'b')) {
    styled.bold = true
  }

  if (docxRunFlag(props, 'i')) {
    styled.italic = true
  }

  if (docxRunFlag(props, 'u')) {
    styled.underline = true
  }

  return [styled]
}

function docxTableRows(table: Element): string[][] {
  return childElements(table, 'tr').map(row => childElements(row, 'tc').map(cell => docxCellText(cell)))
}

function docxCellText(cell: Element): string {
  const paragraphs: string[] = []

  const visit = (element: Element) => {
    for (const child of childElements(element)) {
      if (child.localName === 'p') {
        const text = docxRuns(child)
          .map(run => run.text)
          .join('')

        if (text.trim()) {
          paragraphs.push(text)
        }
      } else if (child.localName === 'tbl' || child.localName === 'sdt' || child.localName === 'sdtContent') {
        visit(child)
      }
    }
  }

  visit(cell)

  return paragraphs.join('\n')
}

// --- .xlsx -----------------------------------------------------------------

// Excel's built-in date/time number formats (14–22, 27–36, 45–47, 50–58 are the locale variants).
const BUILTIN_DATE_FORMAT_IDS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56,
  57, 58
])
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30)
const EXCEL_MAX_SERIAL = 2_958_465 // 9999-12-31

function parseXlsx(bytes: Uint8Array): XlsxPreviewModel {
  const files = unzipOffice(bytes, name => name.startsWith('xl/') && (name.endsWith('.xml') || name.endsWith('.rels')))
  const workbookXml = decodeEntry(files, 'xl/workbook.xml')

  if (!workbookXml) {
    throw new OfficePreviewError('No spreadsheet workbook was found in this file')
  }

  const workbook = parseXml(workbookXml, 'workbook')
  const relationships = xlsxRelationships(decodeEntry(files, 'xl/_rels/workbook.xml.rels'))
  const sharedStrings = xlsxSharedStrings(decodeEntry(files, 'xl/sharedStrings.xml'))
  const dateStyles = xlsxDateStyles(decodeEntry(files, 'xl/styles.xml'))
  const sheets: XlsxSheet[] = []

  for (const sheetElement of allElements(workbook, 'sheet')) {
    const name = attr(sheetElement, 'name') || `Sheet ${sheets.length + 1}`
    const relationshipId = attr(sheetElement, 'id')
    const target = relationships.get(relationshipId)
    const sheetXml = target ? decodeEntry(files, resolveXlsxTarget(target)) : null

    if (!sheetXml) {
      sheets.push({ name, rows: [], truncated: false })

      continue
    }

    try {
      sheets.push({ name, ...parseXlsxSheet(sheetXml, sharedStrings, dateStyles) })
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

function xlsxRelationships(xml: string | null): Map<string, string> {
  const relationships = new Map<string, string>()

  if (!xml) {
    return relationships
  }

  let doc: Document

  try {
    doc = parseXml(xml, 'relationships')
  } catch {
    return relationships
  }

  for (const relationship of allElements(doc, 'Relationship')) {
    const id = attr(relationship, 'Id')
    const target = attr(relationship, 'Target')

    if (id && target) {
      relationships.set(id, target)
    }
  }

  return relationships
}

/** Collect (possibly run-split) text from `<si>` / `<is>` containers, skipping phonetic guides. */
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

function isDateNumberFormat(code: string): boolean {
  const stripped = code
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .toLowerCase()

  return /[ymdhs]/.test(stripped)
}

function xlsxDateStyles(xml: string | null): Set<number> {
  const dateStyles = new Set<number>()

  if (!xml) {
    return dateStyles
  }

  const doc = parseXml(xml, 'styles')
  const customFormats = new Map<number, string>()

  for (const format of allElements(doc, 'numFmt')) {
    const id = Number.parseInt(attr(format, 'numFmtId'), 10)
    const code = attr(format, 'formatCode')

    if (Number.isFinite(id) && code) {
      customFormats.set(id, code)
    }
  }

  const cellFormats = allElements(doc, 'cellXfs')[0]

  if (!cellFormats) {
    return dateStyles
  }

  childElements(cellFormats, 'xf').forEach((format, index) => {
    const numFmtId = Number.parseInt(attr(format, 'numFmtId'), 10)

    if (!Number.isFinite(numFmtId)) {
      return
    }

    if (BUILTIN_DATE_FORMAT_IDS.has(numFmtId)) {
      dateStyles.add(index)

      return
    }

    const code = customFormats.get(numFmtId)

    if (code && isDateNumberFormat(code)) {
      dateStyles.add(index)
    }
  })

  return dateStyles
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

function xlsxCellValue(cell: Element, sharedStrings: string[], dateStyles: Set<number>): XlsxCell | null {
  const type = attr(cell, 't')
  const valueElement = childElements(cell, 'v')[0]
  const rawValue = valueElement?.textContent ?? ''

  if (type === 'inlineStr') {
    const text = xlsxRichText(childElements(cell, 'is')[0] ?? cell)
    return text ? { value: text } : null
  }

  if (rawValue === '') {
    // A formula with no cached result has nothing to show until the app recalculates.
    return null
  }

  switch (type) {
    case 's': {
      const index = Number.parseInt(rawValue, 10)
      const text = Number.isFinite(index) ? (sharedStrings[index] ?? '') : ''
      return text ? { value: text } : null
    }
    case 'b':
      return { value: rawValue === '1' ? 'TRUE' : 'FALSE' }
    case 'e':
    case 'str':
      return { value: rawValue }
    default:
      break
  }

  const styleIndex = Number.parseInt(attr(cell, 's'), 10)

  if (Number.isFinite(styleIndex) && dateStyles.has(styleIndex)) {
    const serial = Number(rawValue)
    const date = excelSerialToDate(serial)

    if (date) {
      return { value: date }
    }
  }

  return { numeric: true, value: rawValue }
}

function parseXlsxSheet(
  xml: string,
  sharedStrings: string[],
  dateStyles: Set<number>
): { rows: XlsxCell[][]; truncated: boolean } {
  const doc = parseXml(xml, 'worksheet')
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

        const value = xlsxCellValue(cell, sharedStrings, dateStyles)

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

  return {
    rows: keptRows.map(row => row.slice(0, lastColumn + 1)),
    truncated
  }
}

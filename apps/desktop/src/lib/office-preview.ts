import { parseDocx } from './office-preview-docx'
import { parseXlsx } from './office-preview-xlsx'

export class OfficePreviewError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OfficePreviewError'
  }
}

export type OfficePreviewKind = 'docx' | 'xlsx'
export type OfficeAlign = 'center' | 'justify' | 'left' | 'right'
export type OfficeVerticalAlign = 'bottom' | 'middle' | 'top'

/** Character formatting a Word run can carry; the preview maps these straight to CSS. */
export interface OfficeRunStyle {
  bold?: boolean
  color?: string
  font?: string
  highlight?: string
  italic?: boolean
  sizePt?: number
  strike?: boolean
  underline?: boolean
  vertAlign?: 'sub' | 'super'
}

export interface OfficeImage {
  alt?: string
  heightPx?: number
  src: string
  widthPx?: number
}

export interface OfficeTextRun extends OfficeRunStyle {
  /** A Word field the page renderer fills with the live value (page numbers). */
  field?: 'page' | 'totalPages'
  image?: OfficeImage
  /** `w:hyperlink` target — only web, mail and phone links, never a local path. */
  link?: string
  pageBreak?: boolean
  /** `w:lastRenderedPageBreak`: Word's record of a page break it already laid out, not a break the author asked for. */
  softBreak?: boolean
  text: string
}

export interface OfficeParagraphBlock {
  align?: OfficeAlign
  borderBottom?: string
  borderTop?: string
  /** `w:contextualSpacing`: no space between paragraphs of the same style. */
  contextualSpacing?: boolean
  firstLinePt?: number
  indentLeftPt?: number
  kind: 'paragraph'
  level?: 1 | 2 | 3 | 4 | 5 | 6
  lineHeight?: number
  list?: boolean
  /** The list number/bullet Word itself would draw at this position. */
  listMarker?: string
  keepWithNext?: boolean
  pageBreakAfter?: boolean
  pageBreakBefore?: boolean
  runs: OfficeTextRun[]
  shading?: string
  spaceAfterPt?: number
  spaceBeforePt?: number
  /** The paragraph style this block came from, so neighbours of one style can share spacing rules. */
  styleId?: string
  /** Custom tab stops (`w:tabs`), in points from the content edge. */
  tabStops?: OfficeTabStop[]
}

export interface OfficeTabStop {
  align: 'center' | 'left' | 'right'
  positionPt: number
}

export interface OfficeTablePadding {
  bottomPt: number
  leftPt: number
  rightPt: number
  topPt: number
}

export interface OfficeTableCell {
  align?: OfficeAlign
  borderBottom?: string
  borderLeft?: string
  borderRight?: string
  borderTop?: string
  blocks?: DocxBlock[]
  colSpan?: number
  padding?: OfficeTablePadding
  rowSpan?: number
  runs: OfficeTextRun[]
  shading?: string
  text: string
  verticalAlign?: OfficeVerticalAlign
}

export interface OfficeTableBlock {
  align?: OfficeAlign
  bordered?: boolean
  columnWidthsPt?: number[]
  /** Leading rows flagged `w:tblHeader`: Word repeats them on every page a table spans. */
  headerRows?: number
  kind: 'table'
  padding?: OfficeTablePadding
  rows: OfficeTableCell[][]
}

export type DocxBlock = OfficeParagraphBlock | OfficeTableBlock

/** The page box from `w:sectPr`, in PostScript points (Word's own unit after twips). */
export interface OfficePageGeometry {
  footerDistancePt?: number
  heightPt: number
  headerDistancePt?: number
  marginBottomPt: number
  marginLeftPt: number
  marginRightPt: number
  marginTopPt: number
  widthPt: number
}

/** A running header or footer repeated on every page of the section. */
export interface DocxSectionBand {
  blocks: DocxBlock[]
}

export interface DocxPreviewModel {
  blocks: DocxBlock[]
  defaultColor?: string
  defaultFont?: string
  defaultSizePt?: number
  footer?: DocxSectionBand
  /** Bands Word shows on page 1 when the section sets `w:titlePg`. */
  firstPage?: { footer?: DocxSectionBand; header?: DocxSectionBand }
  header?: DocxSectionBand
  kind: 'docx'
  page?: OfficePageGeometry
  titlePage?: boolean
  truncated: boolean
}

export interface XlsxCellBorders {
  bottom?: boolean
  left?: boolean
  right?: boolean
  top?: boolean
}

export interface XlsxCell {
  align?: OfficeAlign
  bold?: boolean
  borders?: XlsxCellBorders
  colSpan?: number
  color?: string
  covered?: boolean
  fill?: string
  fontName?: string
  fontSizePt?: number
  italic?: boolean
  numeric?: boolean
  rowSpan?: number
  strike?: boolean
  underline?: boolean
  valign?: OfficeVerticalAlign
  value: string
  wrap?: boolean
}

export interface XlsxSheet {
  columnWidths?: (number | undefined)[]
  frozenCols?: number
  frozenRows?: number
  hideGridLines?: boolean
  name: string
  rowHeights?: (number | undefined)[]
  rows: XlsxCell[][]
  truncated: boolean
}

export interface XlsxPreviewModel {
  kind: 'xlsx'
  sheets: XlsxSheet[]
}

export type OfficePreviewModel = DocxPreviewModel | XlsxPreviewModel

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

/** Parse a .docx or .xlsx package into the rich block/sheet model the preview UI renders. */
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

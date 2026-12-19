import { OfficePreviewError } from './office-preview'
import type {
  DocxBlock,
  DocxPreviewModel,
  OfficeAlign,
  OfficeImage,
  OfficePageGeometry,
  OfficeParagraphBlock,
  OfficeRunStyle,
  OfficeTableBlock,
  OfficeTableCell,
  OfficeTablePadding,
  OfficeTextRun
} from './office-preview'
import { OFFICE_PREVIEW_MAX_BLOCKS } from './office-preview-limits'
import {
  allElements,
  attr,
  bytesToBase64,
  childElements,
  decodeEntry,
  flagValue,
  hexColor,
  officeAlign,
  parseRelationships,
  parseXml,
  themeFonts,
  twipsToPt,
  unzipOffice
} from './office-preview-xml'

const EMU_PER_PX = 9525
const HEADING_STYLE_RE = /^heading\s*([1-6])$/i
const MAX_OFFICE_MEDIA_BYTES = 40 * 1024 * 1024

const DEFAULT_PAGE: OfficePageGeometry = {
  heightPt: 842,
  marginBottomPt: 72,
  marginLeftPt: 72,
  marginRightPt: 72,
  marginTopPt: 72,
  widthPt: 595
}

const HIGHLIGHT_COLORS: Record<string, string> = {
  black: '#000000',
  blue: '#0000FF',
  cyan: '#00FFFF',
  darkBlue: '#000080',
  darkCyan: '#008080',
  darkGray: '#808080',
  darkGreen: '#008000',
  darkMagenta: '#800080',
  darkRed: '#800000',
  darkYellow: '#808000',
  green: '#00FF00',
  lightGray: '#C0C0C0',
  magenta: '#FF00FF',
  red: '#FF0000',
  white: '#FFFFFF',
  yellow: '#FFFF00'
}

const IMAGE_MIME: Record<string, string> = {
  bmp: 'image/bmp',
  gif: 'image/gif',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp'
}

// --- .docx -----------------------------------------------------------------

interface DocxParagraphProps {
  align?: OfficeAlign
  firstLinePt?: number
  indentLeftPt?: number
  lineHeight?: number
  list?: boolean
  shading?: string
  spaceAfterPt?: number
  spaceBeforePt?: number
}

interface DocxStyleDef {
  basedOn?: string
  level?: 1 | 2 | 3 | 4 | 5 | 6
  p: DocxParagraphProps
  r: OfficeRunStyle
}

interface DocxStyles {
  defaultParagraph: DocxParagraphProps
  defaultRun: OfficeRunStyle
  styles: Map<string, DocxStyleDef>
  themeFonts: { major?: string; minor?: string }
}

interface DocxContext {
  media: (relationshipId: string) => { src: string } | null
  styles: DocxStyles
}

const DEFAULT_CELL_PADDING: OfficeTablePadding = { bottomPt: 0, leftPt: 5.4, rightPt: 5.4, topPt: 0 }

function headingLevel(styleId: string): 1 | 2 | 3 | 4 | 5 | 6 | undefined {
  const match = HEADING_STYLE_RE.exec(styleId.trim())

  return match ? (Number(match[1]) as 1 | 2 | 3 | 4 | 5 | 6) : undefined
}

function docxParagraphProps(pPr: Element): DocxParagraphProps {
  const props: DocxParagraphProps = {}
  const align = officeAlign(attr(childElements(pPr, 'jc')[0], 'val'))

  if (align) {
    props.align = align
  }

  const spacing = childElements(pPr, 'spacing')[0]

  if (spacing) {
    const before = twipsToPt(attr(spacing, 'before'))
    const after = twipsToPt(attr(spacing, 'after'))

    if (before !== undefined) {
      props.spaceBeforePt = before
    }

    if (after !== undefined) {
      props.spaceAfterPt = after
    }

    const line = Number(attr(spacing, 'line'))
    const rule = attr(spacing, 'lineRule')

    if (Number.isFinite(line) && line > 0 && (!rule || rule === 'auto')) {
      props.lineHeight = Math.round((line / 240) * 100) / 100
    }
  }

  const ind = childElements(pPr, 'ind')[0]

  if (ind) {
    const left = twipsToPt(attr(ind, 'left') || attr(ind, 'start'))
    const firstLine = twipsToPt(attr(ind, 'firstLine'))
    const hanging = twipsToPt(attr(ind, 'hanging'))

    if (left !== undefined) {
      props.indentLeftPt = left
    }

    if (firstLine !== undefined) {
      props.firstLinePt = firstLine
    } else if (hanging !== undefined) {
      props.firstLinePt = -hanging
    }
  }

  const shading = hexColor(attr(childElements(pPr, 'shd')[0], 'fill'))

  if (shading) {
    props.shading = shading
  }

  if (childElements(pPr, 'numPr').length > 0) {
    props.list = true
  }

  return props
}

function docxThemeFont(theme: string, fonts: { major?: string; minor?: string }): string | undefined {
  if (theme.startsWith('major')) {
    return fonts.major
  }

  return theme.startsWith('minor') ? fonts.minor : undefined
}

function docxRunFont(rFonts: Element | undefined, fonts: { major?: string; minor?: string }): string | undefined {
  if (!rFonts) {
    return undefined
  }

  const themed = docxThemeFont(attr(rFonts, 'asciiTheme') || attr(rFonts, 'hAnsiTheme'), fonts)

  return themed || attr(rFonts, 'ascii') || attr(rFonts, 'hAnsi') || undefined
}

function docxRunProps(rPr: Element, fonts: { major?: string; minor?: string }): OfficeRunStyle {
  const style: OfficeRunStyle = {}
  const flag = (tag: string) => flagValue(childElements(rPr, tag)[0])
  const bold = flag('b')
  const italic = flag('i')
  const underline = flag('u')
  const strike = flag('strike') ?? flag('dstrike')

  if (bold !== undefined) {
    style.bold = bold
  }

  if (italic !== undefined) {
    style.italic = italic
  }

  if (underline !== undefined) {
    style.underline = underline
  }

  if (strike !== undefined) {
    style.strike = strike
  }

  const color = hexColor(attr(childElements(rPr, 'color')[0], 'val'))

  if (color) {
    style.color = color
  }

  const size = Number(attr(childElements(rPr, 'sz')[0], 'val'))

  if (Number.isFinite(size) && size > 0) {
    style.sizePt = size / 2
  }

  const font = docxRunFont(childElements(rPr, 'rFonts')[0], fonts)

  if (font) {
    style.font = font
  }

  const highlight = HIGHLIGHT_COLORS[attr(childElements(rPr, 'highlight')[0], 'val')]

  if (highlight) {
    style.highlight = highlight
  }

  const shading = hexColor(attr(childElements(rPr, 'shd')[0], 'fill'))

  if (shading) {
    style.highlight = shading
  }

  const vertical = attr(childElements(rPr, 'vertAlign')[0], 'val')

  if (vertical === 'superscript' || vertical === 'subscript') {
    style.vertAlign = vertical === 'superscript' ? 'super' : 'sub'
  }

  return style
}

function docxStyles(stylesXml: string | null, themeXml: string | null): DocxStyles {
  const fonts = themeFonts(themeXml)
  const result: DocxStyles = { defaultParagraph: {}, defaultRun: {}, styles: new Map(), themeFonts: fonts }

  if (!stylesXml) {
    return result
  }

  let doc: Document

  try {
    doc = parseXml(stylesXml, 'styles')
  } catch {
    // Style metadata is an enrichment: an unreadable styles.xml still leaves the plain body readable.
    return result
  }

  const defaults = allElements(doc, 'docDefaults')[0]

  if (defaults) {
    const rPr = childElements(childElements(defaults, 'rPrDefault')[0] ?? defaults, 'rPr')[0]
    const pPr = childElements(childElements(defaults, 'pPrDefault')[0] ?? defaults, 'pPr')[0]

    if (rPr) {
      result.defaultRun = docxRunProps(rPr, fonts)
    }

    if (pPr) {
      result.defaultParagraph = docxParagraphProps(pPr)
    }
  }

  let defaultStyleId: string | undefined

  for (const node of allElements(doc, 'style')) {
    const id = attr(node, 'styleId')
    const kind = attr(node, 'type')

    if ((kind && kind !== 'paragraph') || !id) {
      continue
    }

    const name = attr(childElements(node, 'name')[0], 'val')
    const isDefault = ['1', 'true'].includes(attr(node, 'default'))

    if (isDefault) {
      defaultStyleId = id
    }

    result.styles.set(id, {
      basedOn: attr(childElements(node, 'basedOn')[0], 'val') || undefined,
      level: headingLevel(name) ?? headingLevel(id),
      p: docxParagraphProps(childElements(node, 'pPr')[0]),
      r: docxRunProps(childElements(node, 'rPr')[0], fonts)
    })
  }

  // The document's own base style (usually Normal) beats the theme defaults: it is
  // what Word paints text with when a run carries no explicit formatting.
  const base = defaultStyleId ? docxResolvedStyle(result, defaultStyleId) : undefined

  if (base) {
    result.defaultParagraph = { ...result.defaultParagraph, ...base.p }
    result.defaultRun = { ...result.defaultRun, ...base.r }
  }

  return result
}

function docxResolvedStyle(
  styles: DocxStyles,
  styleId: string
): { level?: 1 | 2 | 3 | 4 | 5 | 6; p: DocxParagraphProps; r: OfficeRunStyle } | undefined {
  const chain: DocxStyleDef[] = []
  const seen = new Set<string>()
  let id: string | undefined = styleId

  while (id && !seen.has(id)) {
    seen.add(id)

    const def = styles.styles.get(id)

    if (!def) {
      break
    }

    chain.unshift(def)
    id = def.basedOn
  }

  if (chain.length === 0) {
    return undefined
  }

  const p: DocxParagraphProps = {}
  const r: OfficeRunStyle = {}
  let level: 1 | 2 | 3 | 4 | 5 | 6 | undefined

  for (const def of chain) {
    Object.assign(p, def.p)
    Object.assign(r, def.r)
    level = def.level ?? level
  }

  return { level, p, r }
}

export function parseDocx(bytes: Uint8Array): DocxPreviewModel {
  const files = unzipOffice(
    bytes,
    name =>
      name === 'word/document.xml' ||
      name === 'word/styles.xml' ||
      name === 'word/theme/theme1.xml' ||
      name === 'word/_rels/document.xml.rels' ||
      name.startsWith('word/media/')
  )
  const documentXml = decodeEntry(files, 'word/document.xml')

  if (!documentXml) {
    throw new OfficePreviewError('No Word document body was found in this file')
  }

  const styles = docxStyles(decodeEntry(files, 'word/styles.xml'), decodeEntry(files, 'word/theme/theme1.xml'))
  const relationships = parseRelationships(decodeEntry(files, 'word/_rels/document.xml.rels'), 'relationships')
  const ctx: DocxContext = { media: docxMediaLoader(files, relationships), styles }
  const doc = parseXml(documentXml, 'document')
  const body = doc.documentElement ? childElements(doc.documentElement, 'body')[0] : undefined

  if (!body) {
    return { blocks: [], kind: 'docx', truncated: false }
  }

  const { blocks, truncated } = docxBody(body, ctx)

  return {
    blocks,
    defaultColor: styles.defaultRun.color,
    defaultFont: styles.defaultRun.font,
    defaultSizePt: styles.defaultRun.sizePt,
    kind: 'docx',
    page: docxPageGeometry(body),
    truncated
  }
}

function docxBody(body: Element, ctx: DocxContext): { blocks: DocxBlock[]; truncated: boolean } {
  const blocks: DocxBlock[] = []
  let truncated = false

  const push = (block: DocxBlock | null) => {
    if (!block) {
      return
    }

    if (blocks.length >= OFFICE_PREVIEW_MAX_BLOCKS) {
      truncated = true

      return
    }

    blocks.push(block)
  }

  const visit = (container: Element): boolean => {
    for (const child of childElements(container)) {
      switch (child.localName) {
        case 'p':
          push(docxParagraph(child, ctx))
          break
        case 'tbl':
          push(docxTable(child, ctx))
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

  return { blocks, truncated }
}

function docxParagraph(element: Element, ctx: DocxContext): OfficeParagraphBlock | null {
  const pPr = childElements(element, 'pPr')[0]
  const styleId = attr(childElements(pPr, 'pStyle')[0], 'val')
  const style = styleId ? docxResolvedStyle(ctx.styles, styleId) : undefined
  const merged: DocxParagraphProps = { ...ctx.styles.defaultParagraph, ...style?.p, ...docxParagraphProps(pPr) }
  const baseRun: OfficeRunStyle = { ...ctx.styles.defaultRun, ...style?.r }
  const runs = docxRuns(element, ctx, baseRun)

  if (!runs.some(run => run.image || run.text.trim().length > 0)) {
    return null
  }

  const block: OfficeParagraphBlock = { kind: 'paragraph', ...docxParagraphBlockProps(merged), runs }
  const level = style?.level ?? headingLevel(styleId)

  if (level) {
    block.level = level
  }

  return block
}

function docxParagraphBlockProps(props: DocxParagraphProps & { level?: number }) {
  const out: Partial<OfficeParagraphBlock> = {}

  if (props.align) {
    out.align = props.align
  }

  if (props.spaceBeforePt !== undefined) {
    out.spaceBeforePt = props.spaceBeforePt
  }

  if (props.spaceAfterPt !== undefined) {
    out.spaceAfterPt = props.spaceAfterPt
  }

  if (props.lineHeight !== undefined) {
    out.lineHeight = props.lineHeight
  }

  if (props.indentLeftPt !== undefined) {
    out.indentLeftPt = props.indentLeftPt
  }

  if (props.firstLinePt !== undefined) {
    out.firstLinePt = props.firstLinePt
  }

  if (props.shading) {
    out.shading = props.shading
  }

  if (props.list) {
    out.list = true
  }

  return out
}

function docxRuns(container: Element, ctx: DocxContext, baseRun: OfficeRunStyle): OfficeTextRun[] {
  const runs: OfficeTextRun[] = []

  const visit = (element: Element) => {
    for (const child of childElements(element)) {
      switch (child.localName) {
        case 'r':
          runs.push(...docxRun(child, ctx, baseRun))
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

function docxRun(run: Element, ctx: DocxContext, baseRun: OfficeRunStyle): OfficeTextRun[] {
  const style: OfficeRunStyle = { ...baseRun, ...docxRunProps(childElements(run, 'rPr')[0], ctx.styles.themeFonts) }
  const out: OfficeTextRun[] = []
  let text = ''

  const flush = () => {
    if (text) {
      out.push({ ...style, text })
      text = ''
    }
  }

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
      case 'drawing':
      case 'pict': {
        const image = docxDrawingImage(child, ctx)

        if (image) {
          flush()
          out.push({ image, text: '' })
        }

        break
      }
      default:
        break
    }
  }

  flush()

  return out
}

function docxDrawingImage(element: Element, ctx: DocxContext): OfficeImage | undefined {
  const target = attr(allElements(element, 'blip')[0], 'embed')
  const media = target ? ctx.media(target) : null

  if (!media) {
    return undefined
  }

  const extent = allElements(element, 'extent')[0]
  const widthEmu = Number(attr(extent, 'cx'))
  const heightEmu = Number(attr(extent, 'cy'))
  const docPr = allElements(element, 'docPr')[0]
  const alt = attr(docPr, 'descr') || attr(docPr, 'name') || undefined
  const image: OfficeImage = { src: media.src, ...(alt ? { alt } : {}) }

  if (Number.isFinite(widthEmu) && widthEmu > 0) {
    image.widthPx = Math.round(widthEmu / EMU_PER_PX)
  }

  if (Number.isFinite(heightEmu) && heightEmu > 0) {
    image.heightPx = Math.round(heightEmu / EMU_PER_PX)
  }

  return image
}

function docxMediaLoader(
  files: Record<string, Uint8Array>,
  relationships: Map<string, string>
): (relationshipId: string) => { src: string } | null {
  let budget = MAX_OFFICE_MEDIA_BYTES
  const cache = new Map<string, { src: string } | null>()

  return relationshipId => {
    if (cache.has(relationshipId)) {
      return cache.get(relationshipId) ?? null
    }

    let result: { src: string } | null = null
    const target = relationships.get(relationshipId)

    if (target) {
      const name = target.startsWith('word/') ? target : `word/${target.replace(/^\.?\//, '')}`
      const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
      const mime = IMAGE_MIME[ext]
      const entry = files[name]

      if (entry && mime && entry.byteLength <= budget) {
        budget -= entry.byteLength
        result = { src: `data:${mime};base64,${bytesToBase64(entry)}` }
      }
    }

    cache.set(relationshipId, result)

    return result
  }
}

function docxPageGeometry(body: Element): OfficePageGeometry {
  const sect = allElements(body, 'sectPr').at(-1)
  const pgSz = childElements(sect, 'pgSz')[0]
  const pgMar = childElements(sect, 'pgMar')[0]
  const width = twipsToPt(attr(pgSz, 'w')) ?? DEFAULT_PAGE.widthPt
  const height = twipsToPt(attr(pgSz, 'h')) ?? DEFAULT_PAGE.heightPt
  const margin = (name: string, fallback: number) => twipsToPt(attr(pgMar, name)) ?? fallback

  return {
    heightPt: height,
    marginBottomPt: margin('bottom', DEFAULT_PAGE.marginBottomPt),
    marginLeftPt: margin('left', DEFAULT_PAGE.marginLeftPt),
    marginRightPt: margin('right', DEFAULT_PAGE.marginRightPt),
    marginTopPt: margin('top', DEFAULT_PAGE.marginTopPt),
    widthPt: width
  }
}

function docxTablePadding(mar: Element | undefined): OfficeTablePadding | undefined {
  if (!mar) {
    return undefined
  }

  const side = (...names: string[]) => {
    for (const name of names) {
      const value = twipsToPt(attr(childElements(mar, name)[0], 'w') || attr(childElements(mar, name)[0], 'width'))

      if (value !== undefined) {
        return value
      }
    }

    return undefined
  }

  const top = side('top')
  const bottom = side('bottom')
  const left = side('left', 'start')
  const right = side('right', 'end')

  if (top === undefined && bottom === undefined && left === undefined && right === undefined) {
    return undefined
  }

  const fallback = DEFAULT_CELL_PADDING

  return {
    bottomPt: bottom ?? fallback.bottomPt,
    leftPt: left ?? fallback.leftPt,
    rightPt: right ?? fallback.rightPt,
    topPt: top ?? fallback.topPt
  }
}

function docxTableBordered(tblPr: Element | undefined): boolean {
  if (!tblPr) {
    return false
  }

  const borders = childElements(tblPr, 'tblBorders')[0]

  if (borders) {
    return childElements(borders).some(side => {
      const value = attr(side, 'val').toLowerCase()

      return value !== '' && value !== 'nil' && value !== 'none'
    })
  }

  return Boolean(attr(tblPr, 'tblStyle'))
}

function docxTable(table: Element, ctx: DocxContext): OfficeTableBlock {
  const tblPr = childElements(table, 'tblPr')[0]
  const grid = childElements(table, 'tblGrid')[0]
  const columnWidthsPt = childElements(grid, 'gridCol')
    .map(col => twipsToPt(attr(col, 'w')))
    .filter((width): width is number => width !== undefined)
  const padding = docxTablePadding(childElements(tblPr, 'tblCellMar')[0])
  const align = officeAlign(attr(childElements(tblPr, 'jc')[0], 'val'))
  const rows: OfficeTableCell[][] = []
  const mergeOrigins = new Map<number, OfficeTableCell>()

  for (const rowElement of childElements(table, 'tr')) {
    rows.push(docxTableRow(rowElement, ctx, mergeOrigins))
  }

  const block: OfficeTableBlock = { kind: 'table', rows }

  if (docxTableBordered(tblPr)) {
    block.bordered = true
  }

  if (columnWidthsPt.length > 0) {
    block.columnWidthsPt = columnWidthsPt
  }

  if (padding) {
    block.padding = padding
  }

  if (align) {
    block.align = align
  }

  return block
}

function docxTableRow(
  rowElement: Element,
  ctx: DocxContext,
  mergeOrigins: Map<number, OfficeTableCell>
): OfficeTableCell[] {
  const cells: OfficeTableCell[] = []
  let column = 0

  for (const cellElement of childElements(rowElement, 'tc')) {
    const tcPr = childElements(cellElement, 'tcPr')[0]
    const span = Math.max(1, Number(attr(childElements(tcPr, 'gridSpan')[0], 'val')) || 1)
    const vMerge = childElements(tcPr, 'vMerge')[0]

    if (vMerge && attr(vMerge, 'val') !== 'restart') {
      const origin = mergeOrigins.get(column)

      if (origin) {
        origin.rowSpan = (origin.rowSpan ?? 1) + 1
      }

      column += span

      continue
    }

    const cell = docxTableCell(cellElement, ctx, span)

    if (vMerge) {
      mergeOrigins.set(column, cell)
    } else {
      mergeOrigins.delete(column)
    }

    cells.push(cell)
    column += span
  }

  return cells
}

function docxTableCell(cell: Element, ctx: DocxContext, colSpan: number): OfficeTableCell {
  const tcPr = childElements(cell, 'tcPr')[0]
  const shading = hexColor(attr(childElements(tcPr, 'shd')[0], 'fill'))
  const padding = docxTablePadding(childElements(tcPr, 'tcMar')[0])
  const runs: OfficeTextRun[] = []
  let align: OfficeAlign | undefined

  for (const paragraph of childElements(cell, 'p')) {
    const block = docxParagraph(paragraph, ctx)

    if (!block) {
      continue
    }

    if (runs.length > 0) {
      runs.push({ text: '\n' })
    }

    runs.push(...block.runs)
    align = align ?? block.align
  }

  const text = runs
    .map(run => run.text)
    .join('')
    .replace(/\n+$/, '')

  return {
    ...(align ? { align } : {}),
    ...(colSpan > 1 ? { colSpan } : {}),
    ...(padding ? { padding } : {}),
    runs,
    ...(shading ? { shading } : {}),
    text
  }
}

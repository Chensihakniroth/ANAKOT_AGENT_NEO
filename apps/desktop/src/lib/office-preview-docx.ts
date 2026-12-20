import { OfficePreviewError } from './office-preview'
import type {
  DocxBlock,
  DocxPreviewModel,
  DocxSectionBand,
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
  borderBottom?: string
  borderTop?: string
  firstLinePt?: number
  ilvl?: number
  indentLeftPt?: number
  lineHeight?: number
  list?: boolean
  numId?: string
  pageBreakBefore?: boolean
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

interface DocxNumberingLevel {
  lvlText: string
  numFmt: string
  start: number
}

/** `word/numbering.xml` flattened to `numId:ilvl` definitions plus live counters. */
interface DocxNumbering {
  counters: Map<string, number[]>
  levels: Map<string, DocxNumberingLevel>
}

interface DocxContext {
  media: (relationshipId: string) => { src: string } | null
  numbering: DocxNumbering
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

  docxParagraphBorders(pPr, props)
  docxParagraphNumberingProps(pPr, props)

  if (childElements(pPr, 'pageBreakBefore').length > 0) {
    props.pageBreakBefore = true
  }

  return props
}

function docxParagraphBorders(pPr: Element, props: DocxParagraphProps): void {
  const borders = childElements(pPr, 'pBdr')[0]
  const border = (edge: 'bottom' | 'top'): string | undefined => {
    const element = childElements(borders, edge)[0]
    const value = attr(element, 'val')

    if (!element || !value || value === 'nil' || value === 'none') {
      return undefined
    }

    const size = Number(attr(element, 'sz'))
    const color = hexColor(attr(element, 'color')) ?? '#000000'
    const width = Number.isFinite(size) && size > 0 ? size / 8 : 0.75

    return `${width}pt solid ${color}`
  }
  const top = border('top')
  const bottom = border('bottom')

  if (top) {
    props.borderTop = top
  }

  if (bottom) {
    props.borderBottom = bottom
  }
}

function docxParagraphNumberingProps(pPr: Element, props: DocxParagraphProps): void {
  const numPr = childElements(pPr, 'numPr')[0]

  if (!numPr) {
    return
  }

  props.list = true
  const numId = attr(childElements(numPr, 'numId')[0], 'val')

  if (numId) {
    props.numId = numId
  }

  const level = Number.parseInt(attr(childElements(numPr, 'ilvl')[0], 'val'), 10)

  if (Number.isFinite(level)) {
    props.ilvl = level
  }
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
      name === 'word/numbering.xml' ||
      name.startsWith('word/media/') ||
      name.startsWith('word/header') ||
      name.startsWith('word/footer')
  )
  const documentXml = decodeEntry(files, 'word/document.xml')

  if (!documentXml) {
    throw new OfficePreviewError('No Word document body was found in this file')
  }

  const styles = docxStyles(decodeEntry(files, 'word/styles.xml'), decodeEntry(files, 'word/theme/theme1.xml'))
  const relationships = parseRelationships(decodeEntry(files, 'word/_rels/document.xml.rels'), 'relationships')
  const ctx: DocxContext = {
    media: docxMediaLoader(files, relationships),
    numbering: docxNumbering(decodeEntry(files, 'word/numbering.xml')),
    styles
  }
  const doc = parseXml(documentXml, 'document')
  const body = doc.documentElement ? childElements(doc.documentElement, 'body')[0] : undefined

  if (!body) {
    return { blocks: [], kind: 'docx', truncated: false }
  }

  const { blocks, truncated } = docxBody(body, ctx)
  const bands = docxBands(body, ctx, files, relationships)

  return {
    blocks,
    defaultColor: styles.defaultRun.color,
    defaultFont: styles.defaultRun.font,
    defaultSizePt: styles.defaultRun.sizePt,
    ...(bands.footer ? { footer: bands.footer } : {}),
    ...(bands.header ? { header: bands.header } : {}),
    kind: 'docx',
    page: docxPageGeometry(body),
    truncated
  }
}

/** The running header/footer of the last section, in Word's own block model. */
function docxBands(
  body: Element,
  ctx: DocxContext,
  files: Record<string, Uint8Array>,
  relationships: Map<string, string>
): { footer?: DocxSectionBand; header?: DocxSectionBand } {
  const section = allElements(body, 'sectPr').at(-1)

  const band = (kind: 'footer' | 'header'): DocxSectionBand | undefined => {
    const reference = childElements(section, `${kind}Reference`)
      .map(element => ({ id: attr(element, 'id'), type: attr(element, 'type') || 'default' }))
      .find(entry => entry.type === 'default' && entry.id)

    const target = reference?.id ? relationships.get(reference.id) : undefined

    if (!target) {
      return undefined
    }

    const name = target.startsWith('word/') ? target : `word/${target.replace(/^\.?\//, '')}`
    const xml = decodeEntry(files, name)

    if (!xml) {
      return undefined
    }

    // Numbering counters are document-wide; a band starts its own sequence.
    const bandCtx: DocxContext = { ...ctx, numbering: { counters: new Map(), levels: ctx.numbering.levels } }
    const bandDoc = parseXml(xml, kind)
    const root = bandDoc.documentElement
    const blocks: DocxBlock[] = []

    for (const child of childElements(root)) {
      if (child.localName === 'p') {
        const block = docxParagraph(child, bandCtx)

        if (block) {
          blocks.push(block)
        }
      } else if (child.localName === 'tbl') {
        blocks.push(docxTable(child, bandCtx))
      }
    }

    return blocks.length > 0 ? { blocks } : undefined
  }

  return { footer: band('footer'), header: band('header') }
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
  const own = docxParagraphProps(pPr)
  const merged: DocxParagraphProps = { ...ctx.styles.defaultParagraph, ...style?.p, ...own }
  const baseRun: OfficeRunStyle = { ...ctx.styles.defaultRun, ...style?.r }
  const runs = docxRuns(element, ctx, baseRun)

  const block: OfficeParagraphBlock = { kind: 'paragraph', ...docxParagraphBlockProps(merged), runs }
  const level = style?.level ?? headingLevel(styleId)

  if (level) {
    block.level = level
  }

  if (merged.numId) {
    const marker = numberingMarker(ctx.numbering, merged.numId, merged.ilvl ?? 0)

    if (marker !== undefined) {
      block.listMarker = marker
    }
  }

  // Word records where its last layout broke pages; honouring those keeps the
  // preview's pagination close to the document's own.
  const breaksBefore = own.pageBreakBefore === true || allElements(element, 'lastRenderedPageBreak').length > 0

  if (breaksBefore) {
    block.pageBreakBefore = true
  }

  if (allElements(element, 'br').some(br => attr(br, 'type') === 'page')) {
    block.pageBreakAfter = true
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

  if (props.borderTop) {
    out.borderTop = props.borderTop
  }

  if (props.borderBottom) {
    out.borderBottom = props.borderBottom
  }

  return out
}

function romanNumeral(value: number): string {
  const table: [number, string][] = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i']
  ]
  let rest = Math.max(1, Math.floor(value))
  let text = ''

  for (const [amount, numeral] of table) {
    while (rest >= amount) {
      text += numeral
      rest -= amount
    }
  }

  return text
}

function listCounterText(value: number, format: string): string {
  switch (format) {
    case 'lowerLetter':
      return String.fromCharCode(97 + (Math.max(0, value - 1) % 26))
    case 'lowerRoman':
      return romanNumeral(value)
    case 'upperLetter':
      return String.fromCharCode(65 + (Math.max(0, value - 1) % 26))
    case 'upperRoman':
      return romanNumeral(value).toUpperCase()
    case 'decimalZero':
      return String(value).padStart(2, '0')
    default:
      return String(value)
  }
}

/** Word's own marker for one numbered/bulleted paragraph, advancing its counters. */
function numberingMarker(numbering: DocxNumbering, numId: string, ilvl: number): string | undefined {
  const index = Math.min(Math.max(ilvl, 0), 8)
  const level = numbering.levels.get(`${numId}:${index}`) ?? numbering.levels.get(`${numId}:0`)

  if (!level) {
    return undefined
  }

  const counters = numbering.counters.get(numId) ?? []
  counters[index] = (counters[index] ?? level.start - 1) + 1

  for (let deeper = index + 1; deeper < 9; deeper += 1) {
    counters[deeper] = 0
  }

  numbering.counters.set(numId, counters)

  if (level.numFmt === 'bullet' || level.numFmt === 'none') {
    // Wingdings/Symbol bullets arrive as private-use code points (U+F0B7 …);
    // draw the plain bullet the reader expects instead of a tofu box.
    return (level.lvlText || '•').replace(/[\uF000-\uF0FF]/g, '•')
  }

  return level.lvlText.replace(/%([1-9])/g, (_match, digit: string) =>
    listCounterText(counters[Number(digit) - 1] ?? 1, level.numFmt)
  )
}

function docxNumbering(xml: string | null): DocxNumbering {
  const numbering: DocxNumbering = { counters: new Map(), levels: new Map() }

  if (!xml) {
    return numbering
  }

  const doc = parseXml(xml, 'numbering')
  const abstracts = new Map<string, Map<number, DocxNumberingLevel>>()

  for (const abstract of allElements(doc, 'abstractNum')) {
    const id = attr(abstract, 'abstractNumId')

    if (!id) {
      continue
    }

    const levels = new Map<number, DocxNumberingLevel>()

    for (const lvl of childElements(abstract, 'lvl')) {
      const index = Number.parseInt(attr(lvl, 'ilvl'), 10)

      if (!Number.isFinite(index)) {
        continue
      }

      const start = Number.parseInt(attr(childElements(lvl, 'start')[0], 'val'), 10)

      levels.set(index, {
        lvlText: attr(childElements(lvl, 'lvlText')[0], 'val') ?? '',
        numFmt: attr(childElements(lvl, 'numFmt')[0], 'val') || 'decimal',
        start: Number.isFinite(start) ? start : 1
      })
    }

    abstracts.set(id, levels)
  }

  for (const num of allElements(doc, 'num')) {
    const numId = attr(num, 'numId')
    const abstractId = attr(childElements(num, 'abstractNumId')[0], 'val')
    const levels = abstractId ? abstracts.get(abstractId) : undefined

    if (!numId || !levels) {
      continue
    }

    for (const [index, level] of levels) {
      numbering.levels.set(`${numId}:${index}`, level)
    }
  }

  return numbering
}

interface DocxFieldState {
  inResult: boolean
  instruction: string
  kind: 'page' | 'totalPages' | undefined
}

function fieldKind(instruction: string): 'page' | 'totalPages' | undefined {
  if (/NUMPAGES/i.test(instruction)) {
    return 'totalPages'
  }

  return /PAGE/i.test(instruction) ? 'page' : undefined
}

function docxRuns(container: Element, ctx: DocxContext, baseRun: OfficeRunStyle): OfficeTextRun[] {
  const runs: OfficeTextRun[] = []
  const field: DocxFieldState = { inResult: false, instruction: '', kind: undefined }

  const visit = (element: Element) => {
    for (const child of childElements(element)) {
      switch (child.localName) {
        case 'r':
          runs.push(...docxRun(child, ctx, baseRun, field))
          break
        case 'fldSimple': {
          // A simple field wraps its cached result; swap it for the live value.
          const kind = fieldKind(attr(child, 'instr') ?? '')

          for (const nested of childElements(child, 'r')) {
            runs.push(...docxRun(nested, ctx, baseRun, field, kind))
          }

          break
        }
        case 'hyperlink':
        case 'ins':
        case 'smartTag':
        case 'sdt':
        case 'sdtContent':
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

interface DocxRunOutput {
  emittedField: boolean
  out: OfficeTextRun[]
  text: string
}

function flushDocxRunText(state: DocxRunOutput, style: OfficeRunStyle): void {
  if (state.text) {
    state.out.push({ ...style, text: state.text })
    state.text = ''
  }
}

function docxFieldMarker(child: Element, field: DocxFieldState | undefined): void {
  if (!field) {
    return
  }

  const type = attr(child, 'fldCharType')

  if (type === 'begin') {
    field.instruction = ''
    field.kind = undefined
    field.inResult = false
  } else if (type === 'separate') {
    field.inResult = true
    field.kind = fieldKind(field.instruction)
  } else if (type === 'end') {
    field.instruction = ''
    field.kind = undefined
    field.inResult = false
  }
}

function docxFieldText(
  child: Element,
  field: DocxFieldState | undefined,
  state: DocxRunOutput,
  style: OfficeRunStyle
): void {
  if (child.localName === 'instrText') {
    if (field) {
      field.instruction += child.textContent ?? ''
    }

    return
  }

  if (field?.inResult && field.kind) {
    if (!state.emittedField) {
      flushDocxRunText(state, style)
      state.out.push({ ...style, field: field.kind, text: '' })
      state.emittedField = true
    }

    return
  }

  state.text += child.textContent ?? ''
}

function docxRunOtherChild(child: Element, ctx: DocxContext, state: DocxRunOutput, style: OfficeRunStyle): void {
  switch (child.localName) {
    case 'tab':
      state.text += '\t'
      break
    case 'br':
    case 'cr':
      // A page break ends the page rather than adding a line inside it.
      if (attr(child, 'type') !== 'page') {
        state.text += '\n'
      }
      break
    case 'noBreakHyphen':
      state.text += '-'
      break
    case 'drawing':
    case 'pict': {
      const image = docxDrawingImage(child, ctx)

      if (image) {
        flushDocxRunText(state, style)
        state.out.push({ image, text: '' })
      }

      break
    }
    default:
      break
  }
}

function docxRun(
  run: Element,
  ctx: DocxContext,
  baseRun: OfficeRunStyle,
  field?: DocxFieldState,
  forced?: 'page' | 'totalPages'
): OfficeTextRun[] {
  const style: OfficeRunStyle = { ...baseRun, ...docxRunProps(childElements(run, 'rPr')[0], ctx.styles.themeFonts) }

  if (forced) {
    return [{ ...style, field: forced, text: '' }]
  }

  const state: DocxRunOutput = { emittedField: false, out: [], text: '' }

  for (const child of childElements(run)) {
    if (child.localName === 'fldChar') {
      docxFieldMarker(child, field)
    } else if (child.localName === 't' || child.localName === 'instrText') {
      docxFieldText(child, field, state, style)
    } else {
      docxRunOtherChild(child, ctx, state, style)
    }
  }

  flushDocxRunText(state, style)

  return state.out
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
    footerDistancePt: margin('footer', 36),
    heightPt: height,
    headerDistancePt: margin('header', 36),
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

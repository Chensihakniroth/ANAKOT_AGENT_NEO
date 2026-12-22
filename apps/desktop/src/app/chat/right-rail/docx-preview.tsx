import {
  createContext,
  type CSSProperties,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from 'react'

import { useI18n } from '@/i18n'
import { type BlockMetric, type PageEntry, pageEntryHeight, paginateBlocks } from '@/lib/docx-pagination'
import { openExternalLink } from '@/lib/external-link'
import type {
  DocxBlock,
  DocxPreviewModel,
  DocxSectionBand,
  OfficePageGeometry,
  OfficeParagraphBlock,
  OfficeTableBlock,
  OfficeTextRun
} from '@/lib/office-preview'

import { PreviewZoomContext } from './preview-find'

const FONT_FALLBACK = 'Calibri, Carlito, "Segoe UI", Arial, sans-serif'
const DEFAULT_PAGE: OfficePageGeometry = {
  heightPt: 842,
  marginBottomPt: 72,
  marginLeftPt: 72,
  marginRightPt: 72,
  marginTopPt: 72,
  widthPt: 595
}
/** Word's unit (pt) to CSS pixels; page boxes and type sizes both use it. */
const PT_TO_PX = 96 / 72
const PAGE_GAP_PX = 16
const MIN_PAGE_SCALE = 0.3
/** Word's own hyperlink blue, used when the run carries no colour of its own. */
const LINK_COLOR = '#0563c1'
/** Zoom steps on top of fit-to-width: 1 is the whole page visible. */
const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2]
const ZOOM_DEFAULT_INDEX = 1

/** Keep a zoom step inside the ladder. */
function clampZoom(index: number): number {
  return Math.min(ZOOM_STEPS.length - 1, Math.max(0, index))
}

/** What page a block is being drawn on, so page-number fields can read live values. */
const PageContext = createContext({ page: 1, total: 1 })

function fontStack(font: string | undefined): string {
  return font ? `"${font}", ${FONT_FALLBACK}` : FONT_FALLBACK
}

export function OfficeEmpty({ title }: { title: string }) {
  return (
    <div className="grid h-full place-items-center px-8 py-10 text-center text-xs text-muted-foreground">{title}</div>
  )
}

function Runs({ runs }: { runs: OfficeTextRun[] }) {
  return (
    <>
      {runs.map((run, index) => (
        <Run key={index} run={run} />
      ))}
    </>
  )
}

function Run({ run }: { run: OfficeTextRun }) {
  const { page, total } = useContext(PageContext)

  if (run.field) {
    return <span>{run.field === 'page' ? page : total}</span>
  }

  if (run.image) {
    const image: CSSProperties = {
      display: 'inline-block',
      maxWidth: '100%',
      ...(run.image.widthPx
        ? { height: 'auto', width: run.image.widthPx }
        : run.image.heightPx
          ? { height: run.image.heightPx, width: 'auto' }
          : { height: 'auto', width: 'auto' })
    }

    return <img alt={run.image.alt ?? ''} draggable={false} src={run.image.src} style={image} />
  }

  const style: CSSProperties = {
    ...(run.highlight ? { backgroundColor: run.highlight } : {}),
    ...(run.color ? { color: run.color } : run.link ? { color: LINK_COLOR } : {}),
    ...(run.font ? { fontFamily: fontStack(run.font) } : {}),
    ...(run.sizePt ? { fontSize: `${run.sizePt}pt` } : {}),
    ...(run.vertAlign === 'super' ? { verticalAlign: 'super' } : {}),
    ...(run.vertAlign === 'sub' ? { verticalAlign: 'sub' } : {})
  }

  let node: ReactNode = run.text

  if (run.strike) {
    node = <s>{node}</s>
  }

  if (run.underline) {
    node = <u>{node}</u>
  }

  if (run.italic) {
    node = <em>{node}</em>
  }

  if (run.bold) {
    node = <strong className="font-semibold">{node}</strong>
  }

  const link = run.link

  if (link) {
    return (
      <span style={style}>
        <a
          className="cursor-pointer underline decoration-current/70 underline-offset-2"
          href={link}
          onClick={event => {
            event.preventDefault()
            event.stopPropagation()
            openExternalLink(link)
          }}
          rel="noreferrer"
        >
          {node}
        </a>
      </span>
    )
  }

  return <span style={style}>{node}</span>
}

/** Word paragraph properties as CSS: spacing, alignment, indents — the layout users recognise. */
function paragraphStyle(block: OfficeParagraphBlock): CSSProperties {
  return {
    ...(block.align ? { textAlign: block.align } : {}),
    ...(block.spaceBeforePt !== undefined ? { marginTop: `${block.spaceBeforePt}pt` } : {}),
    ...(block.spaceAfterPt !== undefined ? { marginBottom: `${block.spaceAfterPt}pt` } : {}),
    ...(block.lineHeight ? { lineHeight: block.lineHeight } : {}),
    ...(block.indentLeftPt !== undefined ? { paddingLeft: `${block.indentLeftPt}pt` } : {}),
    ...(block.firstLinePt && !block.list ? { textIndent: `${block.firstLinePt}pt` } : {}),
    ...(block.shading ? { backgroundColor: block.shading } : {}),
    ...(block.borderTop ? { borderTop: block.borderTop } : {}),
    ...(block.borderBottom ? { borderBottom: block.borderBottom } : {}),
    overflowWrap: 'break-word',
    whiteSpace: 'pre-wrap'
  }
}

/** Runs split at Word tab characters so each piece can land on the paragraph's tab stop. */
function splitRunsOnTabs(runs: OfficeTextRun[]): OfficeTextRun[][] {
  const segments: OfficeTextRun[][] = [[]]

  for (const run of runs) {
    const current = segments.at(-1)

    if (!current) {
      break
    }

    if (!run.text.includes('\t') || run.image || run.field) {
      current.push(run)
      continue
    }

    run.text.split('\t').forEach((part, index) => {
      if (index > 0) {
        segments.push([])
      }

      if (part) {
        segments.at(-1)?.push({ ...run, text: part })
      }
    })
  }

  return segments
}

/**
 * A paragraph with custom tab stops (`w:tabs`) — how Word lays out running
 * headers, footers and "title ... page" lines. Each tab moves to the next stop,
 * and the text that follows is aligned the way that stop asks.
 */
function DocxTabbedParagraph({ block }: { block: OfficeParagraphBlock }) {
  const stops = block.tabStops ?? []
  const segments = splitRunsOnTabs(block.runs)
  const style = paragraphStyle({ ...block, firstLinePt: undefined })

  return (
    <div style={style}>
      <div style={{ display: 'flex' }}>
        {segments.map((runs, index) => {
          const stop = index === 0 ? undefined : stops[index - 1]
          const previousStop = index < 2 ? 0 : (stops[index - 2]?.positionPt ?? 0)
          const last = index === segments.length - 1
          const width = stop ? Math.max(0, stop.positionPt - previousStop) : 0
          const sizing: CSSProperties = !stop
            ? { flex: '0 0 auto' }
            : last
              ? { flex: '1 1 auto' }
              : { flex: `0 0 ${width}pt` }

          return (
            <span
              key={index}
              style={{
                ...sizing,
                minWidth: 0,
                ...(stop ? { textAlign: stop.align } : {}),
                whiteSpace: 'pre-wrap'
              }}
            >
              <Runs runs={runs} />
            </span>
          )
        })}
      </div>
    </div>
  )
}

/** A bulleted/numbered paragraph: the marker Word would draw, hung outside the text. */
function DocxListParagraph({ block }: { block: OfficeParagraphBlock }) {
  const indent = block.indentLeftPt ?? 18
  const hanging = block.firstLinePt && block.firstLinePt < 0 ? -block.firstLinePt : 18
  const style = paragraphStyle({ ...block, firstLinePt: undefined, indentLeftPt: undefined })
  const marker = block.listMarker ?? '•'

  return (
    <div style={style}>
      <div style={{ display: 'flex', marginLeft: `${Math.max(0, indent - hanging)}pt` }}>
        <span aria-hidden style={{ flex: '0 0 auto', width: `${hanging}pt` }}>
          {marker}
        </span>
        <div style={{ flex: '1 1 auto', minWidth: 0 }}>
          <Runs runs={block.runs} />
        </div>
      </div>
    </div>
  )
}

function DocxParagraph({ block }: { block: OfficeParagraphBlock }) {
  if (block.list) {
    return <DocxListParagraph block={block} />
  }

  if (block.tabStops?.length && block.runs.some(run => run.text.includes('\t'))) {
    return <DocxTabbedParagraph block={block} />
  }

  const style = paragraphStyle(block)

  if (block.level) {
    const Heading = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'

    return (
      <Heading className="m-0 font-normal" style={style}>
        <Runs runs={block.runs} />
      </Heading>
    )
  }

  return (
    <p className="m-0" style={style}>
      <Runs runs={block.runs} />
    </p>
  )
}

function DocxTable({ block, from = 0, to }: { block: OfficeTableBlock; from?: number; to?: number }) {
  const padding = block.padding
  const bordered = block.bordered ? '1px solid #20221F' : undefined
  const end = to ?? block.rows.length
  // A continuation of a table that broke across pages repeats Word's header rows.
  const headerRows = from > 0 ? Math.min(block.headerRows ?? 0, from) : 0
  const rowIndexes: number[] = []

  for (let row = 0; row < headerRows; row += 1) {
    rowIndexes.push(row)
  }

  for (let row = from; row < end; row += 1) {
    rowIndexes.push(row)
  }

  return (
    <table
      className="text-left"
      style={{
        borderCollapse: 'collapse',
        ...(block.align === 'center' ? { marginLeft: 'auto', marginRight: 'auto' } : {}),
        tableLayout: block.columnWidthsPt?.length ? 'fixed' : 'auto',
        ...(block.columnWidthsPt?.length ? {} : { width: '100%' })
      }}
    >
      {block.columnWidthsPt?.length ? (
        <colgroup>
          {block.columnWidthsPt.map((width, index) => (
            <col key={index} style={{ width: `${width}pt` }} />
          ))}
        </colgroup>
      ) : null}
      <tbody>
        {rowIndexes.map(rowIndex => (
          <tr key={rowIndex}>
            {(block.rows[rowIndex] ?? []).map((cell, cellIndex) => {
              const cellPadding = cell.padding ?? padding

              return (
                <td
                  colSpan={cell.colSpan}
                  key={cellIndex}
                  rowSpan={cell.rowSpan}
                  style={{
                    border: bordered,
                    ...(cell.borderBottom ? { borderBottom: cell.borderBottom } : {}),
                    ...(cell.borderLeft ? { borderLeft: cell.borderLeft } : {}),
                    ...(cell.borderRight ? { borderRight: cell.borderRight } : {}),
                    ...(cell.borderTop ? { borderTop: cell.borderTop } : {}),
                    ...(cell.shading ? { backgroundColor: cell.shading } : {}),
                    ...(cellPadding
                      ? {
                          paddingBottom: `${cellPadding.bottomPt}pt`,
                          paddingLeft: `${cellPadding.leftPt}pt`,
                          paddingRight: `${cellPadding.rightPt}pt`,
                          paddingTop: `${cellPadding.topPt}pt`
                        }
                      : { padding: '0 5.4pt' }),
                    ...(cell.align ? { textAlign: cell.align } : {}),
                    verticalAlign: cell.verticalAlign ?? 'top'
                  }}
                >
                  {cell.blocks?.length ? (
                    cell.blocks.map((nestedBlock, nestedIndex) => <div key={nestedIndex}>{blockNode(nestedBlock)}</div>)
                  ) : (
                    <Runs runs={cell.runs} />
                  )}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function blockNode(block: DocxBlock): ReactNode {
  return block.kind === 'table' ? <DocxTable block={block} /> : <DocxParagraph block={block} />
}

/** Where a paragraph's line boxes sit inside its block, measured in CSS pixels. */
interface ParagraphLines {
  bottom: number
  count: number
  height: number
  pitch: number
  top: number
}

const LINE_HEIGHT_CACHE = new Map<string, number>()

/** The height `line-height: normal` gives a font — the single-line height Word multiplies. */
function probeLineHeight(style: CSSStyleDeclaration): number {
  const key = `${style.fontFamily}|${style.fontSize}|${style.fontStyle}|${style.fontWeight}`
  const cached = LINE_HEIGHT_CACHE.get(key)

  if (cached !== undefined) {
    return cached
  }

  const probe = document.createElement('div')
  probe.textContent = 'x'
  probe.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;white-space:pre'
  probe.style.fontFamily = style.fontFamily
  probe.style.fontSize = style.fontSize
  probe.style.fontStyle = style.fontStyle
  probe.style.fontWeight = style.fontWeight
  probe.style.lineHeight = 'normal'
  document.body.appendChild(probe)
  const height = probe.getBoundingClientRect().height
  probe.remove()
  LINE_HEIGHT_CACHE.set(key, height)

  return height
}

/**
 * A paragraph's lines as CSS pixels under a uniform line pitch. Returns nothing
 * when the block is not a plain text paragraph (an inline image, mixed sizes), so
 * the block is never sliced through content it cannot predict.
 */
function measureParagraphLines(wrapper: HTMLElement): ParagraphLines | undefined {
  const paragraph = wrapper.firstElementChild as HTMLElement | null

  if (!paragraph) {
    return undefined
  }

  const style = getComputedStyle(paragraph)
  const top = Number.parseFloat(style.marginTop) || 0
  const bottom = Number.parseFloat(style.marginBottom) || 0
  const height = wrapper.getBoundingClientRect().height
  const content = height - top - bottom

  if (!(content > 0)) {
    return undefined
  }

  let pitch = Number.parseFloat(style.lineHeight)

  if (!(pitch > 0)) {
    pitch = probeLineHeight(style)
  }

  if (!(pitch > 0)) {
    return undefined
  }

  const count = Math.round(content / pitch)

  if (count < 2 || Math.abs(content - count * pitch) > 1.5) {
    return undefined
  }

  return { bottom, count, height, pitch, top }
}

/** The lines `from`..`to` of a paragraph that broke across two pages. */
function DocxParagraphSlice({
  block,
  from,
  lines,
  to
}: {
  block: OfficeParagraphBlock
  from: number
  lines: ParagraphLines
  to: number
}) {
  // The first slice keeps the paragraph's own space before; the last keeps its space after.
  const clipTop = from === 0 ? 0 : lines.top + from * lines.pitch
  const clipBottom = to >= lines.count ? lines.height : lines.top + to * lines.pitch

  return (
    <div style={{ height: Math.max(0, clipBottom - clipTop), overflow: 'hidden' }}>
      <div style={{ display: 'flow-root', marginTop: -clipTop }}>{blockNode(block)}</div>
    </div>
  )
}

/** One page sheet: its running band, the column of blocks that landed on it, its footer. */
function DocxPage({
  blocks,
  content,
  contentHeight,
  entries,
  footer,
  header,
  lines,
  page,
  sheet,
  total
}: {
  blocks: DocxBlock[]
  content: { footerDistance: number; headerDistance: number; height: number; left: number; top: number; width: number }
  contentHeight: number
  entries: PageEntry[]
  footer?: DocxSectionBand
  header?: DocxSectionBand
  lines: Record<number, ParagraphLines>
  page: number
  sheet: { height: number; width: number }
  total: number
}) {
  const pageContentHeight = Math.max(content.height, contentHeight)
  const pageHeight = sheet.height + pageContentHeight - content.height

  return (
    <PageContext.Provider value={{ page, total }}>
      <div
        className="relative mb-4 overflow-hidden bg-white text-black shadow-sm ring-1 ring-black/10 last:mb-0"
        data-docx-page={page}
        style={{ height: pageHeight, marginBottom: PAGE_GAP_PX, width: sheet.width }}
      >
        {header ? (
          <div style={{ left: content.left, position: 'absolute', top: content.headerDistance, width: content.width }}>
            {header.blocks.map((block, index) => (
              <div key={index}>{blockNode(block)}</div>
            ))}
          </div>
        ) : null}
        <div
          style={{
            height: pageContentHeight,
            left: content.left,
            overflow: 'hidden',
            position: 'absolute',
            top: content.top,
            width: content.width
          }}
        >
          {entries.map((entry, entryIndex) => {
            const block = blocks[typeof entry === 'number' ? entry : entry.block]
            const slice = typeof entry === 'number' ? undefined : entry
            const sliceLines = slice ? lines[slice.block] : undefined
            let node: ReactNode = block ? blockNode(block) : null

            if (slice && block?.kind === 'table') {
              node = <DocxTable block={block} from={slice.from} to={slice.to} />
            } else if (slice && block?.kind === 'paragraph' && sliceLines) {
              node = <DocxParagraphSlice block={block} from={slice.from} lines={sliceLines} to={slice.to} />
            }

            return (
              <div key={entryIndex} style={{ display: 'flow-root' }}>
                {node}
              </div>
            )
          })}
        </div>
        {footer ? (
          <div
            style={{
              bottom: content.footerDistance,
              left: content.left,
              position: 'absolute',
              width: content.width
            }}
          >
            {footer.blocks.map((block, index) => (
              <div key={index}>{blockNode(block)}</div>
            ))}
          </div>
        ) : null}
      </div>
    </PageContext.Provider>
  )
}

/**
 * Word documents as pages: the document's own page box, margins and running
 * header/footer, with its blocks laid out at that width and split into pages.
 */
export function DocxPreview({ model }: { model: DocxPreviewModel }) {
  const { t } = useI18n()

  if (model.blocks.length === 0) {
    return <OfficeEmpty title={t.preview.officeEmptyDocument} />
  }

  return <DocxPages model={model} />
}

function DocxPages({ model }: { model: DocxPreviewModel }) {
  const { t } = useI18n()
  const geometry = { ...DEFAULT_PAGE, ...model.page }
  const sheet = { height: geometry.heightPt * PT_TO_PX, width: geometry.widthPt * PT_TO_PX }
  const content = {
    footerDistance: (geometry.footerDistancePt ?? 36) * PT_TO_PX,
    headerDistance: (geometry.headerDistancePt ?? 36) * PT_TO_PX,
    height: sheet.height - (geometry.marginTopPt + geometry.marginBottomPt) * PT_TO_PX,
    left: geometry.marginLeftPt * PT_TO_PX,
    top: geometry.marginTopPt * PT_TO_PX,
    width: sheet.width - (geometry.marginLeftPt + geometry.marginRightPt) * PT_TO_PX
  }

  const scrollRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(MIN_PAGE_SCALE)
  const [zoomIndex, setZoomIndex] = useState(ZOOM_DEFAULT_INDEX)
  const [currentPage, setCurrentPage] = useState(1)
  const [pageText, setPageText] = useState<string | null>(null)
  const zoomBus = useContext(PreviewZoomContext)
  const scrollFrame = useRef<number | null>(null)
  const [layout, setLayout] = useState<{
    contentHeights: number[]
    lineMetrics: Record<number, ParagraphLines>
    model: DocxPreviewModel
    pages: PageEntry[][]
  }>()
  const pages = layout?.model === model ? layout.pages : undefined
  const contentHeights = layout?.model === model ? layout.contentHeights : undefined
  const lineMetrics = layout?.model === model ? layout.lineMetrics : undefined
  const pageStyle: CSSProperties = {
    color: model.defaultColor ?? '#000000',
    fontFamily: fontStack(model.defaultFont),
    fontSize: `${model.defaultSizePt ?? 11}pt`,
    // Single spacing: the font's own metrics, the way Word measures a line.
    lineHeight: 'normal'
  }

  // Fit the sheet into the pane; the document itself is always laid out at its
  // natural width, so its pagination never depends on the pane.
  useLayoutEffect(() => {
    const element = scrollRef.current

    if (!element) {
      return
    }

    const fit = () => setScale(Math.min(1, Math.max(MIN_PAGE_SCALE, (element.clientWidth - 24) / sheet.width)))

    fit()

    const observer = new ResizeObserver(fit)
    observer.observe(element)

    return () => observer.disconnect()
  }, [sheet.width])

  // ⌘+/⌘-/⌘0 from the preview host adjust the zoom this page view is showing.
  useEffect(
    () =>
      zoomBus?.subscribe(command =>
        setZoomIndex(index =>
          command === 'reset' ? ZOOM_DEFAULT_INDEX : clampZoom(index + (command === 'in' ? 1 : -1))
        )
      ),
    [zoomBus]
  )

  // Ctrl/Cmd + wheel zooms the document instead of the window.
  useEffect(() => {
    const element = scrollRef.current

    if (!element) {
      return undefined
    }

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) {
        return
      }

      event.preventDefault()
      setZoomIndex(index => clampZoom(index + (event.deltaY < 0 ? 1 : -1)))
    }

    element.addEventListener('wheel', onWheel, { passive: false })

    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(
    () => () => {
      if (scrollFrame.current !== null) {
        cancelAnimationFrame(scrollFrame.current)
      }
    },
    []
  )

  useEffect(() => {
    const surface = measureRef.current

    if (!surface) {
      return
    }

    const lineMetrics: Record<number, ParagraphLines> = {}
    const measured: BlockMetric[] = model.blocks.map((block, index) => {
      const element = surface.children[index] as HTMLElement | undefined
      const metric: BlockMetric = {
        breakAfter: block.kind === 'paragraph' ? block.pageBreakAfter : undefined,
        breakBefore: block.kind === 'paragraph' ? block.pageBreakBefore : undefined,
        height: element ? element.getBoundingClientRect().height : 0,
        keepWithNext: block.kind === 'paragraph' ? block.keepWithNext : undefined
      }

      if (block.kind === 'table' && element) {
        // Each row's own height lets a table taller than the page break between rows.
        const heights = [...element.querySelectorAll('tbody > tr')].map(row => row.getBoundingClientRect().height)

        if (heights.length > 1) {
          metric.parts = { headerParts: block.headerRows ?? 0, heights }
        }
      }

      if (block.kind === 'paragraph' && element && !block.level) {
        const lines = measureParagraphLines(element)

        if (lines) {
          lineMetrics[index] = lines

          // Word breaks a paragraph between lines, keeping at least two on each side.
          const heights = Array.from({ length: lines.count }, () => lines.pitch)
          heights[0] = (heights[0] ?? 0) + lines.top
          heights[lines.count - 1] = (heights[lines.count - 1] ?? 0) + lines.bottom
          metric.parts = { headerParts: 0, heights, minParts: 2 }
        }
      }

      return metric
    })

    const pages = paginateBlocks(measured, content.height)
    const contentHeights = pages.map(entries =>
      entries.reduce<number>(
        (height, entry) => height + pageEntryHeight(entry, measured[typeof entry === 'number' ? entry : entry.block]),
        0
      )
    )

    setLayout({ contentHeights, lineMetrics, model, pages })
  }, [content.height, model])

  const total = pages?.length ?? 1
  const zoom = ZOOM_STEPS[zoomIndex] ?? 1

  // Which page the pane is looking at: the last one whose top is above the
  // reading line, a third of the way down the pane.
  const trackPage = () => {
    const scroller = scrollRef.current

    if (!scroller) {
      return
    }

    const probe = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.35
    let found = 1

    for (const element of scroller.querySelectorAll<HTMLElement>('[data-docx-page]')) {
      if (element.getBoundingClientRect().top > probe) {
        break
      }

      found = Number(element.dataset.docxPage) || found
    }

    setCurrentPage(found)
  }

  const onScroll = () => {
    if (scrollFrame.current !== null) {
      return
    }

    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = null
      trackPage()
    })
  }

  const jumpToPage = (target: number) => {
    const element = scrollRef.current?.querySelector<HTMLElement>(`[data-docx-page="${target}"]`)
    element?.scrollIntoView?.({ block: 'start' })
    setCurrentPage(target)
  }

  const commitPage = () => {
    const typed = Number.parseInt(pageText ?? '', 10)

    setPageText(null)

    if (Number.isFinite(typed)) {
      jumpToPage(Math.min(total, Math.max(1, typed)))
    }
  }

  return (
    <div className="relative h-full overflow-hidden">
      <div
        className="h-full overflow-auto bg-neutral-200/70 px-2 py-4 dark:bg-neutral-900"
        onScroll={onScroll}
        ref={scrollRef}
      >
        {pages ? (
          <div className="mx-auto" style={{ width: sheet.width, zoom: scale * zoom } as CSSProperties}>
            <div style={pageStyle}>
              {pages.map((entries, index) => (
                <DocxPage
                  blocks={model.blocks}
                  content={content}
                  contentHeight={contentHeights?.[index] ?? content.height}
                  entries={entries}
                  footer={index === 0 && model.titlePage ? model.firstPage?.footer : model.footer}
                  header={index === 0 && model.titlePage ? model.firstPage?.header : model.header}
                  key={index}
                  lines={lineMetrics ?? {}}
                  page={index + 1}
                  sheet={sheet}
                  total={total}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">{t.preview.loading}</div>
        )}
        {model.truncated ? (
          <p className="mt-2 text-center text-[11px] text-muted-foreground">{t.preview.officeTruncated}</p>
        ) : null}
        {/* Measured once at the page's natural width, then dropped from the DOM. */}
        {pages ? null : (
          <div
            aria-hidden
            className="pointer-events-none absolute opacity-0"
            ref={measureRef}
            style={{ ...pageStyle, left: -20000, top: 0, width: content.width }}
          >
            {model.blocks.map((block, index) => (
              <div key={index} style={{ display: 'flow-root' }}>
                {blockNode(block)}
              </div>
            ))}
          </div>
        )}
      </div>
      {pages ? (
        <div className="absolute top-2 right-2 z-10 flex items-center gap-0.5 rounded-md border border-neutral-300 bg-white/95 px-1 py-0.5 text-[11px] text-neutral-700 shadow-sm">
          <input
            aria-label={t.preview.pageLabel}
            className="w-8 rounded bg-transparent text-center tabular-nums outline-none hover:bg-neutral-100 focus:bg-neutral-100"
            onBlur={commitPage}
            onChange={event => setPageText(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                commitPage()
              } else if (event.key === 'Escape') {
                setPageText(null)
                event.currentTarget.blur()
              }
            }}
            value={pageText ?? String(currentPage)}
          />
          <span className="text-neutral-500 tabular-nums">/ {total}</span>
          <span className="mx-0.5 h-3 w-px bg-neutral-300" />
          <button
            aria-label={t.preview.officeZoomOut}
            className="rounded px-1.5 py-0.5 hover:bg-neutral-100 disabled:opacity-40"
            disabled={zoomIndex === 0}
            onClick={() => setZoomIndex(index => clampZoom(index - 1))}
            type="button"
          >
            −
          </button>
          <button
            aria-label={t.preview.officeResetZoom}
            className="min-w-10 rounded px-1 py-0.5 text-center tabular-nums hover:bg-neutral-100"
            onClick={() => setZoomIndex(ZOOM_DEFAULT_INDEX)}
            type="button"
          >
            {Math.round(scale * zoom * 100)}%
          </button>
          <button
            aria-label={t.preview.officeZoomIn}
            className="rounded px-1.5 py-0.5 hover:bg-neutral-100 disabled:opacity-40"
            disabled={zoomIndex === ZOOM_STEPS.length - 1}
            onClick={() => setZoomIndex(index => clampZoom(index + 1))}
            type="button"
          >
            +
          </button>
        </div>
      ) : null}
    </div>
  )
}

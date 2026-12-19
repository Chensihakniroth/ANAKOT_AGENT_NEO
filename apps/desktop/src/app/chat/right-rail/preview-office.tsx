import { type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode, useState } from 'react'

import { useI18n } from '@/i18n'
import {
  type DocxPreviewModel,
  officeColumnLabel,
  type OfficeParagraphBlock,
  type OfficePreviewModel,
  type OfficeTableBlock,
  type OfficeTextRun,
  type XlsxCell,
  type XlsxPreviewModel,
  type XlsxSheet
} from '@/lib/office-preview'
import { cn } from '@/lib/utils'

import { useXlsxSelection } from './xlsx-selection'

const FONT_FALLBACK = 'Carlito, Calibri, "Segoe UI", Arial, sans-serif'
const PAGE_WIDTH_PT = 595
const GRID_LINE = '#e0e0e0'
const STRONG_LINE = '#3f3f3f'
const HEADER_BG = '#f3f3f3'
const COLUMN_WIDTH_PX = 76
const ROW_HEIGHT_PX = 22
const ROW_NUMBER_WIDTH_PX = 46
const SELECTION_ANCHOR = 'inset 0 0 0 2px #107c41'
const SELECTION_RANGE = 'inset 0 0 0 1px #107c41'
const ZOOM_STEPS = [75, 90, 100, 110, 125, 150]
const ZOOM_DEFAULT_INDEX = 2

function fontStack(font: string | undefined): string {
  return font ? `"${font}", ${FONT_FALLBACK}` : FONT_FALLBACK
}

function OfficeEmpty({ title }: { title: string }) {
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
  if (run.image) {
    const image: CSSProperties = {
      display: 'inline-block',
      height: 'auto',
      maxWidth: '100%',
      ...(run.image.widthPx ? { width: run.image.widthPx } : {})
    }

    return <img alt={run.image.alt ?? ''} draggable={false} src={run.image.src} style={image} />
  }

  const style: CSSProperties = {
    ...(run.highlight ? { backgroundColor: run.highlight } : {}),
    ...(run.color ? { color: run.color } : {}),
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
    ...(block.firstLinePt ? { textIndent: `${block.firstLinePt}pt` } : {}),
    ...(block.shading ? { backgroundColor: block.shading } : {}),
    overflowWrap: 'break-word',
    whiteSpace: 'pre-wrap'
  }
}

function DocxParagraph({ block }: { block: OfficeParagraphBlock }) {
  const style = paragraphStyle(block)

  if (block.list) {
    return (
      <div className="flex gap-[0.4em]" style={style}>
        <span aria-hidden className="shrink-0">
          •
        </span>
        <div className="min-w-0 flex-1">
          <Runs runs={block.runs} />
        </div>
      </div>
    )
  }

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

function DocxTable({ block }: { block: OfficeTableBlock }) {
  const padding = block.padding
  const bordered = block.bordered ? `1px solid #20221F` : undefined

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
        {block.rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, cellIndex) => {
              const cellPadding = cell.padding ?? padding

              return (
                <td
                  colSpan={cell.colSpan}
                  key={cellIndex}
                  rowSpan={cell.rowSpan}
                  style={{
                    border: bordered,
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
                    verticalAlign: 'top'
                  }}
                >
                  <Runs runs={cell.runs} />
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Word (.docx) documents: the real page box, its fonts, spacing, tables and embedded pictures. */
export function DocxPreview({ model }: { model: DocxPreviewModel }) {
  const { t } = useI18n()

  if (model.blocks.length === 0) {
    return <OfficeEmpty title={t.preview.officeEmptyDocument} />
  }

  const page = model.page
  const pageWidth = page?.widthPt ?? PAGE_WIDTH_PT
  const percent = (value: number) => `${Math.round((value / pageWidth) * 1000) / 10}%`

  return (
    <div className="h-full overflow-auto bg-neutral-200/70 px-2 py-4 dark:bg-neutral-900">
      <article
        className="mx-auto w-full bg-white text-black shadow-sm ring-1 ring-black/10"
        style={{
          color: model.defaultColor ?? '#000000',
          fontFamily: fontStack(model.defaultFont),
          fontSize: `${model.defaultSizePt ?? 11}pt`,
          lineHeight: 1.15,
          maxWidth: `${pageWidth}pt`,
          paddingBottom: `${page?.marginBottomPt ?? 72}pt`,
          // Scale the margins with a narrow pane, but never past Word's own size.
          paddingLeft: `min(${percent(page?.marginLeftPt ?? 72)}, ${page?.marginLeftPt ?? 72}pt)`,
          paddingRight: `min(${percent(page?.marginRightPt ?? 72)}, ${page?.marginRightPt ?? 72}pt)`,
          paddingTop: `${page?.marginTopPt ?? 72}pt`
        }}
      >
        {model.blocks.map((block, index) =>
          block.kind === 'table' ? <DocxTable block={block} key={index} /> : <DocxParagraph block={block} key={index} />
        )}
        {model.truncated && <p className="mt-4 text-xs text-neutral-500">{t.preview.officeTruncated}</p>}
      </article>
    </div>
  )
}

function stickyStyle(
  sheet: XlsxSheet,
  row: number,
  column: number,
  widths: number[],
  heights: number[]
): CSSProperties {
  const frozenRows = sheet.frozenRows ?? 0
  const frozenCols = sheet.frozenCols ?? 0
  const inFrozenRow = row < frozenRows
  const inFrozenColumn = column < frozenCols

  if (!inFrozenRow && !inFrozenColumn) {
    return {}
  }

  const style: CSSProperties = { position: 'sticky', zIndex: inFrozenRow && inFrozenColumn ? 6 : inFrozenRow ? 4 : 5 }

  if (inFrozenRow) {
    let top = ROW_HEIGHT_PX
    for (let index = 0; index < row; index += 1) {
      top += heights[index] ?? ROW_HEIGHT_PX
    }
    style.top = top
  }

  if (inFrozenColumn) {
    let left = ROW_NUMBER_WIDTH_PX
    for (let index = 0; index < column; index += 1) {
      left += widths[index] ?? COLUMN_WIDTH_PX
    }
    style.left = left
  }

  return style
}

function cellStyle(cell: XlsxCell, sheet: XlsxSheet, row: number, column: number, widths: number[], heights: number[]) {
  const gridLine = sheet.hideGridLines ? 'transparent' : GRID_LINE
  const decoration = [cell.underline ? 'underline' : '', cell.strike ? 'line-through' : ''].filter(Boolean).join(' ')
  const style: CSSProperties = {
    ...stickyStyle(sheet, row, column, widths, heights),
    backgroundColor: cell.fill ?? '#ffffff',
    borderBottom: `1px solid ${cell.borders?.bottom ? STRONG_LINE : gridLine}`,
    borderLeft: `1px solid ${cell.borders?.left ? STRONG_LINE : gridLine}`,
    borderRight: `1px solid ${cell.borders?.right ? STRONG_LINE : gridLine}`,
    borderTop: `1px solid ${cell.borders?.top ? STRONG_LINE : gridLine}`,
    color: cell.color ?? '#1a1a1a',
    fontFamily: cell.fontName ? fontStack(cell.fontName) : undefined,
    fontSize: cell.fontSizePt ? `${cell.fontSizePt}pt` : '11px',
    fontStyle: cell.italic ? 'italic' : undefined,
    fontWeight: cell.bold ? 600 : undefined,
    overflow: 'hidden',
    padding: '0 4px',
    textAlign: cell.align ?? (cell.numeric ? 'right' : 'left'),
    textDecoration: decoration || undefined,
    verticalAlign: cell.valign ?? 'bottom',
    whiteSpace: cell.wrap ? 'pre-wrap' : 'nowrap'
  }

  return style
}

function XlsxGridCell({
  cell,
  column,
  heights,
  onMouseDown,
  onMouseEnter,
  row,
  selected,
  sheet,
  widths
}: {
  cell: XlsxCell
  column: number
  heights: number[]
  onMouseDown?: (event: ReactMouseEvent) => void
  onMouseEnter?: () => void
  row: number
  selected?: 'anchor' | 'range'
  sheet: XlsxSheet
  widths: number[]
}) {
  if (cell.covered) {
    return null
  }

  const style: CSSProperties = {
    ...cellStyle(cell, sheet, row, column, widths, heights),
    boxShadow: selected === 'anchor' ? SELECTION_ANCHOR : selected === 'range' ? SELECTION_RANGE : undefined,
    cursor: 'cell'
  }

  return (
    <td
      colSpan={cell.colSpan}
      onMouseDown={onMouseDown}
      onMouseEnter={onMouseEnter}
      rowSpan={cell.rowSpan}
      style={style}
    >
      {cell.value}
    </td>
  )
}

/** One worksheet: Excel's column letters, row numbers, cell fills, borders and number formats. */
function XlsxGrid({ sheet, zoom }: { sheet: XlsxSheet; zoom: number }) {
  const { t } = useI18n()
  const columnCount = sheet.rows.reduce((max, row) => Math.max(max, row.length), 0)
  const selection = useXlsxSelection(sheet.rows, columnCount)

  if (sheet.rows.length === 0 || columnCount === 0) {
    return <OfficeEmpty title={t.preview.officeEmptySheet} />
  }

  const widths = Array.from({ length: columnCount }, (_, index) => sheet.columnWidths?.[index] ?? COLUMN_WIDTH_PX)
  const heights = sheet.rows.map((_, index) => sheet.rowHeights?.[index] ?? ROW_HEIGHT_PX)
  const header = 'px-1 text-[11px] font-normal text-neutral-600'
  const headerStyle: CSSProperties = {
    backgroundColor: HEADER_BG,
    borderBottom: '1px solid #c9c9c9',
    borderLeft: '1px solid #c9c9c9',
    borderRight: '1px solid #c9c9c9',
    color: '#555555',
    fontWeight: 400,
    padding: '0 4px',
    textAlign: 'center',
    verticalAlign: 'middle'
  }

  return (
    <div
      className="min-h-0 flex-1 overflow-auto bg-white outline-none"
      onKeyDown={selection.handleKeyDown}
      onMouseUp={selection.endDrag}
      ref={selection.containerRef}
      tabIndex={0}
    >
      <div style={{ zoom: `${zoom}%` }}>
        <table
          className={cn('border-separate border-spacing-0 text-[11px] text-neutral-900')}
          style={{ tableLayout: 'fixed' }}
        >
          <colgroup>
            <col style={{ width: ROW_NUMBER_WIDTH_PX }} />
            {widths.map((width, index) => (
              <col key={index} style={{ width }} />
            ))}
          </colgroup>
          <thead>
            <tr style={{ height: ROW_HEIGHT_PX }}>
              <th style={{ ...headerStyle, left: 0, position: 'sticky', top: 0, zIndex: 7 }} />
              {widths.map((_, index) => (
                <th
                  className={header}
                  key={index}
                  scope="col"
                  style={{ ...headerStyle, position: 'sticky', top: 0, zIndex: 3 }}
                >
                  {officeColumnLabel(index)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.rows.map((row, rowIndex) => (
              <tr key={rowIndex} style={{ height: heights[rowIndex] }}>
                <th
                  className={header}
                  scope="row"
                  style={{
                    ...headerStyle,
                    height: heights[rowIndex],
                    left: 0,
                    position: 'sticky',
                    textAlign: 'right',
                    zIndex: 2
                  }}
                >
                  {rowIndex + 1}
                </th>
                {row.map((cell, columnIndex) => (
                  <XlsxGridCell
                    cell={cell}
                    column={columnIndex}
                    heights={heights}
                    key={columnIndex}
                    onMouseDown={event => {
                      // Keep focus on the scroll box so Ctrl/Cmd+C reaches it.
                      event.preventDefault()
                      selection.containerRef.current?.focus()
                      selection.startDrag(rowIndex, columnIndex, event.shiftKey)
                    }}
                    onMouseEnter={() => selection.extendDrag(rowIndex, columnIndex)}
                    row={rowIndex}
                    selected={selection.selectionAt(rowIndex, columnIndex)}
                    sheet={sheet}
                    widths={widths}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheet.truncated && <p className="px-3 py-2 text-[0.7rem] text-muted-foreground">{t.preview.officeTruncated}</p>}
    </div>
  )
}

/** Excel (.xlsx) workbooks: the sheet grid with Excel's own sheet tabs along the bottom. */
export function XlsxPreview({ model }: { model: XlsxPreviewModel }) {
  const { t } = useI18n()
  const [activeName, setActiveName] = useState<string | null>(null)
  const [zoomIndex, setZoomIndex] = useState(ZOOM_DEFAULT_INDEX)
  const sheet = model.sheets.find(entry => entry.name === activeName) ?? model.sheets[0]

  if (!sheet) {
    return <OfficeEmpty title={t.preview.officeEmptySheet} />
  }

  const zoom = ZOOM_STEPS[zoomIndex] ?? 100

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-white">
      <div className="absolute top-2 right-2 z-10 flex items-center gap-0.5 rounded-md border border-neutral-300 bg-white/95 px-1 py-0.5 text-[11px] text-neutral-700 shadow-sm">
        <button
          aria-label={t.preview.officeZoomOut}
          className="rounded px-1.5 py-0.5 hover:bg-neutral-100 disabled:opacity-40"
          disabled={zoomIndex === 0}
          onClick={() => setZoomIndex(index => Math.max(0, index - 1))}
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
          {zoom}%
        </button>
        <button
          aria-label={t.preview.officeZoomIn}
          className="rounded px-1.5 py-0.5 hover:bg-neutral-100 disabled:opacity-40"
          disabled={zoomIndex === ZOOM_STEPS.length - 1}
          onClick={() => setZoomIndex(index => Math.min(ZOOM_STEPS.length - 1, index + 1))}
          type="button"
        >
          +
        </button>
      </div>
      <XlsxGrid key={sheet.name} sheet={sheet} zoom={zoom} />
      {model.sheets.length > 1 && (
        <div
          aria-label={t.preview.officeSheets}
          className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-t border-neutral-300 bg-neutral-100 px-1.5 py-1"
          role="tablist"
        >
          {model.sheets.map(entry => {
            const active = entry.name === sheet.name

            return (
              <button
                aria-selected={active}
                className={cn(
                  'shrink-0 rounded-sm px-2.5 py-0.5 text-[11px] transition-colors',
                  active
                    ? 'bg-white font-medium text-neutral-900 shadow-sm ring-1 ring-neutral-300'
                    : 'text-neutral-600 hover:bg-white/70 hover:text-neutral-900'
                )}
                key={entry.name}
                onClick={() => setActiveName(entry.name)}
                role="tab"
                type="button"
              >
                {entry.name}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** The inline preview for a .docx or .xlsx file: a Word page or an Excel sheet. */
export function OfficePreview({ model }: { model: OfficePreviewModel }) {
  return model.kind === 'docx' ? <DocxPreview model={model} /> : <XlsxPreview model={model} />
}

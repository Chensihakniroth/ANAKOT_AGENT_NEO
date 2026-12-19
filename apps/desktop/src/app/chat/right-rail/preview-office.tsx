import { Fragment, type ReactNode, useState } from 'react'

import { useI18n } from '@/i18n'
import {
  type DocxPreviewModel,
  officeColumnLabel,
  type OfficeParagraphBlock,
  type OfficePreviewModel,
  type OfficeTableBlock,
  type OfficeTextRun,
  type XlsxPreviewModel,
  type XlsxSheet
} from '@/lib/office-preview'
import { cn } from '@/lib/utils'

const HEADING_CLASSES: Record<number, string> = {
  1: 'mb-3 mt-6 text-2xl font-semibold leading-tight tracking-tight first:mt-0',
  2: 'mb-2.5 mt-5 text-xl font-semibold leading-snug first:mt-0',
  3: 'mb-2 mt-4 text-lg font-semibold leading-snug first:mt-0',
  4: 'mb-2 mt-3 text-base font-semibold leading-snug first:mt-0',
  5: 'mb-1.5 mt-3 text-sm font-semibold leading-snug first:mt-0',
  6: 'mb-1.5 mt-3 text-sm font-semibold leading-snug first:mt-0'
}

function OfficeEmpty({ title }: { title: string }) {
  return (
    <div className="grid h-full place-items-center px-8 py-10 text-center text-xs text-muted-foreground">{title}</div>
  )
}

function Runs({ runs }: { runs: OfficeTextRun[] }) {
  return (
    <>
      {runs.map((run, index) => {
        let node: ReactNode = run.text

        if (run.underline) {
          node = <span className="underline">{node}</span>
        }

        if (run.italic) {
          node = <em>{node}</em>
        }

        if (run.bold) {
          node = <strong className="font-semibold">{node}</strong>
        }

        return <Fragment key={index}>{node}</Fragment>
      })}
    </>
  )
}

function DocxParagraph({ block }: { block: OfficeParagraphBlock }) {
  if (block.level) {
    const Heading = `h${block.level}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'h1'

    return (
      <Heading className={HEADING_CLASSES[block.level]}>
        <Runs runs={block.runs} />
      </Heading>
    )
  }

  if (block.list) {
    return (
      <p className="mb-1.5 flex gap-2 text-sm leading-relaxed">
        <span aria-hidden className="select-none text-muted-foreground">
          •
        </span>
        <span className="min-w-0 whitespace-pre-wrap">
          <Runs runs={block.runs} />
        </span>
      </p>
    )
  }

  return (
    <p className="mb-3 whitespace-pre-wrap leading-relaxed last:mb-0">
      <Runs runs={block.runs} />
    </p>
  )
}

function DocxTable({ block }: { block: OfficeTableBlock }) {
  return (
    <div className="mb-4 w-full overflow-x-auto rounded-md border border-border last:mb-0">
      <table className="m-0 w-full border-collapse text-sm">
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr className="border-b border-border last:border-0" key={rowIndex}>
              {row.map((cell, cellIndex) => (
                <td
                  className="border-r border-border px-3 py-1.5 align-top whitespace-pre-wrap last:border-r-0"
                  key={cellIndex}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Word (.docx) documents: paragraphs, headings, lists and tables on a paper-like sheet. */
export function DocxPreview({ model }: { model: DocxPreviewModel }) {
  const { t } = useI18n()

  if (model.blocks.length === 0) {
    return <OfficeEmpty title={t.preview.officeEmptyDocument} />
  }

  return (
    <div className="h-full overflow-auto">
      <article className="mx-auto my-4 w-[min(100%,46rem)] rounded-lg border border-border bg-card px-8 py-6 text-sm leading-relaxed text-foreground shadow-xs">
        {model.blocks.map((block, index) =>
          block.kind === 'table' ? <DocxTable block={block} key={index} /> : <DocxParagraph block={block} key={index} />
        )}
        {model.truncated && <p className="mt-4 text-xs text-muted-foreground">{t.preview.officeTruncated}</p>}
      </article>
    </div>
  )
}

function XlsxGrid({ sheet }: { sheet: XlsxSheet }) {
  const { t } = useI18n()
  const width = sheet.rows.reduce((max, row) => Math.max(max, row.length), 0)

  if (sheet.rows.length === 0 || width === 0) {
    return <OfficeEmpty title={t.preview.officeEmptySheet} />
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-max border-collapse text-xs">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-20 w-10 border-r border-b border-border bg-muted/80 px-2 py-1" />
            {Array.from({ length: width }, (_, column) => (
              <th
                className="sticky top-0 z-10 min-w-16 border-r border-b border-border bg-muted/80 px-2 py-1 text-center font-medium text-muted-foreground"
                key={column}
              >
                {officeColumnLabel(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              <th className="sticky left-0 z-10 border-r border-b border-border/60 bg-muted/50 px-2 py-0.5 text-right font-normal text-muted-foreground tabular-nums">
                {rowIndex + 1}
              </th>
              {row.map((cell, columnIndex) => (
                <td
                  className={cn(
                    'max-w-88 truncate border-r border-b border-border/60 px-2 py-0.5',
                    cell.numeric && 'text-right tabular-nums'
                  )}
                  key={columnIndex}
                  title={cell.value.length > 40 ? cell.value : undefined}
                >
                  {cell.value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {sheet.truncated && <p className="px-3 py-2 text-[0.7rem] text-muted-foreground">{t.preview.officeTruncated}</p>}
    </div>
  )
}

/** Excel (.xlsx) workbooks: one grid per sheet, with tabs when the workbook has several. */
export function XlsxPreview({ model }: { model: XlsxPreviewModel }) {
  const { t } = useI18n()
  const [activeName, setActiveName] = useState<string | null>(null)
  const sheet = model.sheets.find(entry => entry.name === activeName) ?? model.sheets[0]

  if (!sheet) {
    return <OfficeEmpty title={t.preview.officeEmptySheet} />
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {model.sheets.length > 1 && (
        <div
          aria-label={t.preview.officeSheets}
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-3 py-1.5"
          role="tablist"
        >
          {model.sheets.map(entry => {
            const active = entry.name === sheet.name

            return (
              <button
                aria-selected={active}
                className={cn(
                  'shrink-0 rounded-md px-2 py-0.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-accent text-foreground'
                    : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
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
      <XlsxGrid sheet={sheet} />
    </div>
  )
}

/** The inline preview for a .docx or .xlsx file: a document sheet or a spreadsheet grid. */
export function OfficePreview({ model }: { model: OfficePreviewModel }) {
  return model.kind === 'docx' ? <DocxPreview model={model} /> : <XlsxPreview model={model} />
}

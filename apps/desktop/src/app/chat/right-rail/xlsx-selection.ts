import { type KeyboardEvent, type RefObject, useRef, useState } from 'react'

import { writeClipboardText } from '@/lib/clipboard'
import type { XlsxCell } from '@/lib/office-preview'

export type CellRef = { column: number; row: number }

export interface XlsxSelection {
  /** Focus target for the arrow keys and Ctrl/Cmd+C. */
  containerRef: RefObject<HTMLDivElement | null>
  endDrag: () => void
  extendDrag: (row: number, column: number) => void
  handleKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void
  selectionAt: (row: number, column: number) => 'anchor' | 'range' | undefined
  startDrag: (row: number, column: number, extend: boolean) => void
}

const STEPS: Record<string, [number, number]> = {
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  ArrowUp: [-1, 0]
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max)
}

/**
 * Excel-style cell selection for a rendered sheet: click a cell, drag or
 * shift-click for a range, arrow keys to move, Ctrl/Cmd+C to copy the range as
 * TSV (so it pastes straight back into a spreadsheet).
 */
export function useXlsxSelection(rows: XlsxCell[][], columnCount: number): XlsxSelection {
  const [anchor, setAnchor] = useState<CellRef | null>(null)
  const [extent, setExtent] = useState<CellRef | null>(null)
  const dragging = useRef(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const maxRow = Math.max(0, rows.length - 1)
  const maxColumn = Math.max(0, columnCount - 1)

  const copy = () => {
    if (!anchor || !extent) {
      return
    }

    const lines: string[] = []

    for (let row = Math.min(anchor.row, extent.row); row <= Math.max(anchor.row, extent.row); row += 1) {
      const values: string[] = []

      for (
        let column = Math.min(anchor.column, extent.column);
        column <= Math.max(anchor.column, extent.column);
        column += 1
      ) {
        // A covered (merged-away) cell holds no value of its own.
        values.push(rows[row]?.[column]?.value ?? '')
      }

      lines.push(values.join('\t'))
    }

    void writeClipboardText(lines.join('\n'))
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
      event.preventDefault()
      copy()

      return
    }

    if (event.key === 'Escape') {
      setAnchor(null)
      setExtent(null)

      return
    }

    const step = STEPS[event.key]

    if (!step) {
      return
    }

    event.preventDefault()

    const base = anchor ?? { column: 0, row: 0 }
    const next = {
      column: clamp(base.column + step[1], maxColumn),
      row: clamp(base.row + step[0], maxRow)
    }

    setAnchor(next)
    setExtent(next)
  }

  const selectionAt = (row: number, column: number): 'anchor' | 'range' | undefined => {
    if (!anchor || !extent) {
      return undefined
    }

    const inside =
      row >= Math.min(anchor.row, extent.row) &&
      row <= Math.max(anchor.row, extent.row) &&
      column >= Math.min(anchor.column, extent.column) &&
      column <= Math.max(anchor.column, extent.column)

    if (!inside) {
      return undefined
    }

    return row === anchor.row && column === anchor.column ? 'anchor' : 'range'
  }

  const startDrag = (row: number, column: number, extend: boolean) => {
    const next = { column, row }

    if (extend && anchor) {
      setExtent(next)
    } else {
      setAnchor(next)
      setExtent(next)
    }

    dragging.current = !extend
  }

  const extendDrag = (row: number, column: number) => {
    if (dragging.current && anchor) {
      setExtent({ column, row })
    }
  }

  const endDrag = () => {
    dragging.current = false
  }

  return { containerRef, endDrag, extendDrag, handleKeyDown, selectionAt, startDrag }
}

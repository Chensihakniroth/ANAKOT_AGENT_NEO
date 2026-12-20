/** One rendered block's measured footprint, in CSS pixels, plus its page wishes. */
export interface BlockMetric {
  breakAfter?: boolean
  breakBefore?: boolean
  height: number
  keepWithNext?: boolean
  /** A table's measured row heights: its rows may be split across pages. */
  rows?: TableRows
}

export interface TableRows {
  /** Leading rows Word repeats on every page the table spans (`w:tblHeader`). */
  headerRows: number
  heights: number[]
}

/** A table block that broke across pages: only rows `from`..`to` land on this page. */
export interface TableSlice {
  block: number
  from: number
  to: number
}

/** A page holds whole blocks by index, or the rows of a table that spans pages. */
export type PageEntry = number | TableSlice

/**
 * Split a document's blocks into pages the way a word processor would: fill a
 * page until the next block would not fit, and always honour a break the
 * document asks for. A block taller than a page keeps a page to itself; a table
 * taller than the space left breaks between rows and repeats its header rows.
 */
export function paginateBlocks(metrics: BlockMetric[], contentHeight: number): PageEntry[][] {
  if (metrics.length === 0) {
    return []
  }

  // Nothing was measurable (no layout engine, or a hidden surface): one page.
  if (!(contentHeight > 0)) {
    return [metrics.map((_metric, index) => index)]
  }

  const pages: PageEntry[][] = []
  const state = { page: [] as PageEntry[], used: 0 }

  const closePage = () => {
    if (state.page.length === 0) {
      return
    }

    pages.push(state.page)
    state.page = []
    state.used = 0
  }

  const placeTable = (index: number, table: TableRows) => {
    const { headerRows, heights } = table
    const headerHeight = heights.slice(0, headerRows).reduce((total, height) => total + Math.max(0, height), 0)
    let from = 0

    while (from < heights.length) {
      // Word repeats the header rows on every page the table continues onto.
      const repeatHeader = headerRows > 0 && from >= headerRows ? headerHeight : 0
      const available = contentHeight - state.used - repeatHeader
      const rowHeight = Math.max(0, heights[from] ?? 0)

      if (available < rowHeight) {
        if (state.page.length > 0) {
          closePage()
          continue
        }

        // A row taller than a page keeps a page of its own.
        state.page.push({ block: index, from, to: from + 1 })
        pages.push(state.page)
        state.page = []
        state.used = 0
        from += 1
        continue
      }

      let to = from
      let taken = 0

      while (to < heights.length && taken + Math.max(0, heights[to] ?? 0) <= available) {
        taken += Math.max(0, heights[to] ?? 0)
        to += 1
      }

      state.page.push(from === 0 && to === heights.length ? index : { block: index, from, to })
      state.used += repeatHeader + taken
      from = to

      if (from < heights.length) {
        closePage()
      }
    }
  }

  let index = 0

  while (index < metrics.length) {
    const rows = metrics[index]?.rows

    if (rows && rows.heights.length > 1) {
      placeTable(index, rows)
      index += 1
      continue
    }

    const groupStart = index
    const group: number[] = [index]
    let groupHeight = Math.max(0, metrics[index]?.height ?? 0)

    while (metrics[index]?.keepWithNext && index + 1 < metrics.length) {
      const next = metrics[index + 1]

      if (next?.breakBefore || metrics[index]?.breakAfter) {
        break
      }

      index += 1
      group.push(index)
      groupHeight += Math.max(0, next?.height ?? 0)
    }

    const forced =
      metrics[groupStart]?.breakBefore === true || (groupStart > 0 && metrics[groupStart - 1]?.breakAfter === true)

    if (state.page.length > 0 && (forced || state.used + groupHeight > contentHeight)) {
      closePage()
    }

    for (const blockIndex of group) {
      state.page.push(blockIndex)
      state.used += Math.max(0, metrics[blockIndex]?.height ?? 0)

      if (metrics[blockIndex]?.breakAfter) {
        closePage()
      }
    }

    index += 1
  }

  closePage()

  return pages
}

/** The height a page entry occupies, in the same pixels the metrics were measured in. */
export function pageEntryHeight(entry: PageEntry, metric: BlockMetric | undefined): number {
  if (typeof entry === 'number') {
    return Math.max(0, metric?.height ?? 0)
  }

  const heights = metric?.rows?.heights ?? []
  const headerRows = metric?.rows?.headerRows ?? 0
  let total = 0

  if (entry.from >= headerRows) {
    for (let row = 0; row < Math.min(headerRows, heights.length); row += 1) {
      total += Math.max(0, heights[row] ?? 0)
    }
  }

  for (let row = entry.from; row < entry.to; row += 1) {
    total += Math.max(0, heights[row] ?? 0)
  }

  return total
}

/** One rendered block's measured footprint, in CSS pixels, plus its page wishes. */
export interface BlockMetric {
  breakAfter?: boolean
  breakBefore?: boolean
  height: number
  keepWithNext?: boolean
  /** Parts the block can break into: a table's rows, or a paragraph's lines. */
  parts?: BlockParts
}

export interface BlockParts {
  /** Leading parts kept together on every page the block spans (`w:tblHeader` rows). */
  headerParts: number
  heights: number[]
  /** Word's widow/orphan floor: never leave fewer parts than this on either side of a break. */
  minParts?: number
}

/** A block that broke across pages: only parts `from`..`to` of it land on this page. */
export interface BlockSlice {
  block: number
  from: number
  to: number
}

/** A page holds whole blocks by index, or the parts of a block that spans pages. */
export type PageEntry = number | BlockSlice

/**
 * Split a document's blocks into pages the way a word processor would: fill a
 * page until the next block would not fit, and always honour a break the
 * document asks for. A block taller than a page keeps a page to itself; a table
 * breaks between rows (repeating its header rows) and a paragraph breaks between
 * lines, keeping Word's widow/orphan floor on both sides of the break.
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

  const placeParts = (index: number, parts: BlockParts) => {
    const { headerParts, heights, minParts = 0 } = parts
    const total = heights.length
    const headerHeight = heights.slice(0, headerParts).reduce((sum, height) => sum + Math.max(0, height), 0)
    const span = (from: number, to: number) =>
      heights.slice(from, to).reduce((sum, height) => sum + Math.max(0, height), 0)
    let from = 0

    while (from < total) {
      // Word repeats the header rows on every page the table continues onto.
      const repeatHeader = headerParts > 0 && from >= headerParts ? headerHeight : 0
      const available = contentHeight - state.used - repeatHeader
      let to = from
      let taken = 0

      while (to < total && taken + Math.max(0, heights[to] ?? 0) <= available) {
        taken += Math.max(0, heights[to] ?? 0)
        to += 1
      }

      if (to === from) {
        if (state.page.length > 0) {
          closePage()
          continue
        }

        // A single part taller than a page keeps a page of its own.
        state.page.push({ block: index, from, to: from + 1 })
        pages.push(state.page)
        state.page = []
        state.used = 0
        from += 1
        continue
      }

      if (to < total) {
        // Widow/orphan floor: the page keeps at least `minParts`, and so does the next one.
        if (total - to < minParts) {
          to = Math.max(from, total - minParts)
        }

        if (to - from < minParts && state.page.length > 0) {
          closePage()
          continue
        }
      }

      state.page.push(from === 0 && to === total ? index : { block: index, from, to })
      state.used += repeatHeader + span(from, to)
      from = to

      if (from < total) {
        closePage()
      }
    }
  }

  let index = 0

  while (index < metrics.length) {
    const parts = metrics[index]?.parts

    if (parts && parts.heights.length > 1) {
      placeParts(index, parts)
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

  const heights = metric?.parts?.heights ?? []
  const headerParts = metric?.parts?.headerParts ?? 0
  let total = 0

  if (entry.from >= headerParts) {
    for (let part = 0; part < Math.min(headerParts, heights.length); part += 1) {
      total += Math.max(0, heights[part] ?? 0)
    }
  }

  for (let part = entry.from; part < entry.to; part += 1) {
    total += Math.max(0, heights[part] ?? 0)
  }

  return total
}

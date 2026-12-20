/** One rendered block's measured footprint, in CSS pixels, plus its page wishes. */
export interface BlockMetric {
  breakAfter?: boolean
  breakBefore?: boolean
  height: number
  keepWithNext?: boolean
}

/**
 * Split a document's blocks into pages the way a word processor would: fill a
 * page until the next block would not fit, and always honour a break the
 * document asks for. A block taller than a page keeps a page to itself.
 */
export function paginateBlocks(metrics: BlockMetric[], contentHeight: number): number[][] {
  if (metrics.length === 0) {
    return []
  }

  // Nothing was measurable (no layout engine, or a hidden surface): one page.
  if (!(contentHeight > 0)) {
    return [metrics.map((_metric, index) => index)]
  }

  const pages: number[][] = []
  let page: number[] = []
  let used = 0
  let index = 0

  while (index < metrics.length) {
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

    if (page.length > 0 && (forced || used + groupHeight > contentHeight)) {
      pages.push(page)
      page = []
      used = 0
    }

    for (const blockIndex of group) {
      page.push(blockIndex)
      used += Math.max(0, metrics[blockIndex]?.height ?? 0)

      if (metrics[blockIndex]?.breakAfter) {
        pages.push(page)
        page = []
        used = 0
      }
    }

    index += 1
  }

  if (page.length > 0) {
    pages.push(page)
  }

  return pages
}

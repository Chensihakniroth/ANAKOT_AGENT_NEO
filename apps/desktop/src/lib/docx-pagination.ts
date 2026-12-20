/** One rendered block's measured footprint, in CSS pixels, plus its page wishes. */
export interface BlockMetric {
  breakAfter?: boolean
  breakBefore?: boolean
  height: number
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

  metrics.forEach((metric, index) => {
    const height = Math.max(0, metric.height)
    const forced = metric.breakBefore === true || (index > 0 && metrics[index - 1]?.breakAfter === true)

    if (page.length > 0 && (forced || used + height > contentHeight)) {
      pages.push(page)
      page = []
      used = 0
    }

    page.push(index)
    used += height
  })

  if (page.length > 0) {
    pages.push(page)
  }

  return pages
}

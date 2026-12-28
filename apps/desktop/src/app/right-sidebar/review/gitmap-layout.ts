import type { AnakotGitCommit } from '@/global'

/** One row of the Gitmap graph, with the lane wiring the renderer needs to draw it. */
export interface GitmapRow {
  commit: AnakotGitCommit
  /** Column of this commit's node. */
  lane: number
  /** Columns with a line arriving from the row above. */
  incoming: number[]
  /** Columns with a line leaving toward the row below. */
  outgoing: number[]
  /** Columns this node connects down to (every parent lane other than its own). */
  forks: number[]
  /** Columns the graph needs for this row. */
  columns: number
}

export interface GitmapLayout {
  rows: GitmapRow[]
  /** Widest column count across the map, so the renderer can reserve one gutter. */
  columns: number
}

/**
 * Assign every commit (newest first, as `git log` returns them) a lane column and the
 * edges its row draws. A lane remembers which commit it is waiting for: when that commit
 * arrives the lane continues to its first parent, and every extra parent (a merge) opens
 * or joins another lane. Pure — the renderer owns pixels, this owns topology.
 */
export function layoutGitmap(commits: AnakotGitCommit[]): GitmapLayout {
  const lanes: Array<null | string> = []
  const rows: GitmapRow[] = []
  let columns = 1

  for (const commit of commits) {
    let lane = lanes.indexOf(commit.sha)

    if (lane === -1) {
      lane = lanes.length
      lanes.push(commit.sha)
    }

    const incoming = lanes.flatMap((waits, column) => (waits === null ? [] : [column]))
    const forkTargets = new Set<number>()
    let firstTarget: null | number = null

    commit.parents.forEach((parent, index) => {
      // A parent another lane already waits for: join that lane instead of opening a twin.
      let target = lanes.findIndex((waits, column) => column !== lane && waits === parent)

      if (target === -1) {
        if (index === 0) {
          target = lane
        } else {
          const free = lanes.findIndex((waits, column) => column !== lane && waits === null)

          if (free !== -1) {
            target = free
          } else {
            lanes.push(null)
            target = lanes.length - 1
          }
        }
      }

      lanes[target] = parent

      if (index === 0) {
        firstTarget = target
      }
      if (target !== lane) {
        forkTargets.add(target)
      }
    })

    // No parent, or the first parent moved to another lane: this column closes here.
    if (firstTarget !== lane) {
      lanes[lane] = null
    }

    const outgoing = lanes.flatMap((waits, column) => (waits === null ? [] : [column]))
    const forks = [...forkTargets].filter(column => column !== lane)

    rows.push({ commit, lane, incoming, outgoing, forks, columns: Math.max(lanes.length, 1) })
    columns = Math.max(columns, lanes.length)
  }

  return { rows, columns }
}

import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import { TreeSkeleton } from '@/components/chat/skeletons'
import { useI18n } from '@/i18n'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { $gitmapCommits, $gitmapLoading } from '@/store/gitmap'

import { PaneEmptyState } from '../index'

import { layoutGitmap, type GitmapRow } from './gitmap-layout'

/** Graph geometry: one 12px lane column, one 22px commit row. Rows stay one line tall so
 *  the lane lines meet the next row's without a gap. */
const LANE_W = 12
const ROW_H = 22

type RefTone = 'head' | 'local' | 'remote' | 'tag'

/** `git log --decorate` prints refs as `HEAD -> main`, `tag: v1`, `origin/main`. */
export function refDecoration(raw: string): { label: string; tone: RefTone } {
  const ref = raw.trim()

  if (ref.startsWith('HEAD -> ')) {
    return { label: ref.slice('HEAD -> '.length), tone: 'head' }
  }
  if (ref === 'HEAD') {
    return { label: 'HEAD', tone: 'head' }
  }
  if (ref.startsWith('tag: ')) {
    return { label: ref.slice('tag: '.length), tone: 'tag' }
  }
  if (ref.includes('/')) {
    return { label: ref, tone: 'remote' }
  }

  return { label: ref, tone: 'local' }
}

const TONE_CLASS: Record<RefTone, string> = {
  head: 'border-(--portal-surface-brand) text-foreground',
  local: 'border-(--ui-stroke-secondary) text-(--ui-text-secondary)',
  remote: 'border-(--ui-stroke-tertiary) text-(--ui-text-tertiary)',
  tag: 'border-(--portal-status-attention) text-(--portal-status-attention)'
}

/** The lane wiring for one commit row, drawn as SVG in the left gutter. */
function RowGraph({ columns, row }: { columns: number; row: GitmapRow }) {
  const width = columns * LANE_W
  const x = (column: number) => column * LANE_W + LANE_W / 2
  const mid = ROW_H / 2
  const laneX = x(row.lane)
  const through = row.incoming.filter(column => column !== row.lane && row.outgoing.includes(column))
  const hasUp = row.incoming.includes(row.lane)
  const hasDown = row.outgoing.includes(row.lane)

  return (
    <svg
      aria-hidden
      className="shrink-0 text-(--ui-text-quaternary)"
      fill="none"
      height={ROW_H}
      stroke="currentColor"
      strokeWidth={1.25}
      viewBox={`0 0 ${width} ${ROW_H}`}
      width={width}
    >
      {through.map(column => (
        <line key={column} x1={x(column)} x2={x(column)} y1={0} y2={ROW_H} />
      ))}
      {hasUp && <line x1={laneX} x2={laneX} y1={0} y2={mid} />}
      {hasDown && <line x1={laneX} x2={laneX} y1={mid} y2={ROW_H} />}
      {row.forks.map(column => (
        <path key={`fork-${column}`} d={`M${laneX} ${mid} Q${x(column)} ${mid} ${x(column)} ${ROW_H}`} />
      ))}
      <circle
        cx={laneX}
        cy={mid}
        fill="var(--ui-sidebar-surface-background)"
        r={3}
        strokeWidth={1.5}
      />
    </svg>
  )
}

/** Gitmap: the repository's commit graph, newest first, as a lane-wired history list. */
export function ReviewGitmap() {
  const { locale, t } = useI18n()
  const c = t.statusStack.coding
  const commits = useStore($gitmapCommits)
  const loading = useStore($gitmapLoading)
  const layout = useMemo(() => layoutGitmap(commits), [commits])

  if (commits.length === 0) {
    return loading ? <TreeSkeleton /> : <PaneEmptyState label={c.gitmapEmpty} />
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto py-1" data-slot="review-gitmap">
      {layout.rows.map(row => (
        <div
          className="flex h-[22px] items-center gap-2 px-2"
          data-sha={row.commit.sha}
          data-slot="review-gitmap-row"
          key={row.commit.sha}
          title={`${row.commit.sha} · ${row.commit.author}${
            row.commit.at > 0 ? ` · ${relativeTime(row.commit.at * 1000, Date.now(), locale)}` : ''
          }`}
        >
          <RowGraph columns={layout.columns} row={row} />
          {row.commit.refs.map(ref => {
            const { label, tone } = refDecoration(ref)

            return (
              <span
                className={cn(
                  'max-w-[8rem] shrink-0 truncate rounded-[3px] border px-1 text-[0.56rem] leading-3.5',
                  TONE_CLASS[tone]
                )}
                key={ref}
              >
                {label}
              </span>
            )
          })}
          <span className="min-w-0 flex-1 truncate text-[0.68rem] leading-4 text-(--ui-text-secondary)">
            {row.commit.subject}
          </span>
          <span className="shrink-0 font-mono text-[0.6rem] text-muted-foreground/60">
            {row.commit.sha.slice(0, 7)}
          </span>
        </div>
      ))}
    </div>
  )
}

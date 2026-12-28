import { atom } from 'nanostores'

import type { AnakotGitCommit } from '@/global'
import { desktopGit } from '@/lib/desktop-git'
import { persistentAtom } from '@/lib/persisted'

import { $reviewOpen, $reviewScopeCwd, reviewRepoCwd } from './review'
import { $currentCwd } from './session'

// Gitmap: the commit-graph view that shares the Review pane with the changed-file
// review. The pane's top switch owns `$reviewTab`; the log itself is pulled from
// the same Electron git bridge the review files come from, with the same
// "re-probe on structural edges" model (pane open, repo moved, tab focused).

export type ReviewTab = 'gitmap' | 'review'

const TAB_KEY = 'anakot.desktop.reviewTab'

export const $reviewTab = persistentAtom<ReviewTab>(TAB_KEY, 'review', {
  decode: raw => (raw === 'gitmap' ? 'gitmap' : 'review'),
  encode: value => value
})

/** How many commits one Gitmap load asks for (the bridge caps at 500). */
export const GITMAP_LIMIT = 200

export const $gitmapCommits = atom<AnakotGitCommit[]>([])
export const $gitmapLoading = atom(false)

let gitmapSeq = 0
let gitmapTimer: ReturnType<typeof setTimeout> | null = null

export async function refreshGitmap(): Promise<boolean> {
  if (gitmapTimer) {
    clearTimeout(gitmapTimer)
    gitmapTimer = null
  }

  const seq = (gitmapSeq += 1)
  const cwd = reviewRepoCwd()
  const review = desktopGit()?.review
  const owns = () => seq === gitmapSeq

  if (!$reviewOpen.get() || !cwd || !review) {
    if (owns()) {
      $gitmapCommits.set([])
      $gitmapLoading.set(false)
    }

    return owns()
  }

  $gitmapLoading.set(true)

  try {
    const commits = await review.log(cwd, GITMAP_LIMIT)

    if (!owns()) {
      return false
    }

    $gitmapCommits.set(commits)

    return true
  } catch {
    if (owns()) {
      $gitmapCommits.set([])
    }

    return false
  } finally {
    if (owns()) {
      $gitmapLoading.set(false)
    }
  }
}

export function scheduleGitmapRefresh(delay = 100): void {
  if (gitmapTimer) {
    clearTimeout(gitmapTimer)
  }

  gitmapTimer = setTimeout(() => {
    gitmapTimer = null
    void refreshGitmap()
  }, delay)
}

// Entering the Gitmap tab loads it; leaving it keeps the last read so a flip back
// paints instantly and then refreshes.
$reviewTab.subscribe(tab => {
  if (tab === 'gitmap' && $reviewOpen.get()) {
    void refreshGitmap()
  }
})

// The pane's repo moved under it (active session cwd or pinned tile worktree).
function onGitmapRepoMoved(): void {
  if ($reviewTab.get() !== 'gitmap' || !$reviewOpen.get()) {
    return
  }

  $gitmapCommits.set([])
  $gitmapLoading.set(true)
  scheduleGitmapRefresh()
}

$currentCwd.subscribe(() => {
  if (!$reviewScopeCwd.get()) {
    onGitmapRepoMoved()
  }
})

let prevScopeCwd = $reviewScopeCwd.get()

$reviewScopeCwd.subscribe(scope => {
  if (scope !== prevScopeCwd) {
    prevScopeCwd = scope
    onGitmapRepoMoved()
  }
})

// Turning the pane on while the Gitmap tab is already the remembered one.
let prevOpen = $reviewOpen.get()

$reviewOpen.subscribe(open => {
  if (open && !prevOpen && $reviewTab.get() === 'gitmap') {
    void refreshGitmap()
  }

  prevOpen = open
})

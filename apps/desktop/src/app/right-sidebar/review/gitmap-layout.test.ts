import { describe, expect, it } from 'vitest'

import type { AnakotGitCommit } from '@/global'

import { layoutGitmap } from './gitmap-layout'

const commit = (sha: string, parents: string[] = []): AnakotGitCommit => ({
  sha,
  parents,
  author: 'dev',
  at: 0,
  refs: [],
  subject: sha
})

describe('layoutGitmap', () => {
  it('keeps a linear history on one lane that closes at the root', () => {
    const layout = layoutGitmap([commit('c3', ['c2']), commit('c2', ['c1']), commit('c1')])

    expect(layout.columns).toBe(1)
    expect(layout.rows.map(row => row.lane)).toEqual([0, 0, 0])
    expect(layout.rows.map(row => row.outgoing)).toEqual([[0], [0], []])
    expect(layout.rows[2].incoming).toEqual([0])
    expect(layout.rows.every(row => row.forks.length === 0)).toBe(true)
  })

  it('opens a lane for a merge second parent and joins it back on the shared base', () => {
    const layout = layoutGitmap([
      commit('m', ['a', 'b']),
      commit('a', ['base']),
      commit('b', ['base']),
      commit('base')
    ])

    expect(layout.columns).toBe(2)
    expect(layout.rows.map(row => row.lane)).toEqual([0, 0, 1, 0])
    // The merge opens lane 1…
    expect(layout.rows[0].forks).toEqual([1])
    expect(layout.rows[0].outgoing).toEqual([0, 1])
    // …the second branch keeps both lanes alive, then closes its own lane on the shared parent.
    expect(layout.rows[2].outgoing).toEqual([0])
    expect(layout.rows[2].forks).toEqual([0])
    // The root closes the last lane.
    expect(layout.rows[3].outgoing).toEqual([])
  })

  it('keeps a branch that is still ahead on its own lane until it reaches its fork point', () => {
    const layout = layoutGitmap([
      commit('h2', ['h1']),
      commit('h1', ['base']),
      commit('b1', ['base']),
      commit('base')
    ])

    expect(layout.columns).toBe(2)
    expect(layout.rows[1].lane).toBe(0)
    expect(layout.rows[1].outgoing).toEqual([0])
    expect(layout.rows[2].lane).toBe(1)
    expect(layout.rows[2].forks).toEqual([0])
    expect(layout.rows[2].outgoing).toEqual([0])
    expect(layout.rows[3].lane).toBe(0)
    expect(layout.rows[3].outgoing).toEqual([])
  })

  it('starts a new lane for a commit no lane was waiting for', () => {
    const layout = layoutGitmap([commit('x1', ['y1']), commit('y1')])

    expect(layout.rows.map(row => row.lane)).toEqual([0, 0])
    expect(layout.columns).toBe(1)
  })
})

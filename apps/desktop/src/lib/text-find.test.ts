// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { clearFindMatches, collectFindMatches, paintFindMatches } from './text-find'

/** Static fixture markup only — no untrusted input reaches this innerHTML. */
function host(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.append(root)

  return root
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('collectFindMatches', () => {
  it('finds a match that straddles styled runs of one paragraph', () => {
    const root = host('<p><span>Hel</span><strong>lo</strong> world</p>')
    const matches = collectFindMatches(root, 'hello')

    expect(matches).toHaveLength(1)
    expect(matches[0]?.ranges.map(range => range.toString())).toEqual(['Hel', 'lo'])
  })

  it('matches case-insensitively and reports every occurrence in order', () => {
    const root = host('<p>Alpha beta ALPHA</p><p>alpha again</p>')
    const matches = collectFindMatches(root, 'ALPHA')

    expect(matches).toHaveLength(3)
    expect(matches.map(match => match.ranges[0]?.toString())).toEqual(['Alpha', 'ALPHA', 'alpha'])
  })

  it('never matches across a paragraph boundary', () => {
    const root = host('<p>end</p><p>Next</p>')

    expect(collectFindMatches(root, 'endNext')).toEqual([])
  })

  it('skips hidden layout copies and the find box itself', () => {
    const root = host(
      '<p>visible widget</p><div aria-hidden="true"><p>widget</p></div><div data-find-skip><input value="widget"></div>'
    )

    expect(collectFindMatches(root, 'widget')).toHaveLength(1)
  })

  it('returns nothing for an empty query', () => {
    const root = host('<p>anything</p>')

    expect(collectFindMatches(root, '')).toEqual([])
  })
})

describe('paintFindMatches', () => {
  it('leaves the document alone when the highlight API is unavailable', () => {
    const root = host('<p>widget</p>')
    const matches = collectFindMatches(root, 'widget')

    expect(() => {
      paintFindMatches(matches, 0)
      clearFindMatches()
    }).not.toThrow()
  })
})

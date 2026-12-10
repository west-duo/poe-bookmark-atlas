import { createFuzzyIndex, parseQuery } from '@west-duo/fuzzy-ko'

// The package owns normalization, token parsing and scoring. The extension owns
// group boundaries, stable ordering and the unique/corruption search policy.
export const fuzzyAlternatives = parseQuery

/**
 * Query individual tokens via the public index API, retaining scores for every
 * matching row. A token can belong to an AND/OR alternative, or be completed by
 * a unique's eligible corruption fields; a global typo cap would silently drop
 * such rows before the extension can evaluate those rules.
 *
 * Keep typo gating unrestricted here: Bookmark Atlas has historically shown
 * every matching row (not a top-N suggestion list). The library's matcher
 * still decides which tokens qualify as typos.
 */
export function createFuzzyScorer(items, fields, primary = 0) {
  const index = createFuzzyIndex(items, {
    fields,
    primary,
    separators: null,
    typoBelow: Infinity,
    typoLimit: Infinity,
  })
  const cache = new Map()
  const score = (token, item) => {
    if (!cache.has(token)) {
      cache.set(token, new Map(index.search(token).map(({ item, score }) => [item, score])))
    }
    return cache.get(token).get(item) ?? 0
  }
  const tokenScores = (tokens, item) => tokens.map((token) => score(token, item))
  const bestScore = (alternatives, item) => {
    let best = -1
    for (const tokens of alternatives) {
      const scores = tokenScores(tokens, item)
      if (scores.every((s) => s > 0)) best = Math.max(best, scores.reduce((a, b) => a + b, 0))
    }
    return best
  }
  // A prepared index can span a pane, but token score maps must not span queries.
  const clearScores = () => cache.clear()
  return { score, tokenScores, bestScore, clearScores }
}


/**
 * 같은 문구가 수많은 고유의 속성/타락 풀에 들어 있는 경우, 문구 자체를 한 번만 색인한다.
 * 한 토큰의 행 점수는 각 필드 점수 중 최대이므로, 항목별 자신의 문구 목록에서만 최대를 구한다.
 * primary 필드 유무는 별도 색인으로 구분한다. 이 함수에는 primary 또는 일반 필드만 전달한다.
 * 실제 점수·오타 판정은 모두 공용 패키지에 위임한다.
 */
export function createSharedFieldScorer(items, fields, primary = 0) {
  const byItem = new Map()
  const texts = new Set()
  for (const item of items) {
    const values = [...new Set(fields(item).filter((v) => typeof v === 'string' && v.length))]
    byItem.set(item, values)
    for (const value of values) texts.add(value)
  }
  const scorer = createFuzzyScorer([...texts], (text) => [text], primary)
  const tokenScores = (tokens, item) => tokens.map((token) => {
    let best = 0
    for (const text of byItem.get(item) ?? []) best = Math.max(best, scorer.score(token, text))
    return best
  })
  return { tokenScores, clearScores: scorer.clearScores }
}

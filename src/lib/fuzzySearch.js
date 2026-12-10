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
  return { tokenScores, bestScore }
}

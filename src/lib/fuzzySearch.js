// fuzzySearch.js — 패널 검색 공용 퍼지 매처 (속성 목록·고유 목록·고유 풀 찾기·북마크/히스토리 검색)
//
// 원본: poe-loot-overlay(미러 아틀라스) src/shared/poe1/map-affix-search.ts
//       develop d9568b7b415da701c9fb5b1221ba0d682e741ced (#605) 에서 옮겼다(2026-12-08).
//       두 벌을 맞출 때는 matchToken 을 원본과 나란히 대조한다. 여기서 바꾼 것:
//       - TypeScript → JS(JSDoc). 강조 범위(ranges·affixMatchParts)는 이 확장이 쓰지 않아 옮기지 않았다.
//       - 검색어 조각 앞 `~`(거래소 퍼지 접두사 습관)를 떼어 낸다 — 옛 검색이 그랬다.
//       - 점수 함수는 필드 배열을 받는다(fuzzyScore). 앞쪽 primary 개 필드(이름 등)에 +8 은 원본과 같다.
//
// 찾는 방식(조각마다): 숫자 조각은 같은 수 → 띄어쓰기 무시 포함(전체 100·앞 90·중간 80)
//   → 초성·글자 사이 빠짐(65 − 빠진 글자 수) → 3글자 이상이면 낱말 하나와 오타 하나(35).
// 띄어 쓴 조각은 모두 어딘가 맞아야 한다(AND). 쉼표·`|` 로 나눈 덩어리는 「또는」이다 — 행 점수는 덩어리 중 가장 높은 것
// (미러 아틀라스 StashAffixPalette.vue 의 SEPARATOR·alternatives 와 같다, 사용자 결정 2026-12-08).
import { distance } from 'fastest-levenshtein'

/** 「또는」 구분자 — 쉼표를 먼저 안내한다(`|` 를 소문자 l·대문자 I 로 읽거나 칠 줄 모르는 사용자가 많다). */
export const SEPARATOR = /[|,]/

const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
function initialOf(char) {
  const index = char.charCodeAt(0) - 0xac00
  return index >= 0 && index < 11172 ? initials[Math.floor(index / 588)] : char
}

const normalize = (value) => String(value ?? '').normalize('NFC').toLowerCase().trim()

/** 검색어 → 조각. 빈 검색어는 빈 배열. @param {string} query @returns {string[]} */
export const fuzzyTokens = (query) => normalize(query).split(/\s+/).map((p) => p.replace(/^~+/, '')).filter(Boolean)

/** 검색어 → 「또는」 덩어리마다의 조각. 빈 덩어리(`화염,,`)는 버린다. @param {string} query @returns {string[][]} */
export const fuzzyAlternatives = (query) => String(query ?? '').split(SEPARATOR).map(fuzzyTokens).filter((t) => t.length)

/**
 * 「또는」 덩어리 중 가장 잘 맞는 점수. 하나도 안 맞으면 -1.
 * @param {string[][]} alternatives fuzzyAlternatives 결과 @param {Array<string|null|undefined>} fields @param {number} [primary]
 */
export const fuzzyBestScore = (alternatives, fields, primary = 0) =>
  Math.max(-1, ...alternatives.map((tokens) => fuzzyScore(tokens, fields, primary)))

/**
 * 조각 하나가 필드에 맞는 정도. 맞지 않으면 0. 필드는 normalize 된 글이어야 한다.
 * @param {string} token @param {string} field @returns {number}
 */
function matchToken(token, field) {
  if (!token) return 0
  if (/^\d+(?:\.\d+)?%?$/.test(token)) {
    for (const hit of field.matchAll(/\d+(?:\.\d+)?%?/g)) {
      if (hit[0] === token || hit[0] === token + '%') return 80
    }
    return 0
  }
  const compact = field.replace(/\s/g, '')
  const direct = compact.indexOf(token)
  if (direct >= 0) return compact === token ? 100 : direct === 0 ? 90 : 80
  if (/\d/.test(token)) return 0
  const matches = (needle, char) => needle === char || needle === initialOf(char)
  let best = 0
  for (let start = 0; start <= compact.length - token.length; start++) {
    if (!matches(token[0], compact[start])) continue
    const indexes = [start]
    for (let i = start + 1; indexes.length < token.length && i < Math.min(compact.length, start + token.length + 8); i++) {
      if (matches(token[indexes.length], compact[i])) indexes.push(i)
    }
    if (indexes.length !== token.length) continue
    const gaps = indexes[indexes.length - 1] - start + 1 - token.length
    const score = 65 - gaps
    if (best >= score) continue
    best = score
    if (!gaps) break
  }
  if (best || token.length < 3) return best
  for (const word of field.matchAll(/\S+/g)) {
    if (Math.abs(word[0].length - token.length) <= 1 && distance(token, word[0]) <= 1) return 35
  }
  return 0
}

/**
 * 조각 하나가 필드들 중 가장 잘 맞는 점수. 앞쪽 primary 개 필드(이름 등)에서 맞으면 +8. 없으면 0.
 * @param {string} token @param {string[]} normFields normalize 된 필드 @param {number} primary
 */
function bestOf(token, normFields, primary) {
  let score = 0
  normFields.forEach((field, index) => {
    const s = matchToken(token, field)
    if (s) score = Math.max(score, index < primary ? s + 8 : s)
  })
  return score
}

/**
 * 조각마다 필드 중 가장 잘 맞는 점수를 더한다. 한 조각이라도 어디에도 없으면 -1.
 * 앞쪽 primary 개 필드(이름 등)에서 맞으면 +8 — 이름 일치가 문구 일치보다 위에 온다.
 * @param {string[]} tokens fuzzyTokens 결과
 * @param {Array<string|null|undefined>} fields
 * @param {number} [primary]
 * @returns {number}
 */
export function fuzzyScore(tokens, fields, primary = 0) {
  const norm = fields.map(normalize)
  let total = 0
  for (const token of tokens) {
    const score = bestOf(token, norm, primary)
    if (!score) return -1
    total += score
  }
  return total
}

/**
 * 조각마다 점수(맞지 않으면 0)를 그대로 낸다 — 일부 조각을 다른 필드 묶음에서 마저 찾을 때 쓴다.
 * @param {string[]} tokens @param {Array<string|null|undefined>} fields @param {number} [primary]
 * @returns {number[]}
 */
export function fuzzyTokenScores(tokens, fields, primary = 0) {
  const norm = fields.map(normalize)
  return tokens.map((t) => bestOf(t, norm, primary))
}

// src/lib/uniqueList.js
// 고유 아이템 속성 — uniqueMods.<game>.json(빌드: scripts/build-unique-table.mjs)을 속성 목록 창의 「고유」 모드가 쓰는 모양으로.
// DOM 을 모르고 네트워크를 타지 않는다.
//
// 표 한 항목: { n: 이름, b: 베이스, c: 유형|null, x?: 1(타락 고유), i?/f?/m?/mf?: [줄] }
//   줄: { t: 문구, id?: 거래소 조건, alt?: [후보 id], v?: [[최소,최대], …], k?: 'r'(무작위 풀 자리),
//         p?: [{t, id?, alt?, all?, v?}] 무작위 풀(all = 두 줄짜리 속성의 조건 둘), r?: 무작위로 붙는 개수,
//         o?: 1(빌드 때 거래소 매물에서 본 속성), was?: 목록에 고정처럼 적혀 있던 변형 문구 }

import { displayText } from './uniqueObserved.js'
import { fuzzyAlternatives, createFuzzyScorer, createSharedFieldScorer } from './fuzzySearch.js'

/** 고른 PoE2 고유의 타락 후보. 거래소 조건과 값은 비고유 속성 목록과 같은 부위 표에서 읽는다. */
export function uniqueCorruptionLines(entry, { affixes, statMap, ilvlMax = null }) {
  const gear = affixes?.[entry?.c]
  if (!gear) return []
  const base = gear.b?.find((b) => b.n === entry.b)
  const lines = []
  // xc는 티어 칩에 실리지 않는 타락(면역 등)이다. 두 목록 모두 같은 베이스의 타락 풀을 쓴다.
  for (const [id, mod] of Object.entries({ ...gear.x, ...gear.xc })) {
    if (base && !base.k?.x?.includes(id)) continue
    if (mod.bases && !mod.bases.includes(entry.b)) continue
    const rows = mod.r.filter((r) => ilvlMax == null || r.l <= ilvlMax)
    const text = statMap?.[id]
    if (!rows.length || typeof text !== 'string') continue
    const v = rows.every((r) => r.v?.length) ? rows[0].v.map((_, i) => {
      const values = rows.flatMap((r) => r.v[i])
      return [Math.min(...values), Math.max(...values)]
    }) : null
    lines.push({ id, t: displayText(text, v), v, valued: text.includes('#') })
  }
  return lines
}

/** 필수 타락은 타락 매물로 좁힌다. 후보는 같은 개수 그룹에 다른 조건도 들어갈 수 있다. */
export function uniqueMiscFilters(items, result) {
  if (result) {
    const present = new Set(result.added ?? [])
    for (const skip of result.skipped ?? []) if (skip.reason === 'have') present.add(skip.id)
    items = items.filter((item) => present.has(item.id))
  }
  const misc = {}
  if (items.some((item) => item.mutated)) {
    const needsMutation = items.some((item) => item.mutated && item.role !== 'or')
      || !items.some((item) => !item.mutated && item.role === 'or')
    if (needsMutation) misc.mutated = 'true'
    else misc.relaxMutated = true
  }
  if (items.some((item) => item.corrupted && item.role === 'and')) misc.corrupted = 'true'
  else if (items.some((item) => item.corrupted)) misc.relaxCorrupted = true
  return Object.keys(misc).length ? misc : null
}

/** 줄 종류 — 기본 속성 · 고정 속성 · 바알 함양 속성 · 함양판에 적힌 고정 속성 */
export const LINE_KINDS = ['i', 'f', 'm', 'mf']
// 넣는 쪽(stat-adder.js ID_RE)이 받는 조건 id 모양 — 이 밖의 것은 고르게 두면 조용히 빠진다.
// 선택형 조건은 거래소 목록이 옵션마다 `|번호` 를 붙인 id 로 준다(`explicit.stat_264262054|8` 「수은의 유산」).
const TRADE_ID = /^[a-z]+\.[a-z0-9_]+(?:\|\d+){0,2}$/

/**
 * 고를 수 있는 줄인가, 아니면 왜 못 고르나.
 * - `ok`     거래소 조건 하나에 이어짐
 * - `const`  고정·기본 속성인데 값이 하나뿐 — 모든 매물에 똑같이 붙는다. 고를 수는 있다(붙었는지만 본다, 사용자 요청 2026-09-24)
 * - `alt`    문구가 같은 거래소 조건이 둘 이상 — 고르면 후보 조건을 모두 넣어 **둘 중 하나**가 붙은 매물을 찾는다
 *            (한 아이템에 같은 문구의 조건이 둘 다 붙지는 않는다)
 * - `pair`   두 줄짜리 풀 속성(`all` — 태어나지 않은 리치 「카오스 피해 … / 저주를 건 적의 카오스 저항 …」) — 두 조건을 모두 필수로 넣는다
 * - `random` 무작위 풀 자리표시(「[3 Random Socket Modifiers]」) — 풀(`p`)이 있으면 풀의 줄을 고른다
 * - `option` 표의 줄이 선택형 조건 하나(`explicit.stat_3418580811|21`)에 이어진 것 — poe2db 가 변형 하나만 적어서
 *            (영웅적인 비극은 보라나·메드베드·올로스 중 하나가 붙는다) 고르면 다른 변형 매물이 조용히 빠진다(독립 검토 2026-09-24).
 *            풀의 줄(`pool`)은 거래소 목록에서 옵션마다 가려낸 것이라 해당하지 않는다.
 * - `none`   거래소 조건을 찾지 못함
 * @returns {'ok'|'const'|'alt'|'pair'|'random'|'option'|'none'}
 */
export function lineState(line, kind) {
  if (!line) return 'none'
  if (line.k === 'r') return 'random'
  if (!line.id && line.all?.length) return line.all.every((id) => TRADE_ID.test(id)) ? 'pair' : 'none'
  if (!line.id) return line.alt?.length && line.alt.every((id) => TRADE_ID.test(id)) ? 'alt' : 'none'
  if (!TRADE_ID.test(line.id)) return 'none'
  if (line.id.includes('|') && !line.pool) return 'option'
  if (kind !== 'm' && kind !== 'corrupted' && isConstant(line)) return 'const'
  return 'ok'
}

/** 고를 수 있는 상태 */
export const pickable = (state) => state === 'ok' || state === 'const' || state === 'alt' || state === 'pair'

/** 값 자리가 모두 한 값인가(`50% 증가`). 값 자리가 없는 줄(「항상 명중」)도 모든 매물에 같다 — 문구에 범위가 보이는데 값을 못 읽은 줄은 아니다. */
function isConstant(line) {
  if (!Array.isArray(line.v) || !line.v.length) return !/\([-+]?[\d.]+-[-+]?[\d.]+\)/.test(line.t ?? '')
  return line.v.every((slot) => Array.isArray(slot) && slot[0] === slot[1])
}

/**
 * 거래소 칸에 넣을 값의 범위 안내 — 값 자리가 둘이면(「물리 피해 (10-15)~(21-26) 추가」) 거래소는 **평균**으로 거른다.
 * @returns {{min:number, max:number}|null}
 */
export function lineRange(line) {
  const v = Array.isArray(line?.v) ? line.v.filter((s) => Array.isArray(s) && s.length === 2) : []
  if (!v.length) return null
  if (v.length === 1) return { min: Math.min(v[0][0], v[0][1]), max: Math.max(v[0][0], v[0][1]) }
  // 두 자리(추가 피해 최소~최대) — 거래소 값은 두 수의 평균이다
  const avg = (i) => (v[0][i] + v[1][i]) / 2
  return { min: Math.min(avg(0), avg(1)), max: Math.max(avg(0), avg(1)) }
}

/**
 * 사용자가 친 값 → 거래소 값. 빈칸·숫자가 아닌 것은 버린다. 남는 게 없으면 null(조건만 넣는다).
 * @param {{min?:string|number, max?:string|number}} input
 */
export function cleanLineValue(input) {
  const out = {}
  for (const k of ['min', 'max']) {
    const raw = input?.[k]
    if (raw === '' || raw == null) continue
    const n = Number(raw)
    if (Number.isFinite(n)) out[k] = n
  }
  return Object.keys(out).length ? out : null
}

const byName = (a, b) => a.n.localeCompare(b.n, 'ko')

/**
 * 고유 목록 — 검색어가 없으면 그 유형의 고유만, 있으면 **모든 유형**에서 찾는다(이름으로 찾는 사람이 유형을 먼저 고르지 않는다).
 * 검색은 속성 목록과 같은 퍼지 매처(fuzzySearch.js)다: 띄어 쓴 조각마다 이름·베이스·속성 문구 어딘가에 맞으면 맞는다
 * (순서 무관, 공백 무시, 초성·글자 빠짐·공용 패키지 오타 매칭). 쉼표·`|` 로 나누면 「또는」. 「함양」(PoE1 은 「삿된」) 조각은 변이 속성이 있는 고유에 맞는다.
 * 정렬: 지금 유형 → 이름에 맞음 → 본래 속성까지 일치(타락 후보로만 맞은 것은 뒤) → 맞은 정도(이름 일치에 가산) → 가나다.
 * @param {{u:Array<object>}|null} table
 * @param {string} term
 * @param {string|null} cls
 * @param {string} [mutationWord] 변이 속성이 있는 고유에 맞는 검색 조각(mutationWords(game).short)
 * @param {(entry:object)=>object[]} [corruptionForUnique] 같은 베이스·레벨에서 화면에 표시할 타락 줄
 * @returns {Array<object>} 표 항목
 */
export function findUniques(table, term, cls, mutationWord = '함양', corruptionForUnique) {
  const all = Array.isArray(table?.u) ? table.u : []
  const alts = fuzzyAlternatives(term)
  if (!alts.length) return all.filter((e) => cls && e.c === cls).sort(byName)
  // 호출마다 별도 색인을 쓰는 공개 함수는 기존의 항목별 지연 콜백 규칙을 유지한다.
  const ownScorer = createFuzzyScorer(all, uniqueFields(mutationWord), 1)
  const nameScorer = createFuzzyScorer(all, (e) => [e.n])
  return rankUniques(all, alts, cls, ownScorer, nameScorer, corruptionForUnique
    ? (e) => createFuzzyScorer([e], () => corruptionForUnique(e).map((line) => line.t))
    : null)
}

const uniqueFields = (mutationWord) => (e) => [
  e.n, e.b,
  ...LINE_KINDS.flatMap((k) => (e[k] ?? []).flatMap((l) => [l.t, l.was ?? ''])),
  e.m?.length ? mutationWord : '',
]

/**
 * 팝오버 한 개의 불변 표 및 거래소/아이템 레벨로 고정한 타락 콜백만 쓴다.
 * 클래스 선택은 검색 범위가 아니라 순위/빈 검색에서만 쓰이므로 색인을 다시 만들지 않는다.
 * 다른 표·타락 범위는 반드시 새 finder를 만들고, 닫을 때 clear()로 색인 참조를 끊는다.
 * 빈 검색에서는 색인을 만들지 않는다. 토큰별 점수 표는 매 검색이 끝나면 버린다.
 */
export function createPreparedUniqueFinder(table, mutationWord = '함양', corruptionForUnique) {
  const all = Array.isArray(table?.u) ? table.u : []
  let otherScorer = null
  let nameScorer = null
  let corruptionScorer = null
  const clear = () => { otherScorer = null; nameScorer = null; corruptionScorer = null }
  const find = (term, cls) => {
    const alts = fuzzyAlternatives(term)
    if (!alts.length) return all.filter((e) => cls && e.c === cls).sort(byName)
    try {
      // 이름 칸은 primary=1, 나머지는 primary=0. 같은 문구를 수백 번 색인하지 않는다.
      nameScorer ??= createSharedFieldScorer(all, (e) => [e.n], 1)
      const fields = uniqueFields(mutationWord)
      otherScorer ??= createSharedFieldScorer(all, (e) => fields(e).slice(1))
      const ownScorer = {
        tokenScores: (tokens, e) => {
          const names = nameScorer.tokenScores(tokens, e)
          const others = otherScorer.tokenScores(tokens, e)
          return names.map((score, i) => Math.max(score, others[i]))
        },
      }
      // 화면 콜백은 부위/베이스/레벨 조건이 이미 고정된 순수 함수다.
      // 처음 본래 필드에 없는 조각을 만났을 때만 전체 타락 색인을 만들고, 항목별 점수는 서로 공유하지 않는다.
      const corruption = corruptionForUnique ? () => {
        corruptionScorer ??= createSharedFieldScorer(all, (e) => (corruptionForUnique(e) ?? []).map((line) => line.t))
        return corruptionScorer
      } : null
      return rankUniques(all, alts, cls, ownScorer, nameScorer, corruption)
    } finally {
      otherScorer?.clearScores()
      nameScorer?.clearScores()
      corruptionScorer?.clearScores()
    }
  }
  return { find, clear }
}

function rankUniques(all, alts, cls, ownScorer, nameScorer, createCorruptionScorer) {
  const intrinsicHits = new Set()
  const nameHits = new Set()
  const scores = new Map()
  for (const e of all) {
    // 이름(첫 필드 — 맞으면 +8) · 베이스 · 속성 문구. 베이스까지 가산하면 「화려한 건틀릿」 같은 베이스 일치가 이름 일치와 동점이 된다. was — 매물 관찰로 무작위 풀이 된 줄의 원래 문구(「시작 지점」 · 「칼구르」로도 찾게)
    let corruption = null // 타락 줄은 필요할 때 한 번만 만든다
    // 「또는」 덩어리마다 따로 맞춰 보고 가장 높은 것을 쓴다. 본래 속성만으로 맞은 덩어리가 있으면 「본래 일치」다.
    let best = -1
    let intrinsic = false
    for (const tokens of alts) {
      const own = ownScorer.tokenScores(tokens, e)
      let total = own.reduce((s, x) => s + x, 0)
      const ownAll = own.every((x) => x > 0)
      if (!ownAll) {
        if (!createCorruptionScorer) continue
        corruption ??= createCorruptionScorer(e)
        const extra = corruption.tokenScores(tokens.filter((_, i) => !own[i]), e)
        if (extra.some((x) => !x)) continue
        total += extra.reduce((s, x) => s + x, 0)
      }
      if (ownAll) intrinsic = true
      if (nameScorer.tokenScores(tokens, e).every((s) => s > 0)) nameHits.add(e)
      best = Math.max(best, total)
    }
    if (best < 0) continue
    if (intrinsic) intrinsicHits.add(e)
    scores.set(e, best)
  }
  return [...scores.keys()].sort((a, b) => (b.c === cls) - (a.c === cls) || nameHits.has(b) - nameHits.has(a) || intrinsicHits.has(b) - intrinsicHits.has(a) || scores.get(b) - scores.get(a) || byName(a, b))
}

/** 표 항목의 유일한 표식 — 이름이 같은 고유가 베이스만 다를 수 있어 둘을 잇는다. */
export const uniqueKey = (e) => `${e.n}\u0000${e.b}`

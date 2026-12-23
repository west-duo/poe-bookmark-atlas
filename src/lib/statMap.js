import { normalizeTradeText } from './statTextNorm.js'

/** @param {any} payload /api/trade(2)/data/stats 응답 @returns {Record<string,string>} */
export function buildStatMap(payload) {
  const map = {}
  const groups = Array.isArray(payload?.result) ? payload.result : []
  for (const g of groups) {
    for (const e of g?.entries ?? []) {
      if (e?.id && typeof e.text === 'string') map[e.id] = e.text
    }
  }
  return map
}

/**
 * 갈래(id 앞부분: explicit · implicit · enchant …)별 문구 → stat id. 같은 문구가 여러 갈래에 있어 갈래를 아는 줄은 이걸로 찾는다.
 * 한 갈래 안에서 문구가 겹치면 먼저 온 것을 쓴다(buildStatIdIndex 와 같다).
 * @param {Record<string,string>} statMap id → text
 * @returns {Map<string, Map<string,string>>}
 */
export function buildStatIdGroups(statMap) {
  const groups = new Map()
  for (const [id, text] of Object.entries(statMap ?? {})) {
    if (typeof text !== 'string') continue
    const group = id.slice(0, id.indexOf('.'))
    if (!groups.has(group)) groups.set(group, new Map())
    const key = normalizeTradeText(text)
    if (!groups.get(group).has(key)) groups.get(group).set(key, id)
  }
  return groups
}

/**
 * 문구 → stat id 역방향 색인. 거래소 화면의 능력치 행에는 id 가 없어서, 보이는 이름으로 되찾는다.
 * 같은 문구가 둘 이상인 경우(PoE2 기준 3,074개 중 23개)는 먼저 온 것을 쓴다 — 거래소 목록 자체가
 * 구분되지 않는 항목이라 어느 쪽을 골라도 사용자가 보는 문구는 같다.
 * @param {Record<string,string>} statMap id → text
 * @returns {Map<string,string>} 정규화 문구 → id
 */
export function buildStatIdIndex(statMap) {
  const index = new Map()
  for (const [id, text] of Object.entries(statMap ?? {})) {
    if (typeof text !== 'string') continue
    const key = normalizeTradeText(text)
    if (!index.has(key)) index.set(key, id)
  }
  return index
}

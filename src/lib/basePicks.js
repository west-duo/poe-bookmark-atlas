// src/lib/basePicks.js
// 「원하는 베이스만」 — 고른 베이스를 거래소 고정 속성 조건으로 바꾸는 규칙(사용자 요청 2026-12-22).
//
// 거래소에는 「이 베이스들 중 하나」를 고르는 칸이 없다. 대신 베이스마다 고정 속성이 다르므로, 고른 베이스의 고정 속성을
// 「하나 이상」 그룹(최소 1)에 넣으면 그 베이스들만 남는다. 수치는 넣지 않는다(사용자 결정) — 고정 속성이 붙어 있기만 하면 걸린다.
// 그래서 고정 속성이 같은 베이스(철제 반지와 역학 반지)는 가르지 못하고 함께 나온다 — 화면이 「같이 나옴」으로 알린다.
//
// 표: baseImplicits.<game>.json — { <부위>: [{ n: 이름, t: [고정 속성 문장], l: [[조건 id, …], …] }] } (scripts/build-base-implicits.mjs)

/** 이 부위의 베이스 목록. 표가 없거나 고를 베이스가 둘 미만이면 빈 배열 — 고를 뜻이 없다. */
export function baseImplicitsFor(table, cls) {
  const list = cls && table && Object.hasOwn(table, cls) ? table[cls] : null
  return Array.isArray(list) && list.filter((b) => b.l.length).length >= 2 ? list : []
}

/** 이 부위에서 베이스를 고르는 데 쓰는 조건 id 전부 — 거래소에 이미 있는 베이스 그룹을 알아보는 데 쓴다. */
export function baseImplicitIds(list) {
  return [...new Set(list.flatMap((b) => b.l.flat()))]
}

/**
 * 고른 베이스 → 넣을 조건 id 와, 고르지 않았는데 함께 나오는 베이스.
 * 고정 속성이 여러 줄인 베이스는 다른 베이스와 가장 덜 겹치는 한 줄만 쓴다 — 하나면 충분하고, 더 넣으면 딸려 오는 베이스만 는다.
 * 고르지 않은 베이스와 겹치는 수가 같으면 부위 전체에서 더 드문 줄 — 「호신부 슬롯」처럼 표 밖의 베이스에도 붙을 수 있는 흔한 줄을 피한다.
 * @param {Array<{n:string,t:string[],l:string[][]}>} list baseImplicitsFor 결과
 * @param {Set<number>} picked 고른 칸의 순번
 * @returns {{ids:string[], together:Set<number>}}
 */
export function basePicksOf(list, picked) {
  const ids = new Set()
  const having = (line) => list.flatMap((b, i) => (b.l.flat().some((id) => line.includes(id)) ? [i] : []))
  for (const i of [...picked].sort((a, b) => a - b)) {
    const lines = list[i]?.l ?? []
    if (!lines.length) continue
    const best = lines.map((line) => { const all = having(line); return { line, extra: all.filter((x) => !picked.has(x)).length, all: all.length } })
      .reduce((a, b) => (b.extra - a.extra || b.all - a.all) < 0 ? b : a)
    for (const id of best.line) ids.add(id)
  }
  const together = new Set()
  list.forEach((b, i) => { if (!picked.has(i) && b.l.flat().some((id) => ids.has(id))) together.add(i) })
  return { ids: [...ids], together }
}

// src/lib/weightSum.js
// 속성 목록 창의 「가중 합계로 넣기」 — 체크한 속성을 거래소 「가중 합계」 그룹 하나에 넣는 값 규칙(사용자 요청 2026-12-14).
// 거래소는 그룹 안 조건마다 value.weight 를 곱해 더한 합이 그룹의 min~max 안인 아이템을 찾는다
// (조건 값 형식은 conditionSet.js 가 이미 보존하는 { weight } — test/conditionSet.test.js).

const LIMIT = 1000

/** 가중치 칸 글자 → 숫자. 비우면 1. 0·숫자 아님·너무 큰 값은 null(넣지 않음). 음수는 받는다 — 「이 속성은 감점」에 쓴다. */
export function parseWeight(text) {
  const s = String(text ?? '').trim()
  if (s === '') return 1
  const n = Number(s)
  return Number.isFinite(n) && n !== 0 && Math.abs(n) <= LIMIT * 100 ? n : null
}

/** 합계 최소 칸 글자 → 숫자 또는 null(비움 = 최소 없음). */
export function parseWeightMin(text) {
  const s = String(text ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) && Math.abs(n) <= LIMIT * 100000 ? n : null
}

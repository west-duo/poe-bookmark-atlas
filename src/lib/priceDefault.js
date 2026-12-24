// src/lib/priceDefault.js
// 「즉시 구입 가격」 화폐 칸의 기본값 — 새 검색 화면에서 거래소 기본(엑잘티드 오브 상당 아이템) 대신 쓸 옵션.
//
// 왜 필요한가(사용자 제보 2026-12-14): PoE2 거래소의 기본값 「엑잘티드 오브 상당 아이템」은 다른 화폐로 올린 매물을
// 거래소 환율로 엑잘 값에 맞춰 함께 보여 준다. 그 환율이 실제 시세와 어긋난 화폐(기회의 오브 등)가 엑잘 한 개보다
// 싸게 보여 정렬 맨 위를 차지한다. 엑잘·신성으로만 묶으면 그 매물이 빠진다.
//
// 옵션 id 는 거래소 API(`/api/trade2/data/filters` 의 trade_filters.price)가 주는 그대로다(2026-12-14 카카오 실측):
//   null 엑잘티드 오브 상당 아이템 · exalted_divine 엑잘티드 오브 및 신성한 오브 · exalted 엑잘티드 오브 · divine 신성한 오브
// 표시 글자는 그 호스트의 언어로 거래소가 그린다 — 여기 라벨은 설정 화면에서만 쓴다.
// PoE1 은 기본이 카오스 기준이라 옵션 체계가 다르다 — 이 설정은 PoE2 에서만 쓴다.

import { decodeSelfContainedId } from './tradeSearch.js'

export const PRICE_DEFAULT_KEY = 'uiPriceCurrency'

/** 설정 화면의 선택지. id null = 거래소 기본 그대로(우리가 손대지 않는다). */
export const PRICE_DEFAULT_CHOICES = [
  { id: null, label: '거래소 기본' },
  { id: 'exalted', label: '엑잘티드' },
  { id: 'exalted_divine', label: '엑잘·신성' },
  { id: 'divine', label: '신성' },
]

const ALLOWED = new Set(PRICE_DEFAULT_CHOICES.map((c) => c.id).filter(Boolean))

/** 저장값을 믿지 않고 거른다 — 모르는 값이면 null(거래소 기본). */
export function normalizePriceDefault(v) {
  return typeof v === 'string' && ALLOWED.has(v) ? v : null
}

/** 거래소 주소를 경로 조각과 `?q=` 여부로. 주소가 아니면 null. */
function searchParts(href) {
  try {
    const u = new URL(String(href))
    return { parts: u.pathname.split('/').filter(Boolean), hasQ: u.searchParams.has('q') }
  } catch (_) { return null }
}

/**
 * 검색을 담아 연 주소인가 — 북마크·히스토리·공유 주소(검색 id) 또는 `?q=`.
 * 그 검색의 결과가 화면에 나오므로, 화폐 칸만 바꾸면 보이는 결과와 조건이 어긋난다.
 */
export function isOpenedSearch(href) {
  const p = searchParts(href)
  return !!p && p.parts[1] === 'search' && (p.hasQ || p.parts.length > 4)
}

/**
 * 아무 조건도 담지 않은 **새 검색 화면**의 주소인가 — `/trade2` · `/trade2/search` · `/trade2/search/poe2/<리그>`.
 * ⚠ 지금 주소가 아니라 **페이지를 열 때의 주소**를 넘길 것 — 거래소가 새 화면에도 곧바로 `H4sI…` 를 붙인다.
 */
export function isFreshSearchPage(href, game) {
  if (game !== 'poe2') return false
  const p = searchParts(href)
  if (!p || p.hasQ || p.parts[0] !== 'trade2' || p.parts.length > 4) return false
  if (p.parts.length > 1 && p.parts[1] !== 'search') return false
  return p.parts.length <= 2 || p.parts[2] === 'poe2'
}

/**
 * 거래소가 새 화면에 붙이는 **빈 조건** 주소인가 — `/trade2/search/poe2/<리그>/H4sI…` 를 풀어 조건이 하나도 없는지 본다.
 * 저장된 빈 검색과 글자가 같으므로, 이미 열려 있던 페이지에서 화면만 옮겨 왔을 때에만 쓴다.
 */
export async function isBlankSearchPage(href) {
  const p = searchParts(href)
  if (!p || p.hasQ || p.parts[0] !== 'trade2' || p.parts[1] !== 'search' || p.parts[2] !== 'poe2' || p.parts.length !== 5) return false
  const q = await decodeSelfContainedId(p.parts[4])
  if (!q || typeof q !== 'object') return false
  return Object.entries(q).every(([k, v]) => k === 'status' ||
    (k === 'stats' && Array.isArray(v) && v.every((g) => Array.isArray(g?.filters) && g.filters.length === 0)))
}

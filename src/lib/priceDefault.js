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

/**
 * 아무 조건도 열지 않은 **새 검색 화면**인가 — `/trade2/search/poe2/<리그>` 까지만 있고 검색 id·`?q=` 가 없다.
 * 저장된 검색(북마크·히스토리·공유 주소)은 그 검색의 결과가 이미 화면에 있어, 화폐 칸만 바꾸면 보이는 결과와
 * 조건이 어긋난다. 그래서 새 화면에서만 기본값을 넣는다.
 */
export function isFreshSearchPage(href, game) {
  if (game !== 'poe2') return false
  let u
  try { u = new URL(String(href)) } catch (_) { return false }
  if (u.searchParams.has('q')) return false
  const parts = u.pathname.split('/').filter(Boolean)
  // ['trade2','search','poe2'] 또는 ['trade2','search','poe2','<리그>']
  if (parts[0] !== 'trade2' || parts[1] !== 'search' || parts[2] !== 'poe2') return false
  return parts.length <= 4
}

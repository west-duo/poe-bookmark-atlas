// src/content/price-default.js (ISOLATED)
// 새 검색 화면에서 「즉시 구입 가격」 화폐 칸을 사용자가 고른 기본값으로 바꾼다 — 규칙은 src/lib/priceDefault.js.
//
// 실제로 바꾸는 것은 MAIN world 의 stat-adder.js(kind 'set-price-option')다. 콘텐츠 스크립트는 Vue 인스턴스를
// 볼 수 없어서, 유형·희귀도 드롭다운을 바꿀 때와 같은 길(거래 필터 그룹 컴포넌트의 updateFilter)을 쓴다.
// 거래소가 스스로 고른 것과 결과가 같고 검색은 돌지 않는다.
//
// 새 화면인지는 **페이지를 열 때의 주소**로 정한다. 거래소는 새 화면에도 필터를 그리는 순간 빈 조건을 담은 `H4sI…` 를
// 주소에 붙이고, 조건을 바꿀 때마다 주소를 따라 바꾼다(2026-12-24 카카오 실측). 지금 주소를 보면 새 화면이
// 저장된 검색처럼 보인다 — 새 화면 8번 중 4번만 바뀌던 원인이다.
//
// 덮지 않는 것: 화폐 칸이 이미 다른 값이거나 최소·최대에 숫자가 있으면 그대로 둔다(MAIN 쪽에서 다시 확인).
// 한 화면에서 한 번만 넣는다 — 사용자가 「엑잘티드 오브 상당」으로 되돌리거나 뒤로 가도 다시 바꾸지 않는다.
// 거래소의 「지우기」는 새 검색을 시작하는 것이라 다시 한 번 넣는다.

import { PRICE_DEFAULT_KEY, normalizePriceDefault, isFreshSearchPage, isOpenedSearch, isBlankSearchPage } from '../lib/priceDefault.js'

const RETRY_MS = 400
const MAX_TRIES = 15 // 약 6초 — 거래소가 필터 그룹을 그릴 때까지

/** 이 페이지를 열 때의 주소 — 거래소가 history 로 바꾼 뒤에도 남아 있다. */
const loadedHref = () => {
  try { return performance.getEntriesByType('navigation')[0]?.name || location.href } catch (_) { return location.href }
}

export function initPriceDefault(game) {
  if (game !== 'poe2') return
  const loaded = loadedHref()
  const openedSearch = isOpenedSearch(loaded) // 북마크·히스토리·공유 주소로 연 페이지
  let wanted = null
  let fresh = isFreshSearchPage(loaded, game) // 아직 검색하지 않은 새 화면
  let searched = false
  let done = false // 이 화면에서 이미 처리했다
  let applied = null // 이 화면에 우리가 넣어 둔 값 — 설정을 바꿀 때 사용자가 고른 값과 가른다
  let timer = null
  let reqSeq = 0
  let validFrom = 1 // 이 번호부터의 답만 받는다 — 설정을 바꾸거나 지우기 전에 부탁한 것의 늦은 답을 버린다

  // 답이 「그룹이 아직 없음」이거나 아예 없으면(MAIN 쪽이 아직 안 떴다) 잠시 뒤 다시 부탁한다.
  const apply = (tries = 0) => {
    clearTimeout(timer)
    if (wanted === applied || !fresh || done) return
    if (tries + 1 < MAX_TRIES) timer = setTimeout(() => apply(tries + 1), RETRY_MS)
    window.postMessage({ __baSource: 'ba-content', kind: 'set-price-option', reqId: ++reqSeq, option: wanted, from: applied }, location.origin)
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return
    const d = e.data
    if (!d || d.__baSource !== 'ba-bridge') return
    if (d.kind === 'price-option-set') {
      // 마지막 부탁의 답만 받으면 안 된다 — 값을 넣으면 주소가 바뀌어, 「바꿈」 답이 오기 전에 다음 부탁이 나간다.
      if (done || !(d.reqId >= validFrom) || d.status === 'no-group') return
      done = true // 바꿈·이미 다른 값·옵션 없음 — 이 화면에서 끝
      if (d.status === 'set') applied = wanted
      clearTimeout(timer)
    } else if (d.kind === 'search') {
      // 검색했으면 새 화면이 아니다 — 보이는 결과와 조건이 어긋나지 않게 멈춘다(page-bridge.js 가 검색마다 알린다).
      searched = true
      fresh = false
    }
  })

  try {
    chrome.storage.local.get(PRICE_DEFAULT_KEY).then((r) => {
      wanted = normalizePriceDefault(r && r[PRICE_DEFAULT_KEY])
      apply()
    }).catch(() => {})
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local' || !ch[PRICE_DEFAULT_KEY]) return
      wanted = normalizePriceDefault(ch[PRICE_DEFAULT_KEY].newValue)
      validFrom = reqSeq + 1
      done = false // 설정을 바꾼 직후 지금 화면에도 반영 — 우리가 넣은 값 그대로일 때만(MAIN 이 from 으로 확인)
      apply()
    })
  } catch (_) { return }

  // 「지우기」 — 거래소가 조건을 비운 다음에 넣는다. 대량 교환 화면에도 같은 단추가 있다.
  document.addEventListener('click', (e) => {
    if (!e.target?.closest?.('.clear-btn') || !/^\/trade2\/search\//.test(location.pathname)) return
    fresh = true
    searched = false
    done = false
    applied = null
    validFrom = reqSeq + 1
    clearTimeout(timer)
    timer = setTimeout(() => apply(), RETRY_MS)
  }, true)

  try {
    window.navigation?.addEventListener('currententrychange', async () => {
      if (done || searched) return
      if (fresh) return apply() // 필터가 늦게 그려졌다 — 그리는 순간 주소가 바뀌므로 다시 부탁한다
      // 대량 교환 같은 다른 화면으로 들어왔다가 검색 화면으로 옮겨 온 경우 — 페이지를 다시 열지 않으므로 주소로 안다.
      if (openedSearch || !(await isBlankSearchPage(location.href)) || searched) return
      fresh = true
      apply()
    })
  } catch (_) {}
}

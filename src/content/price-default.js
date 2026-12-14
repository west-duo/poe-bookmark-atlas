// src/content/price-default.js (ISOLATED)
// 새 검색 화면에서 「즉시 구입 가격」 화폐 칸을 사용자가 고른 기본값으로 바꾼다 — 규칙은 src/lib/priceDefault.js.
//
// 실제로 바꾸는 것은 MAIN world 의 stat-adder.js(kind 'set-price-option')다. 콘텐츠 스크립트는 Vue 인스턴스를
// 볼 수 없어서, 유형·희귀도 드롭다운을 바꿀 때와 같은 길(거래 필터 그룹 컴포넌트의 updateFilter)을 쓴다.
// 거래소가 스스로 고른 것과 결과가 같고 검색은 돌지 않는다.
//
// 덮지 않는 것: 화폐 칸이 이미 다른 값이거나 최소·최대에 숫자가 있으면 그대로 둔다(MAIN 쪽에서 다시 확인).
// 한 화면에서 한 번만 넣는다 — 사용자가 「엑잘티드 오브 상당」으로 되돌리면 다시 바꾸지 않는다.

import { PRICE_DEFAULT_KEY, normalizePriceDefault, isFreshSearchPage } from '../lib/priceDefault.js'

const RETRY_MS = 400
const MAX_TRIES = 15 // 약 6초 — 거래소가 필터 그룹을 그릴 때까지

export function initPriceDefault(game) {
  if (game !== 'poe2') return
  let wanted = null
  let doneFor = null // 이미 처리한 화면 주소(경로)
  let timer = null
  let reqSeq = 0

  const apply = (tries = 0) => {
    clearTimeout(timer)
    if (!wanted || !isFreshSearchPage(location.href, game)) return
    const here = location.pathname
    if (doneFor === here) return
    const reqId = `pd${++reqSeq}`
    const onReply = (e) => {
      if (e.source !== window || e.origin !== location.origin) return
      const d = e.data
      if (!d || d.__baSource !== 'ba-bridge' || d.kind !== 'price-option-set' || d.reqId !== reqId) return
      window.removeEventListener('message', onReply)
      // 그룹이 아직 안 그려졌으면 잠시 뒤 다시. 그 밖(바꿈·이미 다른 값·옵션 없음)은 이 화면에서 끝.
      if (d.status === 'no-group' && tries + 1 < MAX_TRIES) timer = setTimeout(() => apply(tries + 1), RETRY_MS)
      else doneFor = here
    }
    window.addEventListener('message', onReply)
    setTimeout(() => window.removeEventListener('message', onReply), RETRY_MS * 2)
    window.postMessage({ __baSource: 'ba-content', kind: 'set-price-option', reqId, option: wanted }, location.origin)
  }

  try {
    chrome.storage.local.get(PRICE_DEFAULT_KEY).then((r) => {
      wanted = normalizePriceDefault(r && r[PRICE_DEFAULT_KEY])
      apply()
    }).catch(() => {})
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local' || !ch[PRICE_DEFAULT_KEY]) return
      wanted = normalizePriceDefault(ch[PRICE_DEFAULT_KEY].newValue)
      doneFor = null // 설정을 바꾼 직후 지금 화면에도 반영
      apply()
    })
  } catch (_) { return }

  // 거래소는 주소를 history 로 바꾼다(검색·초기화). 새 화면으로 돌아오면 다시 한 번 넣는다.
  try {
    window.navigation?.addEventListener('currententrychange', () => {
      if (!isFreshSearchPage(location.href, game)) doneFor = null
      apply()
    })
  } catch (_) {}
}

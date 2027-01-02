import { isSafeListingId } from '../../lib/enListing.js'
import { watchSellerQuery } from '../../lib/watchItem.js'
import { watchPrice } from './watchPrice.js'

export function focusWatch(row) {
  row.scrollIntoView({ block: 'center' })
  row.classList.add('ba-watch-target')
  setTimeout(() => row.classList.remove('ba-watch-target'), 3000)
}

// 검색 결과의 거래 버튼은 거래소에서만 사용한다. 같은 판매자의 다른 매물과 섞이지 않게
// 저장된 옵션과 지금 조회한 단 한 건을 구별하고, 거래소로 이동하는 동작은 별도로 둔다.
export function showWatchDialog(root, w, result, ui, openUrl) {
  const live = result?.alive
  const options = result?.options || w.options
  const dialog = document.createElement('dialog')
  dialog.className = 'ba-wdialog'
  const add = (tag, cls, text, parent = dialog) => {
    const el = document.createElement(tag)
    el.className = cls
    el.textContent = text
    parent.appendChild(el)
    return el
  }
  const name = w.name || w.baseType || '찜한 매물'
  dialog.setAttribute('aria-label', name)
  const unavailable = options ? '현재 매물 없음 · 저장된 옵션' : '현재 매물 없음'
  add('div', 'ba-wstate', !result ? '저장된 옵션' : live ? '판매 중 · 방금 확인' : unavailable)
  add('h3', 'ba-wtitle', name)
  if (w.baseType && w.baseType !== name) add('div', 'ba-wbase', w.baseType)
  const price = live ? result.price : w.price
  const meta = add('div', 'ba-winfo', w.seller ? '판매자 ' + w.seller : '')
  if (price) add('strong', '', live ? '현재 ' : '찜할 때 ', meta).appendChild(watchPrice(w, price))
  if (live && !result.options && options) add('div', 'ba-wbase', '이전에 저장한 옵션입니다.')
  const body = add('div', 'ba-wstats', '')
  body.tabIndex = 0
  for (const block of (options || '표시할 옵션이 없습니다.').split('\n\n')) add('div', '', block, body)
  const actions = add('div', 'ba-wactions', '')
  const close = add('button', 'ba-wopen', '닫기', actions)
  close.autofocus = true
  close.onclick = () => dialog.close()
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
  })
  if (live && isSafeListingId(w.listingId)) {
    const query = watchSellerQuery(w)
    // 검색 결과가 바뀌면 거래소가 같은 DOM 행을 다른 매물에 재사용할 수 있다.
    const currentRow = () => [...document.querySelectorAll('.row[data-id="' + w.listingId + '"]')]
      .find((row) => row.getClientRects().length)
    if (currentRow()) {
      add('button', 'ba-wopen ba-wprimary', '매물로 이동', actions).onclick = () => {
        dialog.close()
        const row = currentRow()
        if (row) focusWatch(row)
        else ui.toast('검색 결과가 바뀌었어요. 매물을 다시 찾아 주세요.')
      }
    } else if (query && w.league && ui.migrateSearch) {
      const find = add('button', 'ba-wopen ba-wprimary', '판매자 검색', actions)
      find.onclick = async (e) => {
        find.disabled = true
        find.textContent = '검색 중…'
        const res = await ui.migrateSearch({ query }, w.league).catch(() => null)
        if (!dialog.open) return
        dialog.close()
        if (res?.ok && res.url) openUrl(res.url + '#ba-watch=' + w.listingId, e)
        else ui.toast(res?.reason === 'rate' ? '거래소 요청 제한이 걸렸어요. 잠시 기다려 주세요.' : '판매자 검색을 열지 못했어요. 원래 검색을 이용해 주세요.')
      }
    }
  }
  root.appendChild(dialog)
  dialog.showModal()
}

import { isAllowedIconUrl } from '../../store/store.js'
import divineIcon from '../../icons/divine.png'
import exaltedIcon from '../../icons/exalted.png'

// 확장에 들어 있는 화폐 그림은 거래소 주소가 아닌 확장 URL로 해석한다.
export const divineUrl = chrome.runtime.getURL(divineIcon)
export const exaltedUrl = chrome.runtime.getURL(exaltedIcon)

export function watchPrice(w, price) {
  const { amount, currency } = price
  const src = currency === 'divine' ? divineUrl : currency === 'exalted' ? exaltedUrl
    : currency === w.price?.currency && isAllowedIconUrl(w.currencyImage) ? w.currencyImage : null
  const label = currency === 'divine' ? '신성한 오브' : currency === 'exalted' ? '엑잘티드 오브' : currency
  const value = document.createElement('span')
  value.textContent = amount + ' '
  if (src) {
    const img = document.createElement('img')
    img.className = 'ba-cur'
    img.src = src
    img.alt = img.title = label
    value.appendChild(img)
  } else value.append(label)
  return value
}

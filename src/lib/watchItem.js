import { modParts } from './pobExport.js'
import { propertyLine } from './itemTextKo.js'

// 찜에는 화면에 보여 줄 글만 남긴다. 원본 매물의 귓속말·거래 토큰·확장 정보는 저장하지 않는다.
export function watchOptions(item) {
  if (!item) return null
  const props = (list) => Array.isArray(list) ? list.filter((p) => Array.isArray(p?.values)).map(propertyLine).filter(Boolean) : []
  const mods = (list) => Array.isArray(list) ? list.flatMap((m) => modParts(m).lines) : []
  const groups = [
    [item.ilvl && '아이템 레벨 ' + item.ilvl, ...props(item.properties), ...props(item.requirements)].filter(Boolean),
    [...mods(item.utilityMods), ...mods(item.enchantMods), ...mods(item.runeMods), ...props(item.grantedSkills)],
    mods(item.implicitMods),
    [...mods(item.explicitMods), ...mods(item.fracturedMods), ...mods(item.craftedMods),
      ...mods(item.veiledMods), ...mods(item.scourgeMods), ...mods(item.crucibleMods)],
    [item.identified === false && '미확인', item.doubleCorrupted ? '두 번 타락' : item.corrupted && '타락',
      item.sanctified && '축성', item.unmodifiable && '속성 부여 불가'].filter(Boolean),
  ]
  const text = groups.filter((g) => g.length).map((g) => g.join('\n')).join('\n\n')
  return text.length > 4096 ? text.slice(0, 4096) + '\n… 이하 생략' : text || null
}

// 원래 가격 조건은 바뀔 수 있다. 판매자와 베이스로 좁힌 뒤 매물 ID로 실제 행을 찾는다.
export function watchSellerQuery(w) {
  if (!w.seller?.trim() || !w.baseType?.trim()) return null
  return {
    query: {
      status: { option: 'any' }, type: w.baseType,
      filters: { trade_filters: { filters: { account: { input: w.seller } } } },
    },
    sort: { price: 'asc' },
  }
}

// 단건 조회만 받는다. 다른 매물이나 오류 응답을 이 찜의 가격·판매 상태로 기록하지 않는다.
export function watchResult(w, data) {
  const rows = data?.result
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('잘못된 매물 응답')
  const hit = rows[0]
  if (hit == null) return { alive: false }
  if (!hit.listing || (hit.id != null && hit.id !== w.listingId)) throw new Error('매물 불일치')
  return { alive: true, price: hit.listing.price, options: watchOptions(hit.item) }
}

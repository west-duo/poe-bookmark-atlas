// 한글 아이템 텍스트 조립 — 한국어 클라이언트에서 아이템을 복사(Ctrl+C)했을 때와 같은 형식.
//
// 붙여 넣는 곳은 **한글 아이템을 읽는 도구**(피오비 아틀라스 등)다. 영문 Path of Building 은 한글을 못 읽으므로
// 그쪽은 pobExport.js 가 영문 원본을 받아 만든다. 여기서는 번역도 조회도 하지 않는다 — 카카오 거래소가 준
// 한글 아이템을 게임 복사 글의 순서와 이름표로 늘어놓기만 한다.
//
// 이름표는 전부 게임 표기다(poe-game-data client-strings·item-labels). 뜻이 통한다고 바꿔 적지 않는다 —
// 읽는 쪽이 글자 그대로 대조한다. 두 게임이 갈리는 것은 요구 사항과 홈뿐이다.
import { stripTags, socketGroups, runeSockets, modParts } from './pobExport.js'

const RARITY = { Normal: '일반', Magic: '마법', Rare: '희귀', Unique: '고유' }
// 희귀도 칸이 없는 것은 테두리 번호로 가른다(거래소 frameType).
const FRAME_RARITY = { 0: '일반', 1: '마법', 2: '희귀', 3: '고유', 4: '젬', 5: '화폐', 6: '점술 카드' }
const INFLUENCE = {
  shaper: '쉐이퍼 아이템', elder: '엘더 아이템', crusader: '십자군 아이템', redeemer: '대속자 아이템',
  hunter: '사냥꾼 아이템', warlord: '전쟁군주 아이템',
}

const clean = (s) => stripTags(s == null ? '' : s).trim()
// 거래소가 값에 붙이는 종류 번호 — 1 은 속성으로 바뀐 값, 4~7 은 원소·카오스 색(원래 값에 없던 피해)이라 게임 복사 글에서
// (augmented) 로 나온다. 0 은 기본값, 25 는 부여 스킬 이름의 색이다(2026-12-26 매물 80개로 확인).
const AUGMENTED = new Set([1, 4, 5, 6, 7])
const valueText = (v) => clean(v && v[0]) + (v && AUGMENTED.has(v[1]) ? ' (augmented)' : '')

/** 속성 한 칸 → 복사 글 한 줄. 값이 없는 칸(「갑옷」·「지팡이」 같은 종류 이름표)은 종류 줄과 겹쳐 뺀다. */
export function propertyLine(p) {
  const name = clean(p && p.name)
  const values = (p && p.values) || []
  // 「{1}초 동안 {0} 생명력 회복」처럼 이름에 값 자리가 있는 것 — 번호대로 끼운다
  if (/\{\d+\}/.test(name)) return name.replace(/\{(\d+)\}/g, (_, i) => valueText(values[i]))
  const shown = values.map(valueText).filter(Boolean)
  return name && shown.length ? name + ': ' + shown.join(', ') : null
}

/** 요구 사항 — PoE1 은 한 줄에 하나, PoE2 는 한 줄에 모두. */
function requirementLines(item, game) {
  const list = (item.requirements || [])
    .map((r) => ({ name: clean(r && r.name), value: clean(r && r.values && r.values[0] && r.values[0][0]) }))
    .filter((r) => r.name && r.value)
  if (!list.length) return []
  if (game === 'poe1') return ['요구사항:', ...list.map((r) => r.name + ': ' + r.value)]
  return ['요구 사항: ' + list.map((r) => (r.name === '레벨' ? '레벨 ' + r.value : r.value + ' ' + r.name)).join(', ')]
}

function socketLine(item, game) {
  const sockets = game === 'poe1' ? socketGroups(item) : runeSockets(item)
  return sockets ? '홈: ' + sockets : null
}

// 옵션 꼬리표 — 읽는 쪽(피오비 아틀라스)이 게임마다 아는 것만 붙인다. 모르는 꼬리표가 붙은 줄은 통째로 버려지므로
// PoE1 의 변이·도가니·시련 옵션은 꼬리표 없이 일반 옵션으로 넣는다(수치는 그대로 계산된다).
const TAGS = {
  poe1: new Set(['enchant', 'implicit', 'crafted', 'fractured']),
  poe2: new Set(['enchant', 'implicit', 'crafted', 'fractured', 'rune', 'desecrated', 'mutated']),
}
/** 옵션 묶음 → 줄. 한 옵션이 여러 줄이면 맨 끝 줄에만 꼬리표를 붙인다 — 줄마다 붙이면 읽는 쪽이 한 옵션으로 잇지 못한다. */
function optionLines(list, game, tag) {
  return (list || []).flatMap((m) => {
    const p = modParts(m, tag)
    return TAGS[game].has(p.tag) && p.lines.length ? [...p.lines.slice(0, -1), p.lines.at(-1) + ' (' + p.tag + ')'] : p.lines
  })
}

/** 이름 줄 — 희귀·고유는 이름과 베이스 두 줄, 마법은 접사가 든 이름 한 줄, 일반은 베이스 한 줄. */
function nameLines(item, rarity) {
  const base = clean(item.baseType)
  const type = clean(item.typeLine) || base
  // 퀄리티가 붙은 일반·미확인 아이템의 「상급」 을 뗀다 — 이름이 없어 이 줄로 베이스를 찾는다
  if (rarity === '일반' || item.identified === false) return [item.synthesised ? type : base || type]
  const name = clean(item.name)
  return name ? [name, type] : [type]
}

/** 그림 주소에 담긴 원본 경로(예: 2DItems/Amulets/TalismanRed1) — /gen/image/<base64 JSON>/… 꼴. 못 읽으면 빈 문자열. */
function iconPath(icon) {
  try { return JSON.parse(atob(/\/gen\/image\/([^/]+)\//.exec(icon)[1]))[2].f || '' } catch (_) { return '' }
}

/**
 * 아이템 종류(한글) — 거래소 아이템에는 이 칸이 없어 베이스 이름으로 찾는다.
 * 이름이 두 종류에 걸치면 null 이다. 틀린 종류를 적으면 읽는 쪽이 다른 베이스를 고른다.
 * PoE1 「곰 부적」(Ursine Charm·Ursa Talisman)은 그림이 목걸이 폴더에 있으면 목걸이다 — 종류가 없으면 읽는 쪽이 통째로 거절한다.
 * @param {object} item 카카오 거래소 아이템 JSON
 * @param {Record<string, [string, string]>} baseMap pobBaseMap
 * @param {{classes: Record<string, string>, ambiguous: string[]}} table itemClassKo.<game>.json
 */
export function koreanItemClass(item, baseMap, table) {
  if (table.ambiguous.includes(item.baseType)) return iconPath(item.icon).includes('/Amulets/') ? table.classes.Amulets || null : null
  return table.classes[(baseMap[item.baseType] || [])[1]] || null
}

/**
 * 한글 거래소 아이템 → 게임에서 복사한 것과 같은 한글 텍스트.
 * @param {object} item 카카오 거래소 아이템 JSON
 * @param {object} opts
 * @param {'poe1'|'poe2'} opts.game
 * @param {string|null} [opts.itemClass] 아이템 종류(한글). 거래소 JSON 에 없어 베이스 이름표에서 구해 넘긴다 — 모르면 줄을 뺀다.
 */
export function buildKoreanItemText(item, { game, itemClass = null } = {}) {
  const options = (list, tag) => optionLines(list, game, tag)
  const rarity = RARITY[item.rarity] || FRAME_RARITY[item.frameType] || '일반'
  const head = []
  if (itemClass) head.push('아이템 종류: ' + itemClass)
  head.push('아이템 희귀도: ' + rarity, ...nameLines(item, rarity))

  const status = [
    ...(item.identified === false ? ['미확인'] : []),
    ...Object.keys(INFLUENCE).filter((k) => item.influences && item.influences[k]).map((k) => INFLUENCE[k]),
    ...(item.searing ? ['작열의 총주교 아이템'] : []),
    ...(item.tangled ? ['세계 포식자 아이템'] : []),
    ...(item.synthesised ? ['결합된 아이템'] : []),
    ...(item.fractured ? ['분열된 아이템'] : []),
  ]
  const sections = [
    head,
    [...(item.properties || []).map(propertyLine).filter(Boolean), ...options(item.utilityMods)],
    requirementLines(item, game),
    [socketLine(item, game)].filter(Boolean),
    item.ilvl ? ['아이템 레벨: ' + item.ilvl] : [],
    options(item.enchantMods, 'enchant'),
    options(item.runeMods, 'rune'),
    (item.grantedSkills || []).map(propertyLine).filter(Boolean),
    options(item.implicitMods, 'implicit'),
    // 분열·제작·훼손·변이 옵션은 explicitMods 에 섞여 온다(flags 로 가른다). 시련·도가니(스탠다드에만 남은 PoE1 옵션)도
    // 한 구역에 둔다 — 읽는 쪽은 일반 옵션 뒤의 구역에서 못 읽은 줄을 알리지 않고 버린다.
    [...options(item.explicitMods), ...options(item.veiledMods), ...options(item.scourgeMods, 'scourge'), ...options(item.crucibleMods, 'crucible')],
    item.unmodifiable ? ['속성 부여 불가'] : [],
    status,
    item.duplicated ? ['복제'] : [],
    item.split ? ['분할됨'] : [],
    item.sanctified ? ['축성'] : [],
    item.doubleCorrupted ? ['두 번 타락'] : item.corrupted ? ['타락'] : [],
  ]
  return sections.filter((s) => s.length).map((s) => s.join('\n')).join('\n--------\n')
}

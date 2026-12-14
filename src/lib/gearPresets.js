// src/lib/gearPresets.js
// 속성 목록 창의 「장비 조건」 — 방어구 방어 유형과 무기 피해·DPS 최소값을 거래소 필터 값으로 바꾸는 규칙(사용자 요청 2026-12-14).
//
// 방어 유형은 **요구 능력치**로 고른다(사용자 결정 2026-12-14). 베이스의 방어 종류가 요구 능력치로 정해지기 때문이다:
//   힘 = 방어도 · 민첩 = 회피 · 지능 = 에너지 보호막. 혼합 베이스는 두 능력치를 요구한다.
// 그래서 고른 능력치는 「최소 1」, 나머지는 「최대 0」으로 넣는다. 거래소 실측(2026-12-14, PoE2 Standard 갑옷):
//   「최대 0」은 그 요구치가 **없는** 아이템도 포함한다 — 민첩≥1·힘≤0·지능≤0 → 37건(없는 아이템을 빼면 0이었을 것).
//   한계: 요구 능력치가 아예 없는 저레벨 베이스는 빠진다(같은 조건을 장비 필터 회피≥1·방어구≤0·보호막≤0 으로 하면 44건).
//
// 필터 id 는 거래소 API(`data/filters`) 그대로다 — req_filters: str·dex·int, equipment_filters: damage·pdps·edps.

/** 방어 유형을 고를 수 있는 부위 — 같은 부위 안에서 여섯 갈래가 모두 있는 곳만. 방패·버클러·포커스는 베이스 묶음이 이미 갈래다. */
const DEFENCE_CLASSES = new Set(['Helmet', 'Body_Armour', 'Gloves', 'Boots'])

/** 피해·DPS 칸을 보일 무기 — 공격 무기만. PoE2 지팡이·셉터·마법봉·덫 도구는 공격 피해가 없다. PoE1 은 마법봉·셉터·지팡이도 공격 무기다. */
const ATTACK_WEAPONS = {
  poe2: new Set(['Claw', 'Dagger', 'One_Hand_Sword', 'One_Hand_Axe', 'One_Hand_Mace', 'Spear', 'Flail', 'Two_Hand_Sword', 'Two_Hand_Axe', 'Two_Hand_Mace', 'Warstaff', 'Talisman', 'Bow', 'Crossbow']),
  poe1: new Set(['Claw', 'Dagger', 'Rune_Dagger', 'One_Hand_Sword', 'Thrusting_One_Hand_Sword', 'One_Hand_Axe', 'One_Hand_Mace', 'Sceptre', 'Two_Hand_Sword', 'Two_Hand_Axe', 'Two_Hand_Mace', 'Staff', 'Warstaff', 'Bow', 'Wand']),
}

// 라벨은 게임 속성 문구의 표기(「일반 방어도, 회피, 에너지 보호막 #% 증가」)를 따른다(§30).
export const DEFENCE_TYPES = [
  { key: 'ar', label: '방어도', attrs: ['str'] },
  { key: 'ev', label: '회피', attrs: ['dex'] },
  { key: 'es', label: '에너지 보호막', attrs: ['int'] },
  { key: 'ar_ev', label: '방어도·회피', attrs: ['str', 'dex'] },
  { key: 'ar_es', label: '방어도·에너지 보호막', attrs: ['str', 'int'] },
  { key: 'ev_es', label: '회피·에너지 보호막', attrs: ['dex', 'int'] },
]

/** 무기 칸 — 거래소 장비 필터의 이름 그대로. */
export const WEAPON_FIELDS = [
  { key: 'damage', label: '피해' },
  { key: 'pdps', label: '물리 DPS' },
  { key: 'edps', label: '원소 DPS' },
]

const ATTRS = ['str', 'dex', 'int']
const MAX_VALUE = 100000

/** 이 부위에서 보일 칸 — 'defence' · 'weapon' · null */
export function gearKindOf(cls, game = 'poe2') {
  if (DEFENCE_CLASSES.has(cls)) return 'defence'
  if ((ATTACK_WEAPONS[game] ?? ATTACK_WEAPONS.poe2).has(cls)) return 'weapon'
  return null
}

/** 입력칸 글자 → 양의 숫자 또는 null. 0·음수·숫자 아님은 넣지 않는다. */
export function gearNumber(text) {
  const n = Number(String(text ?? '').trim())
  return Number.isFinite(n) && n > 0 && n < MAX_VALUE ? n : null
}

/**
 * 고른 장비 조건 → 거래소 필터 값. 넣을 것이 없으면 null.
 * @param {string|null} cls
 * @param {{defence?:string|null, damage?:string, pdps?:string, edps?:string}} gear
 * @returns {{req?:Record<string,{min?:number,max?:number}>, equip?:Record<string,{min:number}>, labels:string[]}|null}
 */
export function gearFilters(cls, gear, game = 'poe2') {
  const kind = gearKindOf(cls, game)
  if (!kind || !gear) return null
  if (kind === 'defence') {
    const type = DEFENCE_TYPES.find((t) => t.key === gear.defence)
    if (!type) return null
    const req = {}
    for (const a of ATTRS) req[a] = type.attrs.includes(a) ? { min: 1 } : { max: 0 }
    return { req, labels: [`방어 유형 ${type.label}`] }
  }
  const equip = {}
  const labels = []
  for (const f of WEAPON_FIELDS) {
    const n = gearNumber(gear[f.key])
    if (n == null) continue
    equip[f.key] = { min: n }
    labels.push(`${f.label} ${n}+`)
  }
  return labels.length ? { equip, labels } : null
}

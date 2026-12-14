// src/lib/gearPresets.js
// 속성 목록 창의 「장비 조건」 — 방어구 방어 유형과 무기 피해·DPS 최소값을 거래소 필터 값으로 바꾸는 규칙(사용자 요청 2026-12-14).
//
// 방어 유형은 **장비 필터의 방어 수치**(방어도·회피·에너지 보호막)로 고른다 — 고른 수치는 「최소 N」(기본 1), 나머지는 「최대 0」.
// 처음에는 요구 능력치(힘=방어도·민첩=회피·지능=보호막)로 골랐지만 실측에서 빠지는 것이 나와 바꿨다(2026-12-14, PoE2 Standard 갑옷):
//   장비 필터 회피≥1·방어도≤0·보호막≤0 → 44건 · 요구 민첩≥1·힘≤0·지능≤0 → 37건 · 둘 다 → 37건(요구 방식은 장비 방식의 부분집합).
//   빠진 7건 = 요구 능력치가 아예 없는 고유 4건 + 레벨만 요구하는 최하위 베이스(가죽 조끼 등) 3건.
//   장비 방식은 그 7건도 잡고, 「회피 300 이상」처럼 수치까지 걸 수 있다.
//
// 필터 id 는 거래소 API(`data/filters`)의 equipment_filters 그대로다 — ar·ev·es·damage·pdps·edps. PoE2 전용 묶음이다.

/** 방어 유형을 고를 수 있는 부위 — 같은 부위 안에서 여섯 갈래가 모두 있는 곳만. 방패·버클러·포커스는 베이스 묶음이 이미 갈래다. */
const DEFENCE_CLASSES = new Set(['Helmet', 'Body_Armour', 'Gloves', 'Boots'])

/** 피해·DPS 칸을 보일 무기 — 공격 무기만. 지팡이·셉터·마법봉·덫 도구는 공격 피해가 없다. */
const ATTACK_WEAPONS = new Set(['Claw', 'Dagger', 'One_Hand_Sword', 'One_Hand_Axe', 'One_Hand_Mace', 'Spear', 'Flail', 'Two_Hand_Sword', 'Two_Hand_Axe', 'Two_Hand_Mace', 'Warstaff', 'Talisman', 'Bow', 'Crossbow'])

/** 방어 수치 — 장비 필터 id 와 거래소 표기 */
export const DEFENCE_STATS = [
  { key: 'ar', label: '방어도' },
  { key: 'ev', label: '회피' },
  { key: 'es', label: '에너지 보호막' },
]

// 라벨은 게임 속성 문구의 표기(「일반 방어도, 회피, 에너지 보호막 #% 증가」)를 따른다(§30).
export const DEFENCE_TYPES = [
  { key: 'ar', label: '방어도', stats: ['ar'] },
  { key: 'ev', label: '회피', stats: ['ev'] },
  { key: 'es', label: '에너지 보호막', stats: ['es'] },
  { key: 'ar_ev', label: '방어도·회피', stats: ['ar', 'ev'] },
  { key: 'ar_es', label: '방어도·에너지 보호막', stats: ['ar', 'es'] },
  { key: 'ev_es', label: '회피·에너지 보호막', stats: ['ev', 'es'] },
]

/** 무기 칸 — 거래소 장비 필터의 이름 그대로. */
export const WEAPON_FIELDS = [
  { key: 'damage', label: '피해' },
  { key: 'pdps', label: '물리 DPS' },
  { key: 'edps', label: '원소 DPS' },
]

const MAX_VALUE = 100000

/**
 * 이 부위에서 보일 칸 — 'defence' · 'weapon' · null.
 * PoE1 은 보이지 않는다: PoE1 거래소는 방어·무기 수치를 equipment_filters 가 아닌 다른 묶음(armour_filters·weapon_filters 로 추정)에
 * 두는데, 그 id 를 아직 실측하지 않았다. 넣지 못할 칸을 보여 주느니 숨긴다(독립 검토 2026-12-14).
 */
export function gearKindOf(cls, game = 'poe2') {
  if (game !== 'poe2') return null
  if (DEFENCE_CLASSES.has(cls)) return 'defence'
  if (ATTACK_WEAPONS.has(cls)) return 'weapon'
  return null
}

/** 입력칸 글자 → 양의 숫자 또는 null. 0·음수·숫자 아님은 넣지 않는다. */
export function gearNumber(text) {
  const n = Number(String(text ?? '').trim())
  return Number.isFinite(n) && n > 0 && n < MAX_VALUE ? n : null
}

/** 고른 방어 유형의 수치 칸들 — 화면이 최소값 칸을 그릴 때 쓴다 */
export function defenceStatsOf(typeKey) {
  const type = DEFENCE_TYPES.find((t) => t.key === typeKey)
  return type ? DEFENCE_STATS.filter((s) => type.stats.includes(s.key)) : []
}

/**
 * 고른 장비 조건 → 장비 필터 값. 넣을 것이 없으면 null.
 * @param {string|null} cls
 * @param {{defence?:string|null, ar?:string, ev?:string, es?:string, damage?:string, pdps?:string, edps?:string}} gear
 * @returns {{equip:Record<string,{min?:number,max?:number}>, labels:string[]}|null}
 */
export function gearFilters(cls, gear, game = 'poe2') {
  const kind = gearKindOf(cls, game)
  if (!kind || !gear) return null
  const equip = {}
  const labels = []
  if (kind === 'defence') {
    const type = DEFENCE_TYPES.find((t) => t.key === gear.defence)
    if (!type) return null
    labels.push(`방어 유형 ${type.label}`)
    for (const s of DEFENCE_STATS) {
      if (!type.stats.includes(s.key)) { equip[s.key] = { max: 0 }; continue }
      const n = gearNumber(gear[s.key])
      equip[s.key] = { min: n ?? 1 }
      // 요약 칩은 끝 숫자를 지운 글자로 같은 칩인지 가른다 — 숫자로 끝나야 칠 때마다 새 칩으로 다시 그려지지 않는다
      if (n != null) labels.push(`${s.label} ≥ ${n}`)
    }
    return { equip, labels }
  }
  for (const f of WEAPON_FIELDS) {
    const n = gearNumber(gear[f.key])
    if (n == null) continue
    equip[f.key] = { min: n }
    labels.push(`${f.label} ≥ ${n}`)
  }
  return labels.length ? { equip, labels } : null
}

import { describe, it, expect, vi } from 'vitest'
import table from '../src/lib/uniqueMods.poe2.json'
import affixes from '../src/lib/statAffixes.poe2.json'
import { lineState, lineRange, findUniques, createPreparedUniqueFinder, cleanLineValue, uniqueCorruptionLines, uniqueMiscFilters } from '../src/lib/uniqueList.js'

// 실제 표(uniqueMods.poe2.json)의 줄로 고정한다 — 고르기 규칙이 틀려도 화면은 조용히 틀린 조건을 넣는다.
it('1.0 고유 단검을 이름과 속성으로 찾고 냉기 피해를 거래소 조건으로 잇는다', () => {
  const [item] = findUniques(table, '겨울의 추위 냉기 피해', 'Dagger')
  expect(item).toMatchObject({ n: '겨울의 추위', b: '유리 단도', c: 'Dagger' })
  expect(item.f.find(l => l.id === 'explicit.stat_1037193709').v).toEqual([[8, 10], [15, 18]])
})

const greed = table.u.find((e) => e.n === '탐욕의 포옹')

it('필수 타락만 타락 매물로 제한하고 후보 타락은 기존 제외 조건만 푼다', () => {
  const corruption = { corrupted: true, role: 'or' }
  expect(uniqueMiscFilters([corruption, { role: 'or' }])).toEqual({ relaxCorrupted: true })
  expect(uniqueMiscFilters([{ ...corruption, role: 'and' }, { mutated: true }])).toEqual({ corrupted: 'true', mutated: 'true' })
  expect(uniqueMiscFilters([{ role: 'and' }])).toBeNull()
})

it('타락과 함양을 같은 후보 그룹에 넣으면 어느 쪽만 붙어도 찾는다', () => {
  const mutation = { mutated: true, role: 'or' }
  const corruption = { corrupted: true, role: 'or' }
  expect(uniqueMiscFilters([mutation, corruption])).toEqual({ relaxMutated: true, relaxCorrupted: true })
  expect(uniqueMiscFilters([{ ...mutation, role: 'or:alt1' }, corruption])).toEqual({ mutated: 'true', relaxCorrupted: true })
  expect(uniqueMiscFilters([mutation, { role: 'and' }])).toEqual({ mutated: 'true' })
})

it('고유 장화의 방어 타락은 베이스 태그에 맞고 현재 거래소에 있는 조건만 보여 준다', () => {
  const armour = 'enchant.stat_1062208444'
  const shield = 'enchant.stat_4015621042'
  const statMap = { [armour]: '방어도 #% 증가(특정)', [shield]: '에너지 보호막 #% 증가' }
  const lines = (name, ilvlMax = null) => uniqueCorruptionLines(table.u.find((e) => e.n === name), { affixes, statMap, ilvlMax })
  expect(lines('시신걸음').map((l) => l.id)).toEqual([armour])
  expect(lines('울러의 뼈').map((l) => l.id)).toEqual([shield])
  expect(lines('시신걸음', 0)).toEqual([])
})

it('고유 주얼의 숫자 없는 타락 면역도 체크할 수 있는 거래소 조건이다', () => {
  const jewel = table.u.find((e) => e.n === '장대한 파장' && e.b === '루비')
  const id = 'enchant.stat_1658498488'
  const text = '타락한 피가 플레이어에게 유발될 수 없음'
  const lines = uniqueCorruptionLines(jewel, { affixes, statMap: { [id]: text } })
  expect(lines).toEqual([{ id, t: text, v: null, valued: false }])
  expect(lineState(lines[0], 'corrupted')).toBe('ok')
  const candidates = (entry) => uniqueCorruptionLines(entry, { affixes, statMap: { [id]: text } })
  expect(findUniques(table, '장대한 파장 루비 타락한 피', null, '함양', candidates)).toEqual([jewel])
  expect(findUniques(table, '시신걸음 타락한 피', null, '함양', candidates)).toEqual([])
})

describe('lineState — 고를 수 있는 줄', () => {
  it('범위가 있는 고정 속성은 고른다, 값이 하나뿐인 고정 속성은 못 고른다 (탐욕의 포옹)', () => {
    expect(lineState(greed.f.find((l) => l.t.startsWith('방어도')), 'f')).toBe('ok')
    expect(lineState(greed.f.find((l) => l.t.startsWith('힘 요구사항')), 'f')).toBe('const')
  })
  it('문구에 범위가 보이는데 값을 못 읽은 줄은 「모든 매물에 같은 값」이 아니다 (밤의 장막)', () => {
    expect(lineState({ t: '막아낼 시 공격자에게 1~(180-220)의 번개 피해 반사', id: 'explicit.stat_1810011556' }, 'f')).toBe('ok')
    expect(lineState({ t: '물리 피해 없음', id: 'explicit.stat_1509134228' }, 'f')).toBe('const')
  })
  it('바알 함양 줄은 값이 하나여도 고른다 — 붙었는지가 곧 조건이다', () => {
    expect(lineState(greed.m.find((l) => l.t.startsWith('접근 효과 범위')), 'm')).toBe('ok')
  })
  it('표의 줄이 선택형 조건 하나면 고르지 않는다 — 변형 하나로 좁혀진다 (영웅적인 비극) · 풀의 선택형 줄은 고른다 (마법사의 피)', () => {
    // 영웅적인 비극은 매물 관찰로 칼구르 3종 풀이 됐다(2026-09-25) — 규칙은 모양으로 고정한다
    expect(lineState({ t: '보라나의 핏줄이 …', id: 'explicit.stat_3418580811|21' }, 'f')).toBe('option')
    const heroic = table.u.find((e) => e.n === '영웅적인 비극').f.find((l) => l.k === 'r')
    expect(heroic.p.map((p) => p.id).sort()).toEqual(['explicit.stat_3418580811|21', 'explicit.stat_3418580811|22', 'explicit.stat_3418580811|23'])
    const legacy = table.u.find((e) => e.n === '마법사의 피').f.find((l) => l.k === 'r').p[0]
    expect(lineState({ ...legacy, pool: true }, 'm')).toBe('ok')
  })
  it('문구가 같은 조건이 둘이면 고르지 않는다 · 무작위 자리는 무작위로', () => {
    expect(lineState({ t: '회피 +100', alt: ['a.b', 'c.d'] }, 'f')).toBe('alt')
    expect(lineState(table.u.find((e) => e.n === '모리오르 인빅투스').f.find((l) => l.k === 'r'), 'f')).toBe('random')
  })
})

describe('lineRange · cleanLineValue', () => {
  it('두 자리 추가 피해는 거래소처럼 평균 범위로', () => {
    expect(lineRange({ v: [[10, 15], [21, 26]] })).toEqual({ min: 15.5, max: 20.5 })
  })
  it('빈칸은 버리고 숫자만 남긴다', () => {
    expect(cleanLineValue({ min: '130', max: '' })).toEqual({ min: 130 })
    expect(cleanLineValue({ min: '', max: '' })).toBeNull()
  })
})

describe('findUniques — 이름 검색은 유형을 가리지 않는다', () => {
  it('원래부터 붙는 속성이 맞는 고유가 타락 후보로만 맞는 고유보다 먼저 보인다', () => {
    const possible = { n: '가락지', b: '반지', c: 'Ring' }
    const innate = { n: '황금 고리', b: '반지', c: 'Ring', f: [{ t: '원소 저항 +10%' }] }
    expect(findUniques({ u: [possible, innate] }, '원소 저항', 'Ring', '함양', () => [{ t: '원소 저항 +5%' }])).toEqual([innate, possible])
  })
  it('검색어가 없으면 그 유형만, 있으면 모든 유형에서 찾는다', () => {
    expect(findUniques(table, '', 'Body_Armour').every((e) => e.c === 'Body_Armour')).toBe(true)
    expect(findUniques(table, '우물의 심장', 'Body_Armour').map((e) => e.n)).toContain('우물의 심장')
  })
})

// PoE1 표(poedb 목록, 2026-11-16) — 같은 모양이라 같은 함수가 읽는다
import poe1 from '../src/lib/uniqueMods.poe1.json'
describe('uniqueMods.poe1.json — PoE1 고유 표', () => {
  it('고유 천 개 넘게 실리고, 대표 고유의 줄이 거래소 조건으로 이어진다', () => {
    expect(poe1.u.length).toBeGreaterThan(1000)
    const hh = poe1.u.find((e) => e.n === '헤드헌터')
    expect(hh.c).toBe('Belt')
    expect(hh.i.map((l) => l.id)).toEqual(['implicit.stat_3299347043'])
    expect(hh.f.map((l) => l.id)).toContain('explicit.stat_2913235441') // 희귀 몬스터 속성 획득
    expect(findUniques(poe1, '헤드헌터', 'Ring').map((e) => e.n)).toContain('헤드헌터')
  })
  it('목록이 싣지 않던 고유도 이름으로 찾고, 자료가 매물뿐인 줄은 「매물에서 본 속성」으로 가른다', () => {
    const of = (n) => poe1.u.find((e) => e.n === n)
    for (const n of ['타뷸라 라사', '빼앗긴 것', '데쉬렛의 조임쇠', '검은 엄지']) expect(findUniques(poe1, n, 'Ring').map((e) => e.n)).toContain(n)
    expect(of('타뷸라 라사').f).toBeUndefined()
    expect(of('반신의 손길').f.map((l) => l.id)).toEqual(['explicit.stat_681332047', 'explicit.stat_2891184298'])
    expect(of('데쉬렛의 조임쇠').f[0]).toMatchObject({ k: 'r', o: 1 })
    expect(of('빼앗긴 것').f[0].p.length).toBeGreaterThan(100)
    expect(new Set(poe1.u.map((e) => e.n + '|' + e.b)).size).toBe(poe1.u.length)
  })
  it('고정 속성은 거의 다 고를 수 있다 — 지도 정보(획득물·희귀도·무리 규모)처럼 거래소에 조건이 없는 줄만 남는다', () => {
    const none = poe1.u.flatMap((e) => (e.f ?? []).filter((l) => lineState(l, 'f') === 'none').map((l) => l.t))
    expect(none.filter((t) => !/아틀라스 획득물|이 지역에서 발견하는 아이템 희귀도|^무리 규모/.test(t)).length).toBeLessThan(8)
    const pearl = poe1.u.find((e) => e.n === '소아사의 진주').f.find((l) => l.k === 'r')
    expect(lineState({ ...pearl.p[0], pool: true }, 'f')).not.toBe('none')
  })
  it('설명문 줄(괄호로 감싼 도움말)은 싣지 않는다', () => {
    const lines = poe1.u.flatMap((e) => [...(e.i ?? []), ...(e.f ?? [])])
    expect(lines.filter((l) => /^\(.*\)$/s.test(l.t) && !/\d/.test(l.t.slice(1, 3)))).toEqual([])
  })
})


describe('팝오버 단위 고유 검색 색인', () => {
  const ring = { n: '카오스 고리 Chaos Ring', b: '금반지', c: 'Ring', f: [{ t: '화염 저항' }] }
  const armour = { n: '황금 갑옷 Golden Armour', b: '금갑옷', c: 'Body_Armour', f: [{ t: '화염 저항' }], m: [{ t: '생명력' }] }
  const source = { u: [ring, armour] }

  it('빈 검색은 색인이나 타락 줄을 준비하지 않고, 고른 클래스 순서가 달라져도 검색 범위를 유지한다', () => {
    const name = vi.fn(() => ring.n)
    const tracked = { ...ring, get n() { return name() } }
    const corruption = vi.fn(() => [])
    const finder = createPreparedUniqueFinder({ u: [tracked, armour] }, '함양', corruption)
    expect(finder.find('', 'Ring')).toEqual([tracked])
    expect(name).not.toHaveBeenCalled()
    expect(corruption).not.toHaveBeenCalled()
    expect(finder.find('화염 저항', 'Ring')).toEqual([tracked, armour])
    expect(corruption).not.toHaveBeenCalled()
    name.mockClear()
    expect(finder.find('화염 저항', 'Body_Armour')).toEqual([armour, tracked])
    // byName은 다른 클래스 사이에는 필요 없다. 새 색인을 만들지 않았다.
    expect(name).not.toHaveBeenCalled()
    finder.clear()
    expect(finder.find('화염 저항', 'Ring')).toEqual([tracked, armour])
    expect(name).toHaveBeenCalled()
  })

  it('준비한 타락 색인은 항목마다 자신의 줄만 쓴다. 다른 검색에서 콜백을 반복하지 않는다', () => {
    const eligible = (e) => e === ring ? [{ t: '최대 마나 증가' }] : [{ t: '최대 생명력 증가' }]
    const corruption = vi.fn(eligible)
    const finder = createPreparedUniqueFinder(source, '함양', corruption)
    const terms = ['Chaos 최대 마나', 'Golden 최대 마나', 'ㄱㄷ', '함양', '화염 저항 | 최대 마나', ', |', 'ＣＨＡＯＳ', '없는이름zzz']
    for (const q of terms) for (const cls of ['Ring', 'Body_Armour', null]) {
      expect(finder.find(q, cls)).toEqual(findUniques(source, q, cls, '함양', eligible))
    }
    expect(corruption).toHaveBeenCalledTimes(2)
    finder.clear()
    finder.find('최대 마나', null)
    expect(corruption).toHaveBeenCalledTimes(4)
  })

  it('새 표·레벨·언어 범위는 이전 finder의 색인이나 타락 줄을 공유하지 않는다', () => {
    const finder1 = createPreparedUniqueFinder(source, '함양', e => e === ring ? [{ t: '최대 마나' }] : [])
    expect(finder1.find('최대 마나', null)).toEqual([ring])
    const newer = { n: 'New Ring', b: 'Silver Ring', c: 'Ring' }
    const finder2 = createPreparedUniqueFinder({ u: [newer] }, '삿된', () => [])
    expect(finder2.find('최대 마나', null)).toEqual([])
    expect(finder2.find('New Ring', 'Body_Armour')).toEqual([newer])
    expect(finder2.find('', 'Body_Armour')).toEqual([])
    expect(finder1.find('최대 마나', null)).toEqual([ring])
  })
})

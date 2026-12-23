// 「원하는 베이스만」 — 틀려도 조용한 판정(엉뚱한 조건이 들어가도 검색은 돈다)만 실제 데이터로 고정한다.
import { describe, it, expect } from 'vitest'
import poe1 from '../src/lib/baseImplicits.poe1.json'
import poe2 from '../src/lib/baseImplicits.poe2.json'
import { baseImplicitsFor, basePicksOf } from '../src/lib/basePicks.js'
import { implicitTexts, implicitIndex, implicitIds } from '../scripts/build-base-implicits.mjs'

const pick = (table, cls, ...names) => {
  const list = baseImplicitsFor(table, cls)
  const got = basePicksOf(list, new Set(list.flatMap((b, i) => (names.includes(b.n) ? [i] : []))))
  return { ids: got.ids, together: [...got.together].map((i) => list[i].n) }
}

describe('basePicksOf', () => {
  it('저항 반지 — 거래소에서 확인한 조건 여덟 개만 들어가고 다른 반지는 딸려 오지 않는다', () => {
    const got = pick(poe2, 'Ring', '루비 반지', '사파이어 반지', '토파즈 반지', '자수정 반지', '분광 반지', '쌍보석 반지')
    expect(got.together).toEqual([])
    expect(got.ids.sort()).toEqual([1671376347, 2901986750, 2915988346, 2923486259, 3372524247, 3441501978, 4220027924, 4277795662].map((n) => `implicit.stat_${n}`).sort())
  })

  it('고정 속성이 같은 베이스는 조건 하나로 같이 나온다고 알린다', () => {
    expect(pick(poe2, 'Ring', '철제 반지')).toEqual({ ids: ['implicit.stat_3032590688'], together: ['역학 반지'] })
    expect(pick(poe2, 'Ring', '철제 반지', '역학 반지')).toEqual({ ids: ['implicit.stat_3032590688'], together: [] })
  })

  it('고정 속성이 여러 줄이면 다른 베이스와 덜 겹치는 줄을 쓴다', () => {
    const list = [{ n: '가', t: [], l: [['공통'], ['고유']] }, { n: '나', t: [], l: [['공통']] }]
    expect(basePicksOf(list, new Set([0]))).toEqual({ ids: ['고유'], together: new Set() })
  })

  it('겹치는 수가 같으면 부위에서 더 드문 줄을 쓴다 — 넷을 다 골라도 호신부 슬롯 하나로 뭉치지 않는다', () => {
    const list = baseImplicitsFor(poe2, 'Belt')
    const slot = 'implicit.stat_1416292992'
    const four = new Set(list.flatMap((b, i) => (b.l.flat().includes(slot) ? [i] : [])))
    expect(four.size).toBe(4)
    const { ids } = basePicksOf(list, four)
    expect(ids).not.toContain(slot)
    expect(ids).toHaveLength(4)
  })

  it('PoE1 화살통에 옛 판이 같은 이름으로 섞이지 않는다', () => {
    const names = poe1.Quiver.map((b) => b.n)
    expect(new Set(names).size).toBe(names.length)
  })

  it('PoE1 철제·강철 반지도 고정 속성이 비어 있지 않다', () => {
    for (const n of ['철제 반지', '강철 반지']) {
      const b = poe1.Ring.find((x) => x.n === n)
      expect(b.t).toHaveLength(1)
      expect(b.l).toEqual([['implicit.stat_3032590688']])
    }
  })
})

describe('고정 속성 표 만들기', () => {
  it('최소·최대로 나뉜 추가 피해를 한 문장으로 잇고, 값이 0인 줄은 버린다', () => {
    const line = (stat, value, kr = null) => ({ stat, value, text: kr && { kr } })
    expect(implicitTexts([line('attack_minimum_added_physical_damage', '3~4'), line('attack_maximum_added_physical_damage', '10~14')]))
      .toEqual(['공격 시 물리 피해 (3-4)~(10-14) 추가'])
    expect(implicitTexts([line('attack_minimum_added_physical_damage', '1', '공격 시 물리 피해 1~4 추가'), line('attack_maximum_added_physical_damage', '4')]))
      .toEqual(['공격 시 물리 피해 1~4 추가'])
    expect(implicitTexts([line('base_number_of_spectres_allowed', '0', '망령 최대치 0')])).toEqual([])
    // 분당 값이 「1초마다」 문장에 그대로 든 것(PoE1)만 나눈다 — PoE2 문장은 이미 나눈 값이다
    expect(implicitTexts([line('base_life_regeneration_rate_per_minute', '120~240', '1초마다 생명력 120~240 재생')])).toEqual(['1초마다 생명력 2~4 재생'])
    expect(implicitTexts([line('life_regeneration_rate_per_minute_%', '84~120', '1초마다 생명력의 84~120% 재생')])).toEqual(['1초마다 생명력의 1.4~2% 재생'])
    expect(implicitTexts([line('base_life_regeneration_rate_per_minute', '120~240', '1초마다 생명력 2~4 재생')])).toEqual(['1초마다 생명력 2~4 재생'])
  })

  it('범위와 추가 피해를 가르고, 두 문구에 붙으면 고르지 않는다', () => {
    const index = implicitIndex({ result: [{ label: '고정', entries: [
      { id: 'a', text: '화염 저항 +#%' }, { id: 'b', text: '화염 저항 #%' }, { id: 'c', text: '공격 시 물리 피해 #~# 추가' },
      { id: 'd', text: '#초마다 2 회복' }, { id: 'e', text: '1초마다 # 회복' },
    ] }] })
    expect(implicitIds('화염 저항 +20~30%', index)).toEqual(['a', 'b'])
    expect(implicitIds('공격 시 물리 피해 1~4 추가', index)).toEqual(['c'])
    expect(implicitIds('1초마다 2 회복', index)).toBeNull()
    expect(implicitIds('없는 속성 3', index)).toEqual([])
  })
})

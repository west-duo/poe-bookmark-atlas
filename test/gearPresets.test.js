import { describe, it, expect } from 'vitest'
import { gearFilters, gearKindOf } from '../src/lib/gearPresets.js'
import { parseWeight, parseWeightMin } from '../src/lib/weightSum.js'

describe('gearFilters — 속성 목록 창의 장비 조건', () => {
  it('방어 유형은 장비 필터 방어 수치 — 고른 수치는 최소(비우면 1), 나머지는 0', () => {
    expect(gearFilters('Body_Armour', { defence: 'ev' })).toEqual({
      equip: { ar: { max: 0 }, ev: { min: 1 }, es: { max: 0 } }, labels: ['방어 유형 회피'],
    })
    expect(gearFilters('Gloves', { defence: 'ar_es', ar: '300', es: '' })).toEqual({
      equip: { ar: { min: 300 }, ev: { max: 0 }, es: { min: 1 } }, labels: ['방어 유형 방어도·에너지 보호막', '방어도 ≥ 300'],
    })
    expect(gearFilters('Helmet', { defence: null })).toBe(null)
  })
  it('무기는 적은 칸만 장비 필터 최소값으로, 0·글자는 넣지 않는다', () => {
    expect(gearFilters('Bow', { pdps: '250', edps: '0', damage: 'abc' })).toEqual({ equip: { pdps: { min: 250 } }, labels: ['물리 DPS ≥ 250'] })
    expect(gearFilters('Bow', { damage: '' })).toBe(null)
  })
  it('칸이 없는 부위·마법 무기·PoE1 에는 넣지 않는다', () => {
    expect(gearKindOf('Wand', 'poe2')).toBe(null)
    expect(gearKindOf('Bow', 'poe1')).toBe(null) // PoE1 은 equipment_filters 가 없다
    expect(gearKindOf('Gloves', 'poe1')).toBe(null)
    expect(gearKindOf('Ring')).toBe(null)
    expect(gearFilters('Ring', { defence: 'ev' })).toBe(null)
  })
})

describe('가중 합계 값', () => {
  it('가중치 — 비우면 1, 음수·소수는 받고 0·글자는 넣지 않는다', () => {
    expect([parseWeight(''), parseWeight('0.5'), parseWeight('-2'), parseWeight('0'), parseWeight('x')]).toEqual([1, 0.5, -2, null, null])
  })
  it('합계 최소 — 비우면 없음', () => {
    expect([parseWeightMin(''), parseWeightMin('100'), parseWeightMin('x')]).toEqual([null, 100, null])
  })
})

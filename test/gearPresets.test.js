import { describe, it, expect } from 'vitest'
import { gearFilters, gearKindOf } from '../src/lib/gearPresets.js'

describe('gearFilters — 속성 목록 창의 장비 조건', () => {
  it('방어 유형은 고른 능력치 요구 1 이상, 나머지는 요구 0', () => {
    expect(gearFilters('Body_Armour', { defence: 'ev' })).toEqual({
      req: { str: { max: 0 }, dex: { min: 1 }, int: { max: 0 } }, labels: ['방어 유형 회피'],
    })
    expect(gearFilters('Gloves', { defence: 'ar_es' }).req).toEqual({ str: { min: 1 }, dex: { max: 0 }, int: { min: 1 } })
    expect(gearFilters('Helmet', { defence: null })).toBe(null)
  })
  it('무기는 적은 칸만 장비 필터 최소값으로, 0·글자는 넣지 않는다', () => {
    expect(gearFilters('Bow', { pdps: '250', edps: '0', damage: 'abc' })).toEqual({ equip: { pdps: { min: 250 } }, labels: ['물리 DPS ≥ 250'] })
    expect(gearFilters('Bow', { damage: '' })).toBe(null)
  })
  it('칸이 없는 부위·마법 무기에는 넣지 않는다', () => {
    expect(gearKindOf('Wand', 'poe2')).toBe(null)
    expect(gearKindOf('Bow', 'poe1')).toBe(null) // PoE1 무기 묶음 id 미실측
    expect(gearKindOf('Gloves', 'poe1')).toBe('defence')
    expect(gearKindOf('Ring')).toBe(null)
    expect(gearFilters('Ring', { defence: 'ev' })).toBe(null)
  })
})

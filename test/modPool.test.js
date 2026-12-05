import { describe, expect, it } from 'vitest'
import { expandModPool, MOD_RECORDS_FORMAT } from '../scripts/mod-pool.mjs'

// v2026.12.05 poe2 Ring.json 첫 접두와 그 기록(줄인 것) — 기록 분리 판의 실제 모양
const RECORD = {
  affixType: 'prefix', tier: 1, valueRanges: [[1, 1], [2, 3]], group: ['ColdDamage'],
  name: { en: 'Frosted', kr: '서리 내린' },
  stats: [{ stats: [{ stat: 'attack_minimum_added_cold_damage', valueRange: [1, 1] }, { stat: 'attack_maximum_added_cold_damage', valueRange: [2, 3] }], text: { kr: '공격 시 냉기 피해 1~(2-3) 추가' } }],
}
const RECORDS = { format: MOD_RECORDS_FORMAT, records: { AddedColdDamage1: RECORD } }
const pool = (el) => ({ className: { kr: '반지' }, buckets: { normal: { prefix: [el], suffix: [] } } })

describe('모드 풀 펴기 (poe-game-data/mod-records@1)', () => {
  it('참조 원소를 기록으로 펴고 부위 칸(weight)은 원소 값을 쓴다', () => {
    const out = expandModPool(pool({ id: 'AddedColdDamage1', weight: 7 }), RECORDS, 'Ring')
    expect(out.buckets.normal.prefix[0]).toEqual({ id: 'AddedColdDamage1', ...RECORD, weight: 7 })
    expect(out.className).toEqual({ kr: '반지' })
  })

  it('stats 가 있는 원소(옛 판 · 에센스 버킷)는 그대로 둔다', () => {
    const old = { id: 'AddedColdDamage1', ...RECORD, weight: 1, effect: { kr: 'x' } }
    expect(expandModPool(pool(old), null, 'Ring').buckets.normal.prefix[0]).toEqual(old)
  })

  it('참조 모양인데 기록 파일이 없거나 기록에 없는 id 면 멈춘다 — 빈 표로 넘어가지 않게', () => {
    expect(() => expandModPool(pool({ id: 'AddedColdDamage1', weight: 1 }), null, 'Ring')).toThrow(/기록 파일이 없습니다/)
    expect(() => expandModPool(pool({ id: 'Nope', weight: 1 }), RECORDS, 'Ring')).toThrow(/기록에 없는 모드 Nope/)
  })

  it('펴낸 모드를 고쳐도 공유 기록과 다른 부위가 바뀌지 않는다(scaleShownUnits 는 자리에서 고친다)', () => {
    const a = expandModPool(pool({ id: 'AddedColdDamage1', weight: 1 }), RECORDS, 'Ring')
    a.buckets.normal.prefix[0].stats[0].stats[0].valueRange = [9, 9]
    const b = expandModPool(pool({ id: 'AddedColdDamage1', weight: 1 }), RECORDS, 'Amulet')
    expect(b.buckets.normal.prefix[0].stats[0].stats[0].valueRange).toEqual([1, 1])
    expect(RECORD.stats[0].stats[0].valueRange).toEqual([1, 1])
  })
})

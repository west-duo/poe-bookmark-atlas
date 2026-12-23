import { describe, it, expect } from 'vitest'
import { tradeStatId, createRuleMatcher, fillFromRules } from '../scripts/unique-rule-ids.mjs'

// 규칙은 lock 판 poe1/stat-rules.json, 조건은 카카오 거래소 목록의 실제 표기(2026-12-23). 틀려도 화면은 조용히 틀린 조건을 넣는다.
const rule = (stats, ...kr) => ({ stats, id: tradeStatId(stats), en: [], kr: kr.map(([conds, text, handlers = []]) => ({ conds, text, handlers })) })
const rules = [
  rule(['base_mana_cost_-%'], [['1|#'], '스킬의 마나 소모 {0}% 감소'], [['#|-1'], '스킬의 마나 소모 {0}% 증가', [[0, 'negate']]]),
  rule(['avoid_interruption_while_casting_%'], [['1|99'], '시전하는 동안 {0}%의 확률로 기절 무시'], [['100|#'], '시전하는 동안 기절 무시']),
  rule(['map_experience_gain_+%'], [['#'], '경험치 획득 {0}% 증가']),
  rule(['experience_gain_+%'], [['1|#'], '경험치 획득 {0}% 증가'], [['#|-1'], '경험치 획득 {0}% 감소', [[0, 'negate']]]),
]
const entries = [
  { id: 'explicit.stat_474294393', text: '스킬의 마나 소모 #% 감소' },
  { id: 'explicit.stat_1916706958', text: '시전하는 동안 #%의 확률로 기절 무시' },
  { id: 'explicit.stat_57434274', text: '경험치 획득 #% 증가(지도)' },
  { id: 'explicit.stat_3666934677', text: '경험치 획득 #% 증가' },
  { id: 'explicit.effect_1', text: '광기의 수용 부여' },
  { id: 'explicit.stat_4089743927|1|66', text: '투구에 장착된 스킬에 #레벨 치명타 피해 증가 보조 효과 적용' },
  { id: 'explicit.stat_4089743927|3|74', text: '장화에 장착된 스킬에 #레벨 상위 사격 공세 보조 효과 적용' },
]
const matcher = createRuleMatcher(rules, entries)
const fill = (entry) => { fillFromRules(entry, matcher); return entry.f }

describe('게임 속성 이름 → 거래소 조건', () => {
  it('번호는 속성 이름에서 계산된다 — 이름이 둘인 규칙도', () => {
    expect(tradeStatId(['base_maximum_life'])).toBe('stat_3299347043')
    expect(tradeStatId(['map_item_drop_rarity_+%', 'chart_rarity_voyage_display_stat'])).toBe('stat_918884277')
  })
  it('거래소가 반대 방향 문구로 들고 있으면 값의 부호를 뒤집고, 「항상」은 100 으로 읽는다', () => {
    expect(matcher.match('스킬의 마나 소모 (20-30)% 증가', 'explicit')).toEqual({ id: 'explicit.stat_474294393', v: [[-30, -20]] })
    expect(matcher.match('스킬의 마나 소모 10% 감소', 'explicit')).toEqual({ id: 'explicit.stat_474294393', v: [[10, 10]] })
    expect(matcher.match('시전하는 동안 기절 무시', 'explicit')).toEqual({ id: 'explicit.stat_1916706958', v: [[100, 100]] })
  })
  it('같은 문구의 지도 조건과 장비 조건을 가르고, 거래소에 없는 갈래에는 잇지 않는다', () => {
    expect(matcher.match('경험치 획득 5% 증가', 'explicit', { map: true }).id).toBe('explicit.stat_57434274')
    expect(matcher.match('경험치 획득 5% 증가', 'explicit').id).toBe('explicit.stat_3666934677')
    expect(matcher.match('경험치 획득 5% 증가', 'implicit')).toBeNull()
  })
})

describe('fillFromRules — 못 이은 줄 채우기', () => {
  it('이미 이은 줄은 두고, 지도에 붙은 장비 조건만 바로잡는다', () => {
    const exp = { t: '경험치 획득 100% 증가', id: 'explicit.stat_3666934677', v: [[100, 100]] }
    expect(fill({ n: '코텍스', b: '지도', c: null, f: [{ ...exp }] })).toEqual([{ ...exp, id: 'explicit.stat_57434274' }])
    expect(fill({ n: '반지', b: '금반지', c: 'Ring', f: [{ ...exp }] })).toEqual([exp])
  })
  it('겹쳐 적힌 「N레벨 X 부여」는 진짜 줄이 있을 때만 뺀다 · 거래소에 있으면 레벨을 빼고 잇는다', () => {
    const real = { t: '장착 시 20레벨 번개의 비호 발동', id: 'explicit.stat_1' }
    expect(fill({ n: '영구장치', b: '부적', c: 'Amulet', f: [{ t: '20레벨 번개의 비호 부여' }, { ...real }] })).toEqual([real])
    expect(fill({ n: '가짜', b: '부적', c: 'Amulet', f: [{ t: '20레벨 번개의 비호 부여' }] })).toEqual([{ t: '20레벨 번개의 비호 부여' }])
    expect(fill({ n: '광기의 신호', b: '장화', c: 'Boots', f: [{ t: '1레벨 광기의 수용 부여' }] })).toEqual([{ t: '광기의 수용 부여', id: 'explicit.effect_1' }])
  })
  it('삿된 줄이 대신하는 고정 줄 순번은 앞줄이 빠져도 같은 줄을 가리킨다 — 새로 이은 삿된 줄도', () => {
    const entry = { n: '카탈의 간헐천', b: '청금석 목걸이', c: 'Amulet',
      f: [{ t: '20레벨 번개의 비호 부여' }, { t: '장착 시 20레벨 번개의 비호 발동', id: 'explicit.stat_1' }, { t: '마나 가득', id: 'explicit.stat_2' }],
      m: [{ t: '스킬의 마나 소모 50% 증가', rf: [2] }] }
    fillFromRules(entry, matcher)
    expect(entry.m).toEqual([{ t: '스킬의 마나 소모 50% 증가', id: 'explicit.stat_474294393', v: [[-50, -50]], rf: [1] }])
  })
  it('지팡이 고유의 막기 줄은 지팡이 전용 조건으로', () => {
    const line = { t: '지팡이 장착 시 공격 피해 막기 확률 +12%', id: 'explicit.stat_1778298516', v: [[12, 12]] }
    expect(fill({ n: '피의 가시', b: '나뭇가지', c: 'Staff', f: [{ ...line }] })[0].id).toBe('explicit.stat_1001829678')
    expect(fill({ n: '반지', b: '금반지', c: 'Ring', f: [{ ...line }] })[0].id).toBe('explicit.stat_1778298516')
  })
  it('목록에서 하나 붙는 줄은 거래소 선택지 전체를 풀로 — 소아사의 진주는 투구 말고 다른 부위도', () => {
    const [line] = fill({ n: '소아사의 진주', b: '적철석 목걸이', c: 'Amulet', f: [{ t: '투구에 장착된 스킬에 20레벨 (2-164) 보조 효과 적용' }] })
    expect(line).toMatchObject({ k: 'r', r: 1 })
    expect(line.p[1]).toEqual({ t: '장화에 장착된 스킬에 20레벨 상위 사격 공세 보조 효과 적용', id: 'explicit.stat_4089743927|3|74', v: [[20, 20]] })
  })
})

// 한글 아이템 복사 — 한국어 클라이언트의 복사(Ctrl+C) 글과 같은 형식인지 고정한다.
// 입력은 2026-12-26 카카오 거래소의 실제 매물이다(fixtures/korean-listings.json — 그림·수치 범위 같은 안 쓰는 칸만 뺐다).
// 틀려도 오류가 나지 않고 붙여 넣은 곳에서 조용히 옵션이 빠지므로 글 전체를 그대로 견준다.
import { describe, it, expect } from 'vitest'
import { buildKoreanItemText, koreanItemClass } from '../src/lib/itemTextKo.js'
import { buildPobText } from '../src/lib/pobExport.js'
import listings from './fixtures/korean-listings.json'
import classPoe1 from '../src/lib/itemClassKo.poe1.json'
import classPoe2 from '../src/lib/itemClassKo.poe2.json'
import basePoe1 from '../src/lib/pobBaseMap.poe1.json'
import basePoe2 from '../src/lib/pobBaseMap.json'

const text = (...rows) => rows.join('\n')
const S = '--------'

describe('buildKoreanItemText', () => {
  it('PoE2 희귀 — 룬·훼손·제작 옵션에 꼬리표, 요구 사항 한 줄, 홈은 S', () => {
    expect(buildKoreanItemText(listings.poe2Rare, { game: 'poe2', itemClass: '갑옷' })).toBe(text(
      '아이템 종류: 갑옷', '아이템 희귀도: 희귀', '태풍 장막', '흐르는 의복', S,
      '퀄리티: +20% (augmented)', '에너지 보호막: 457 (augmented)', S,
      '요구 사항: 레벨 70, 121 지능', S, '홈: S S S', S, '아이템 레벨: 77', S,
      '방어도, 회피, 에너지 보호막 52% 증가 (rune)', '결속됨: 생명력 최대치 +60 (rune)', '결속됨: 마나 최대치 +60 (rune)', S,
      '마나 재생 속도 41% 증가 (implicit)', S,
      '정신력 +50', '지능 +23', '화염 저항 +25%', '번개 저항 +38%',
      '에너지 보호막 21% 증가 (desecrated)', '생명력 최대치 +25 (desecrated)', '에너지 보호막 76% 증가 (crafted)', S, '타락'))
  })

  it('PoE1 희귀 — 요구사항 여러 줄, 홈 연결, 영향력·두 번 타락', () => {
    expect(buildKoreanItemText(listings.poe1Twice, { game: 'poe1', itemClass: '투구' })).toBe(text(
      '아이템 종류: 투구', '아이템 희귀도: 희귀', '침울한 감옥', '악몽의 배서닛', S,
      '퀄리티: +20% (augmented)', '방어도: 367 (augmented)', '회피: 460 (augmented)', S,
      '요구사항:', '레벨: 68', '힘: 62', '민첩: 85', S, '홈: B-B-B-B', S, '아이템 레벨: 87', S,
      '불타는 화살 피해 40% 증가 (enchant)', S,
      '스킬의 마나 점유 효율 11% 증가 (implicit)', '공격의 마나 소모 25% 감소 (implicit)', S,
      '방어도 +138 (fractured)', '회피 +142 (fractured)', '주문 피해 억제 확률 +14%', '생명력 최대치 +138', '냉기 저항 +47%', '카오스 저항 +16%',
      '장착된 투사체 젬 레벨 +1 (crafted)', '투사체가 대상을 추가 관통 (crafted)', S,
      '작열의 총주교 아이템', '세계 포식자 아이템', '분열된 아이템', S, '두 번 타락'))
  })

  it('부여 스킬은 (augmented) 없이, 두 줄 고정 속성은 맨 끝 줄에만 꼬리표', () => {
    // 줄마다 붙이면 피오비 아틀라스가 두 줄을 한 옵션으로 잇지 못해 옵션이 빠진다.
    const out = buildKoreanItemText(listings.poe2Unique, { game: 'poe2', itemClass: '단검' })
    expect(out).toContain('스킬 부여: 13레벨 피의 희생\n')
    expect(out).toContain(text(S, '이 무기의 매복 명중이 준 피해의 28%와 동일한', '타락한 피를 명중 시 유발 (implicit)', S))
  })

  it('PoE1 의 변이·도가니 옵션은 꼬리표 없이 일반 옵션 구역에 둔다 — 읽는 쪽이 모르는 꼬리표다', () => {
    const item = { rarity: 'Unique', name: '가', typeLine: '금테', baseType: '금테',
      explicitMods: [{ description: '모든 원소 저항 +35%', flags: { mutated: true } }], crucibleMods: [{ description: '주문 치명타 확률 +9%' }] }
    expect(buildKoreanItemText(item, { game: 'poe1' })).toContain(text(S, '모든 원소 저항 +35%', '주문 치명타 확률 +9%'))
    expect(buildKoreanItemText(item, { game: 'poe2' })).toContain('모든 원소 저항 +35% (mutated)')
  })

  it('마법 플라스크 — 이름 한 줄, 값 자리가 있는 속성은 번호대로 끼운다', () => {
    expect(buildKoreanItemText(listings.poe2Flask, { game: 'poe2', itemClass: '생명력 플라스크' })).toContain(text(
      '아이템 희귀도: 마법', '활력 감소의 극한의 생명력 플라스크 - 방대함', S,
      '3초 동안 1794 (augmented) 생명력 회복', '사용 시 충전 101 (augmented) 중 10 소모', '현재 충전량: 0', S))
  })

  it('장막 옵션은 거래소가 준 이름 그대로, 영향력은 옵션 뒤', () => {
    expect(buildKoreanItemText(listings.poe1Veiled, { game: 'poe1' })).toContain(text('장막 접두어', S, '작열의 총주교 아이템'))
    expect(buildKoreanItemText(listings.poe1Rare, { game: 'poe1' })).toContain(text(S, '쉐이퍼 아이템', '대속자 아이템', '분열된 아이템'))
  })

  it('종류를 모르면 종류 줄만 뺀다 · 일반·미확인 아이템은 「상급」 없이 베이스 이름', () => {
    expect(buildKoreanItemText({ rarity: 'Rare', identified: false, name: '', typeLine: '상급 흐르는 의복', baseType: '흐르는 의복' }, { game: 'poe2' }))
      .toBe(text('아이템 희귀도: 희귀', '흐르는 의복', S, '미확인'))
    expect(buildKoreanItemText({ rarity: 'Normal', typeLine: '상급 철제 반지', baseType: '철제 반지', ilvl: 5 }, { game: 'poe1' }))
      .toBe(text('아이템 희귀도: 일반', '철제 반지', S, '아이템 레벨: 5'))
  })

  it('아이템 종류 — 같은 영문이 게임마다 다른 한글이고, 두 종류에 걸친 이름은 비운다', () => {
    const poe1 = (item) => koreanItemClass(item, basePoe1, classPoe1)
    const poe2 = (item) => koreanItemClass(item, basePoe2, classPoe2)
    expect(poe2({ baseType: '황금 호신부' })).toBe('호신부')
    expect(poe2({ baseType: '체인질링 부적' })).toBe('부적')
    expect(poe1({ baseType: '악몽의 배서닛' })).toBe('투구')
    expect(poe1({ baseType: '곰 부적' })).toBeNull() // Ursine Charm(부적) · Ursa Talisman(목걸이)
    // 실제 부적 목걸이 매물의 그림 주소(2DItems/Amulets/TalismanRed1)
    expect(poe1({ baseType: '곰 부적', icon: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQW11bGV0cy9UYWxpc21hblJlZDEiLCJ3IjoxLCJoIjoxLCJzY2FsZSI6MSwiZnJhY3R1cmVkIjp0cnVlfV0/1e92a4bc15/TalismanRed1.png' })).toBe('목걸이')
    expect(poe1({ baseType: '모르는 베이스' })).toBeNull()
  })
})

describe('영문 복사 — 옵션 갈래 (같은 매물)', () => {
  const lines = (item) => buildPobText(item, {}, { en: true }).text.split('\n')
  it('PoE2 룬 옵션·부여 스킬이 들어가고 홈은 S — 2026-12-26 까지 빠지던 것', () => {
    expect(lines(listings.poe2Rare)).toEqual(expect.arrayContaining(['Sockets: S S S', '방어도, 회피, 에너지 보호막 52% 증가 (rune)', '에너지 보호막 21% 증가 (desecrated)', '에너지 보호막 76% 증가 (crafted)']))
    expect(lines(listings.poe2Unique)).toContain('스킬 부여: 13레벨 피의 희생')
  })
  it('PoE1 은 flags 로 온 분열·제작에 꼬리표, 홈은 색 그대로', () => {
    expect(lines(listings.poe1Rare)).toEqual(expect.arrayContaining(['Sockets: B-R-G-R-B-W', '스킬의 마나 점유 효율 15% 증가 (fractured)', '에너지 보호막 최대치 +69 (crafted)']))
  })
})

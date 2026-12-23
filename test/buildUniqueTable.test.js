import { describe, it, expect } from 'vitest'
import { htmlLines, valuesByKey, matchLine, linesOf, preferPlainIds, applyObserved, parseUniquePage, chargeRows, pageVariants, ascendingRanges, fixCard, freshImplicits, baseImplicitBlocks, uniqueLines, skillLine, missingUniques, tradeNamed, mergeTiers, modBlocks, slugOfName, parsePagePool } from '../scripts/build-unique-table.mjs'
import { fixedTemplatesOf } from '../src/lib/modLineMatch.js'

// 문구는 poe2db 저장 HTML·거래소 목록의 실제 표기(2026-09-23). 틀려도 조용한 판정이라 대표 줄만 고정한다.
const index = new Map([
  ['방어도 #% 증가', ['explicit.stat_2866361420']],
  ['방어도 #% 증가(특정)', ['explicit.stat_1062208444']],
  ['이동 속도 #% 증가', ['explicit.stat_2250533757']],
  ['회피 #', ['explicit.stat_2144192055']],
  ['회피 #(특정)', ['explicit.stat_53045048']],
])

describe('htmlLines — poe2db 칸 → 게임 문구', () => {
  it('범위 대시·키워드 표기를 게임 문구로 바꾼다', () => {
    const html = `<a class="KeywordPopups">방어도</a> <span class='mod-value'>(100<span class="ndash">—</span>150)</span>% 증가`
    expect(htmlLines(html)).toEqual(['방어도 (100-150)% 증가'])
    expect(htmlLines('[HitDamage|명중] 시 (15-30)%의 확률로')).toEqual(['명중 시 (15-30)%의 확률로'])
  })
})

describe('matchLine — 거래소 조건 잇기', () => {
  it('로컬·전역 짝은 유형 속성 목록에 있는 쪽을 고른다 (탐욕의 포옹 방어도 %)', () => {
    const pool = new Set(['explicit.stat_1062208444'])
    expect(matchLine('방어도 (100-150)% 증가', index, pool).ids).toEqual(['explicit.stat_1062208444'])
  })
  it('유형 목록으로도 못 가르면 고르지 않고 후보로 남긴다 (다이바타의 바람 회피 +100)', () => {
    expect(matchLine('회피 +100', index, new Set()).ids).toHaveLength(2)
  })
  it('감소 문구는 극성을 뒤집어 잇고 값은 음수로 읽는다 (이동 속도 20% 감소)', () => {
    const got = matchLine('이동 속도 20% 감소', index, null)
    expect(got.ids).toEqual(['explicit.stat_2250533757'])
    expect(valuesByKey('이동 속도 20% 감소', got.keys[0], got.flip)).toEqual([[-20, -20]])
  })
})

describe('linesOf — 칸 묶음', () => {
  it('내부용 줄은 빼고 무작위 풀 자리는 표시만 남긴다', () => {
    const counts = { hidden: 0 }
    const out = linesOf([['visual use power charges elemental epk [1]'], ['[3 Random Socket Modifiers]']], index, null, counts)
    expect(counts.hidden).toBe(1)
    // 풀을 모르는 자리도 붙는 개수는 남긴다
    expect(out).toEqual([{ t: '[3 Random Socket Modifiers]', k: 'r', r: 3 }])
  })
})

// 2026-11-15: 카카오 거래소가 살점 도가니 키스톤 선택지(`explicit.stat_3831171903|n`)를 영문에서 한글로 옮겼다.
describe('키스톤 선택지 한글화 뒤에도 같은 표', () => {
  it('고정 줄이 전용 조건과 선택지에 함께 맞으면 전용 조건 (조프리의 성역 「맹신자의 서약」)', () => {
    expect(preferPlainIds(['explicit.stat_1315418254', 'explicit.stat_3831171903|33'])).toEqual(['explicit.stat_1315418254'])
    // 보통 조건이 둘이면 그대로 후보로 둔다 (부랑자의 포옹 「정신력 +50」)
    expect(preferPlainIds(['explicit.stat_3981240776', 'explicit.stat_2704225257'])).toEqual(['explicit.stat_3981240776', 'explicit.stat_2704225257'])
  })

  it('영문으로 관찰한 키스톤(「Blood Magic」)도 한글 선택지(「혈마법」)로 풀을 채운다', () => {
    const entry = { n: '살점 도가니', b: '다이아몬드', f: [{ t: 'Random 1 Keystone Passive Skill [1,33]', k: 'r', r: 1 }] }
    const entries = [
      { id: 'explicit.stat_3831171903|5', text: '혈마법' },
      { id: 'explicit.stat_3831171903|19', text: '오아시스' },
    ]
    const obs = { n: 1, l: [{ h: 'explicit.stat_3831171903|5', t: 'Blood Magic', c: 1 }] }
    applyObserved(entry, obs, { entries, regular: new Set(), names: new Map([['blood magic', '혈마법']]) })
    expect(entry.f[0].p).toEqual([
      { t: '혈마법', id: 'explicit.stat_3831171903|5' },
      { t: '오아시스', id: 'explicit.stat_3831171903|19' },
    ])
  })
})

describe('parseUniquePage — PoE1 삿된(Foulborn) 구역', () => {
  // poedb.tw/kr/Unique_item 2026-11-16 저장본에서 줄인 마크업 — 카드 하나가 (바뀌는 고정 속성 → 삿된 속성 하나) 짝이다
  const card = (name, explicit, mutated, extra = '') => `<div class="col"><div class="d-flex border-top rounded"><div class="flex-shrink-0"><a class="UniqueItems UniqueItem" href="X"><img src="a.webp" /></a></div><div class="flex-grow-1 ms-2"><a class="UniqueItems UniqueItem" href="X">${name}</a><div class="explicitMod">${explicit}</div><div><span class="mutatedMod">${mutated}</span> <i data-hover="?s=Data" class="fas fa-info-circle"></i> ${extra}</div></div></div></div>`
  const html = '<div class="col"><a href="X"><span class="uniqueName">에일러덱스</span> <span class="uniqueTypeLine">아게이트 목걸이</span></a><div class="explicitMod">생명력 최대치 +30</div></div>' +
    '<div id="Foulborn고유아이템" class="tab-pane fade"><div class="card mb-2 "><h5 class="card-header">Foulborn 고유 아이템 /3 </h5>' +
    card('에일러덱스', '생명력 최대치 +30', '<div>섬뜩한 충전기</div><div><span class="item_description">(설명문)</span></div>') +
    card('에일러덱스', '생명력 최대치 +30', '<div>마나 최대치 +50</div>') +
    card('에일러덱스', '생명력 최대치 +30', '<div>게임에 없는 속성</div>', '<i class="fa-solid fa-bug text-danger" data-bs-toggle="tooltip" data-bs-title="Not in game"></i>') +
    '</div></div><div id="Uniqueitem" class="tab-pane fade"><a class="UniqueItems UniqueItem" href="Y">위키 링크</a></div>'

  it('카드 여러 장의 삿된 속성을 한 고유로 모으고, 설명문·「Not in game」 카드·뒤 탭은 뺀다', () => {
    const { cards, mutated } = parseUniquePage(html)
    expect(cards.map((c) => c.name)).toEqual(['에일러덱스'])
    expect([...mutated.keys()]).toEqual(['에일러덱스'])
    // replaces — 삿된 속성마다 그 카드에서 바뀌는 고정 속성
    expect(mutated.get('에일러덱스')).toEqual({ explicit: [], mutated: [['섬뜩한 충전기'], ['마나 최대치 +50']], replaces: [[['생명력 최대치 +30']], [['생명력 최대치 +30']]], partial: true })
  })
})

describe('선도자의 상징 — 베이스 변형과 충전 자리', () => {
  const pop = (base, implicit, explicit) => `<div class="newItemPopup UniquePopup " > <div class="itemHeader doubleLine"> <div class="itemName"> <span class="lc">선도자의 상징</span> </div> <div class="itemName typeLine"> <span class="lc">${base}</span> </div> </div><div class="implicitMod">${implicit}</div>${explicit.map((x) => `<div class="explicitMod">${x}</div>`).join('')}</div>`
  it('충전 자리는 적힌 종류만 — 다른 충전이 함께 든 줄은 뺀다', () => {
    const rows = [{ t: '권능 충전 하나당 피해 5% 증가' }, { t: '격분 충전 하나당 피해 5% 증가' }, { t: '최대 권능 충전 상태에서 저주 1회 추가 적용 가능' }, { t: '생명력 최대치 +10' }]
    expect(chargeRows('[Three Power Charge mods]', rows).map((r) => r.t)).toEqual(['권능 충전 하나당 피해 5% 증가', '최대 권능 충전 상태에서 저주 1회 추가 적용 가능'])
    expect(chargeRows('[Two Frenzy Charge mods and one Power Charge Mod]', rows)).toHaveLength(3)
    expect(chargeRows('[Random Keystone]', rows)).toBe(rows)
  })
  it('같은 베이스 변형(쌍보석 3종)은 공통 줄만 남기고 충전 자리를 하나로 합친다', () => {
    const html = pop('루비 반지', '화염 저항 +20%', ['최대 생명력 5% 증가', '[Three Endurance Charge mods]']) +
      pop('쌍보석 반지', '냉기 및 번개 저항 +12%', ['최대 생명력 5% 증가', '[Two Frenzy Charge mods and one Power Charge Mod]']) +
      pop('쌍보석 반지', '화염 및 냉기 저항 +12%', ['최대 생명력 5% 증가', '[Two Endurance Charge mods and one Frenzy Charge Mod]'])
    const v = pageVariants(html, '선도자의 상징')
    expect(v.map((x) => x.base)).toEqual(['루비 반지', '쌍보석 반지'])
    expect(v[1]).toEqual({ base: '쌍보석 반지', implicit: [], explicit: [['최대 생명력 5% 증가'], ['[Frenzy Charge, Power Charge, Endurance Charge mods]']] })
  })
})

describe('matchLine — 숫자가 박힌 거래소 조건', () => {
  const index = new Map([
    ['희귀 또는 고유 적 명중 시 영혼 1개 포식, 1초마다 최대 1번 포식', ['explicit.stat_2103621252']],
    ['스킬이 투사체 1개 추가 발사', ['explicit.stat_74338099']],
    ['효과를 받는 동안 스킬이 투사체 1개 추가 발사', ['explicit.stat_323705912']],
    ['화염 저항 #%', ['explicit.stat_3372524247']],
    ['명중당하면 30레벨 그림자 형상 발동', ['explicit.stat_2603798371']],
  ])
  // 게임 사전(poe1/dict/stats.json)의 한국어 키 일부 — `#` 형태가 있는 것만 근거가 된다
  const opts = { fixedTemplates: fixedTemplatesOf(['희귀 또는 고유 적 명중 시 영혼 1개 포식, #초마다 최대 1번 포식', '스킬이 투사체 #개 추가 발사', '명중당하면 20레벨 그림자 형상 발동', '명중당하면 30레벨 그림자 형상 발동']) }
  it('숫자만 다르고 사전에 `#` 형태가 있으면(헤드헌터 삿된 「0.25초마다」) 그 조건 하나로 잇고 값은 비운다', () => {
    expect(matchLine('희귀 또는 고유 적 명중 시 영혼 1개 포식, 0.25초마다 최대 1번 포식', index, null, false, opts)).toEqual({ ids: ['explicit.stat_2103621252'], keys: ['희귀 또는 고유 적 명중 시 영혼 1개 포식, 1초마다 최대 1번 포식'], flip: false })
    expect(matchLine('스킬이 투사체 3개 추가 발사', index, null, false, opts).ids).toEqual(['explicit.stat_74338099'])
  })
  it('사전에 `#` 형태가 없으면 숫자가 조건을 가르는 것이라 잇지 않는다 — 그림자 형상 20레벨 ↔ 30레벨', () => {
    expect(matchLine('명중당하면 20레벨 그림자 형상 발동', index, null, false, opts).ids).toEqual([])
  })
  it('사전을 주지 않으면(확장 런타임) 이 규칙을 쓰지 않는다', () => {
    expect(matchLine('스킬이 투사체 3개 추가 발사', index, null).ids).toEqual([])
  })
  it('글자가 다르면 잇지 않는다 — 앞말이 붙은 다른 조건과 섞지 않는다', () => {
    expect(matchLine('고유 적 명중 시 영혼 1개 포식, 0.5초마다 최대 1번 포식', index, null, false, opts).ids).toEqual([])
    expect(matchLine('최근 4초 이내 스킬이 투사체 2개 추가 발사', index, null, false, opts).ids).toEqual([])
  })
})

describe('PoE2 1.0 목록과 매물의 차이 메우기 (2026-12-23 매물 확인)', () => {
  it('여는 괄호를 잃은 키워드는 한글만 남긴다', () => {
    expect(htmlLines('방패를 올린 동안 명중을 <span>Block</span>막아낼] 시 방어 상승 획득')).toEqual(['방패를 올린 동안 명중을 막아낼 시 방어 상승 획득'])
    expect(htmlLines('[3 Random Socket Modifiers]')).toEqual(['[3 Random Socket Modifiers]'])
  })
  it('뒤집힌 범위만 작은 수부터로', () => {
    expect(ascendingRanges('효과 (50-40)% 감소')).toBe('효과 (40-50)% 감소')
    expect(ascendingRanges('피해량 (-10--5)%')).toBe('피해량 (-10--5)%')
    expect(ascendingRanges('피해 (20-31)~(32-49) 추가')).toBe('피해 (20-31)~(32-49) 추가')
  })
  it('믿음의 분광기는 자리표시로 되돌리고, 다른 고유의 같은 문구는 두고, 매물에 없는 줄은 뺀다', () => {
    expect(fixCard('믿음의 분광기', [['모든 스킬 레벨 +(1-3)']])).toEqual([['모든 Specific Skill 스킬 레벨 +(1-3)']])
    expect(fixCard('다른 고유', [['모든 스킬 레벨 +(1-3)']])).toEqual([['모든 스킬 레벨 +(1-3)']])
    expect(fixCard('시신걸음', [['힘 +(5-10)'], ['스킬 부여: 부패']])).toEqual([['힘 +(5-10)']])
  })
  it('같은 문구의 낡은 값만 베이스 값으로 — 서판 사용 횟수와 다른 줄은 둔다', () => {
    const base = [['플라스크로 회복하는 생명력 (30-40)% 증가']]
    expect(freshImplicits([['호신부 슬롯 (1-3)개 보유'], ['플라스크로 회복하는 생명력 (20-30)% 증가']], base))
      .toEqual([['호신부 슬롯 (1-3)개 보유'], ['플라스크로 회복하는 생명력 (30-40)% 증가']])
    expect(freshImplicits([['지도에 방사능 노출 추가, 잔여 사용 횟수 1회']], [['지도에 방사능 노출 추가, 잔여 사용 횟수 10회']]))
      .toEqual([['지도에 방사능 노출 추가, 잔여 사용 횟수 1회']])
  })
  it('이름이 같고 속성이 다른 베이스는 고르지 않는다', () => {
    const b = (kr, text) => ({ name: { kr }, implicits: [{ lines: [{ text: { kr: text } }] }] })
    const map = baseImplicitBlocks([b('쌍보석 반지', '화염 저항 +12~16%'), b('쌍보석 반지', '냉기 저항 +12~16%'), b('분광 반지', '모든 원소 저항 +7~10%')])
    expect(map.has('쌍보석 반지')).toBe(false)
    expect(map.get('분광 반지')).toEqual([['모든 원소 저항 +(7-10)%']])
  })
  it('「감속 효력」의 감속은 이름이라 뒤집지 않고, 값에 붙은 감속만 뒤집는다', () => {
    const index = new Map([['디버프의 감속 효력 #% 증가', ['explicit.stat_924253255']], ['저주 활성화 속도 #% 가속', ['explicit.x']]])
    expect(matchLine('디버프의 감속 효력 (10-20)% 감소', index, null)).toMatchObject({ ids: ['explicit.stat_924253255'], flip: true })
    expect(matchLine('저주 활성화 속도 (10-20)% 감속', index, null)).toMatchObject({ ids: ['explicit.x'], flip: true })
  })
  it('거래소가 다른 이름으로 부르는 스킬과 이름이 같은 조건 둘', () => {
    const index = new Map([['스킬 부여: #레벨 생명력 잔류물', ['skill.life_remnants']], ['스킬 부여: #레벨 부패', ['skill.a', 'skill.b']]])
    expect(skillLine('스킬 부여: 레벨 10 생명 잔류물', index)).toEqual({ t: '스킬 부여: 레벨 10 생명 잔류물', id: 'skill.life_remnants', v: [[10, 10]] })
    expect(skillLine('스킬 부여: 레벨 13 부패', index)).toEqual({ t: '스킬 부여: 레벨 13 부패', alt: ['skill.a', 'skill.b'] })
    expect(skillLine('스킬 부여: 방패 들기', index)).toBeNull()
  })
  it('스킬 부여 중복만 하나로', () => {
    const t = (s) => ({ t: s })
    expect(uniqueLines([t('스킬 부여: 레벨 13 부패'), t('스킬 부여: 레벨 13 부패'), t('스킬 부여: 부패'), t('힘 +5'), t('힘 +5')]).map((l) => l.t))
      .toEqual(['스킬 부여: 레벨 13 부패', '힘 +5', '힘 +5'])
  })
})

describe('PoE1 목록에 없는 고유 채우기 (2026-12-23)', () => {
  const e = (name, type, more = {}) => ({ name, type, flags: { unique: true }, ...more })
  const items = { result: [
    { id: 'armour', entries: [
      e('타뷸라 라사', '단순한 로브'), e('황혼의 황폐', '옛 장갑', { disc: 'legacy' }), e('황혼의 황폐', '새 장갑'),
      e('데쉬렛의 조임쇠', '강철 건틀릿', { disc: 'legacy' }), e('헤드헌터', '가죽 허리띠'), e('헤드헌터', '옛 허리띠', { disc: 'legacy' }),
      { type: '단순한 로브' },
    ] },
    { id: 'jewel', entries: [e('집중 전투', '진홍색 주얼'), e('집중 전투', '코발트색 주얼')] },
    { id: 'tincture', entries: [e('들불 체관 ', '재껍질 팅크')] },
    { id: 'map', entries: [e('액턴의 악몽', '지도', { disc: 'map' }), e('교두보', '지도', { disc: 'map' })] },
    { id: 'currency', entries: [e('비전의 첫 번째 조각', '조각')] },
  ] }
  const known = [{ n: '헤드헌터', b: '가죽 허리띠' }, { n: '집중 전투', b: '진홍색 주얼' }, { n: '들불 체관', b: '재껍질 팅크' }]

  it('없는 이름과 지금 베이스만 고른다 — 유산은 그것뿐일 때만, 지도·조각과 이미 있는 이름의 옛 베이스는 뺀다', () => {
    expect(missingUniques(items, known)).toEqual([
      { name: '타뷸라 라사', base: '단순한 로브' }, { name: '황혼의 황폐', base: '새 장갑' },
      { name: '데쉬렛의 조임쇠', base: '강철 건틀릿', legacy: true }, { name: '집중 전투', base: '코발트색 주얼' },
    ])
  })
  it('기존 항목의 이름·베이스를 거래소 표기로 — 못 찾으면 그대로', () => {
    expect(tradeNamed({ n: '들불 체관', b: '재껍질 팅크', c: null }, items)).toEqual({ n: '들불 체관 ', b: '재껍질 팅크', c: null })
    expect(tradeNamed({ n: '액턴의 악몽', b: '지도 (1등급)' }, items)).toEqual({ n: '액턴의 악몽', b: '지도' })
    const gone = { n: '헤드헌터', b: '없는 허리띠' }
    expect(tradeNamed(gone, items)).toBe(gone)
  })
  it('티어만 다른 풀 줄은 합치고, 문구가 다르면 따로 둔다', () => {
    expect(mergeTiers([
      { t: '적 기절 시 (10-19)%의 확률로 인내 충전 획득', id: 'a', v: [[10, 19]] }, { t: '적 기절 시 (20-30)%의 확률로 인내 충전 획득', id: 'a', v: [[20, 30]] },
      { t: '방어도의 2% 적용', id: 'b', v: [[2, 2]] }, { t: '방어도의 3% 적용', id: 'b', v: [[3, 3]] },
      { t: '피해 5% 증가', id: 'c', v: [[5, 5]] }, { t: '피해 5% 감소', id: 'c', v: [[-5, -5]] },
      { t: '저항에 (-5--4)% 추가', id: 'd', v: [[-5, -4]] }, { t: '저항에 (-7--6)% 추가', id: 'd', v: [[-7, -6]] },
    ])).toEqual([
      { t: '적 기절 시 (10-30)%의 확률로 인내 충전 획득', id: 'a', v: [[10, 30]] }, { t: '방어도의 (2-3)% 적용', id: 'b', v: [[2, 3]] },
      { t: '피해 5% 증가', id: 'c', v: [[5, 5]] }, { t: '피해 5% 감소', id: 'c', v: [[-5, -5]] },
      { t: '저항에 (-7--4)% 추가', id: 'd', v: [[-7, -4]] },
    ])
  })
  it('게임 데이터 줄 — 단일 범위만 괄호로, 빈 줄은 버린다', () => {
    expect(modBlocks([
      { lines: [{ stat: 'local_physical_damage_reduction_rating_+%', text: { kr: '방어도 80~100% 증가' } }] },
      { lines: [{ stat: 'attack_minimum_added_fire_damage', text: { kr: '공격 시 화염 피해 (12-15)~(25-30) 추가' } }, { stat: 'attack_maximum_added_fire_damage', text: { kr: null } }] },
    ])).toEqual([['방어도 (80-100)% 증가'], ['공격 시 화염 피해 (12-15)~(25-30) 추가']])
    expect(slugOfName("Demigod's Touch")).toBe('Demigods_Touch')
  })
  it('변형끼리 같은 줄이 없으면 줄 전체를 풀로, 베이스 칸이 비면 받은 베이스로', () => {
    const card = (name, base, ...mods) => `<div class="newItemPopup"><div class="itemName"><span class="lc">${name}</span></div><div class="itemName typeLine"><span class="lc">${base}</span></div>${mods.map((m) => `<div class="explicitMod">${m}</div>`).join('')}</div>`
    const steel = card('강철의 군주', '진청록색 주얼', '가 1% 증가', '나 2% 증가') + card('강철의 군주', '진청록색 주얼', '나 2% 증가', '다 3% 증가') + card('강철의 군주', '진청록색 주얼', '다 3% 증가', '가 1% 증가')
    expect(pageVariants(steel, '강철의 군주')[0]).toMatchObject({ explicit: [], pool: { pick: 2, lines: [['가 1% 증가'], ['나 2% 증가'], ['다 3% 증가']] } })
    expect(pageVariants(card('파괴의 살', '', '가 1% 증가'), '파괴의 살', '무거운 화살통')[0]).toMatchObject({ base: '무거운 화살통', explicit: [['가 1% 증가']] })
    expect(pageVariants(card('파괴의 살', '', '가 1% 증가'), '파괴의 살')).toEqual([])
  })
  it('설명 뒤에 가중치 열이 있는 표도 설명을 읽는다(빼앗긴 것)', () => {
    const html = '<h5 class="card-header">Charm Mods /1 </h5><table><thead><tr><th>이름</th><th>레벨</th><th>Pre/Suf</th><th>Description</th><th>Weight</th></tr></thead><tbody><tr><td>저거넛의</td><td>1</td><td>접두어</td><td><span>힘 8% 증가</span></td><td>100</td></tr></tbody></table>'
    expect([...parsePagePool(html, '빼앗긴 것')]).toEqual([{ t: '힘 8% 증가' }])
    expect(parsePagePool(html, '다른 고유')).toBeNull()
  })
  it('매물 줄은 레벨 없는 스킬 부여에도 이어지고, 끝이 굴림 범위인 줄도 버리지 않는다', () => {
    const entries = [{ id: 'explicit.effect_1', text: '시간의 선구자 소환 부여' }, { id: 'explicit.stat_2', text: '회피 +#' }]
    const entry = { n: '얽매이지 않은 흐름', b: '헝겊 허리띠', c: 'Belt', f: [{ t: '1레벨 시간의 선구자 소환 부여' }] }
    applyObserved(entry, { l: [{ h: 'explicit.effect_1', t: '시간의 선구자 소환 부여', c: 10 }, { h: 'explicit.stat_2', t: '회피 +(20-40)', c: 10, lo: 20, hi: 40 }] }, { entries, regular: new Set() })
    expect(entry.f[0].id).toBe('explicit.effect_1')
    expect(entry.f[1]).toMatchObject({ t: '매물에서 본 속성', o: 1, p: [{ t: '회피 +(20-40)', id: 'explicit.stat_2', v: [[20, 40]] }] })
  })
  it('바뀌기 전 매물의 줄(w)은 고정 줄을 무작위로 바꾸지 않고, 매물이 확인해 준 짝(y)은 값도 받는다', () => {
    const entries = [{ id: 'explicit.stat_1', text: '반경 내 지능이 40 이상이면 황폐의 시전 속도 #% 증가' }, { id: 'explicit.stat_2', text: '반경 내 지능이 40 이상이면 황폐의 이동 방해 지속시간 #% 증가' }, { id: 'explicit.stat_3', text: '한 번에 덫 최대 #개 추가 설치' }]
    const make = () => ({ n: '퍼져가는 부패', b: '코발트색 주얼', c: 'Jewel', f: [{ t: '반경 내 지능이 40 이상이면 황폐의 시전 속도 30% 감소', id: 'explicit.stat_1', v: [[-30, -30]] }] })
    const old = { h: 'explicit.stat_2', t: '반경 내 지능이 40 이상이면 황폐의 이동 방해 지속시간 50% 증가', c: 10, lo: 50, hi: 50 }
    const ctx = { entries, regular: new Set() }
    const entry = make()
    applyObserved(entry, { l: [{ ...old, w: 1 }] }, ctx)
    expect(entry.f).toEqual([make().f[0], { t: '매물에서 본 속성', k: 'r', o: 1, p: [{ t: old.t, id: old.h, v: [[50, 50]] }] }])
    const trap = { n: '저렴한 건축 모조품', b: '진청록색 주얼', c: 'Jewel', f: [{ t: '한 번에 설치 가능한 덫 5개 감소' }] }
    applyObserved(trap, { l: [{ h: 'explicit.stat_3', t: '한 번에 설치 가능한 덫 5개 감소', c: 10, lo: -5, hi: -5, y: 1 }] }, ctx)
    expect(trap.f).toEqual([{ t: '한 번에 설치 가능한 덫 5개 감소', id: 'explicit.stat_3', v: [[-5, -5]] }])
  })
})

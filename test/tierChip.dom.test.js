// @vitest-environment jsdom
// tier-chip.js — 능력치 필터 행에 T1 T2 T3 칩을 붙인다.
//
// 클래스 이름에 기대지 않고 "이름 텍스트 + 최소/최대 입력칸" 구조만으로 행을 찾는지 검증한다.
// 앞쪽 describe 들은 그 규칙이 여러 형태의 DOM 에서 버티는지 보고, 맨 아래
// '실제 거래소 마크업' describe 는 2026-09-04 에 라이브 페이지에서 그대로 떠온 것으로 확인한다.

import { describe, it, expect, beforeEach } from 'vitest'
import { attachTierChips, rowStatText, rowStatId, rowTierStatId, CHIP_CLASS, ASK_CLASS } from '../src/content/tier-chip.js'
import { classFromQuery } from '../src/lib/itemClass.js'
import { buildStatIdIndex, buildStatIdGroups } from '../src/lib/statMap.js'
import poe2Table from '../src/lib/statTiers.poe2.json'
import baseMap from '../src/lib/pobBaseMap.json'

const table = {
  Ring: {
    'stat.fire_res': [
      { t: 1, l: 82, v: [[41, 45]] },
      { t: 2, l: 71, v: [[36, 40]] },
      { t: 3, l: 60, v: [[31, 35]] },
    ],
    'stat.added_fire': [{ t: 1, l: 75, v: [[25, 29], [37, 45]] }], // 슬롯 둘 — 평균으로 넣는다
    'stat.three_slots': [{ t: 1, l: 75, v: [[1, 2], [3, 4], [5, 6]] }], // 슬롯 셋 — multi-slot
  },
}

function el(tag, props = {}) {
  const node = document.createElement(tag)
  Object.assign(node, props)
  return node
}

/** 평평한 구조: <div><span>이름</span><input 최소><input 최대></div> */
function flatRow(name, minPh = '최소', maxPh = '최대') {
  const row = el('div')
  row.appendChild(el('span', { textContent: name }))
  const min = el('input', { placeholder: minPh })
  const max = el('input', { placeholder: maxPh })
  row.appendChild(min)
  row.appendChild(max)
  return { row, min, max }
}

/** 입력칸이 한 겹 더 감싸인 구조: 이름은 행 바로 아래, 입력칸은 하위 div 안 */
function wrappedRow(name, minPh = '최소', maxPh = '최대') {
  const row = el('div')
  row.appendChild(el('span', { textContent: name }))
  const fields = el('div')
  const min = el('input', { placeholder: minPh })
  const max = el('input', { placeholder: maxPh })
  fields.appendChild(min)
  fields.appendChild(max)
  row.appendChild(fields)
  return { row, min, max }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('평평한 구조 — 화염 저항 (T1~T3)', () => {
  let min, max, row
  beforeEach(() => {
    ;({ row, min, max } = flatRow('화염 저항 #%'))
    document.body.appendChild(row)
  })

  const ctx = () => ({
    table,
    itemClass: 'Ring',
    ilvlMax: null,
    statIdOf: () => 'stat.fire_res',
  })

  // 자리: 능력치 이름 바로 뒤. min 뒤가 아니다 — 그 행에는 가로 여유가 0 이라 칩이
  // 세로로 쌓이며 행 높이를 무너뜨린다(tier-chip.js findTextHost 주석의 실측).
  it('상위 세 티어 칩이 능력치 이름 바로 뒤에 순서대로 붙는다', () => {
    attachTierChips(document, ctx())
    const chips = row.querySelectorAll('.' + CHIP_CLASS)
    expect(Array.from(chips).map((c) => c.textContent)).toEqual(['T1', 'T2', 'T3'])
    const nameEl = row.querySelector('span')
    expect(chips[0].parentElement).toBe(nameEl)
    expect(nameEl.firstChild.textContent).toBe('화염 저항 #%') // 이름 텍스트 뒤에 온다
    expect(min.previousElementSibling).toBe(nameEl) // 입력칸 앞 순서는 그대로
  })

  // 넣는 칸이 능력치에 따라 갈리므로(음수는 최대칸) title 이 **어디에 무엇이** 들어가는지 말한다.
  it('툴팁(data-tip) 은 "범위 → 칸 값 · 아이템 레벨 L 이상"', () => {
    attachTierChips(document, ctx())
    const chip = row.querySelector('.' + CHIP_CLASS)
    expect(chip.dataset.tip).toBe('41~45 → 최소 41 · 아이템 레벨 82 이상')
  })

  it('T2 를 누르면 min 에 36 이 들어가고 onApply 가 불린다', () => {
    let applied = null
    attachTierChips(document, { ...ctx(), onApply: (result, tier) => { applied = { result, tier } } })
    const t2 = Array.from(row.querySelectorAll('.' + CHIP_CLASS)).find((c) => c.textContent === 'T2')
    t2.click()
    expect(min.value).toBe('36')
    expect(applied.result).toBe('native')
    expect(applied.tier.t).toBe(2)
  })

  it('클릭이 preventDefault·stopPropagation 된다', () => {
    attachTierChips(document, ctx())
    const chip = row.querySelector('.' + CHIP_CLASS)
    let bubbled = false
    document.addEventListener('click', () => { bubbled = true })
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    chip.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(bubbled).toBe(false)
  })

  it('두 번 불러도 칩이 3개다 (중복 부착 없음)', () => {
    attachTierChips(document, ctx())
    attachTierChips(document, ctx())
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(3)
  })

  // 사용자가 같은 행에서 능력치를 바꾸면 Vue 는 보통 그 입력칸 DOM 을 재사용한다.
  // 한 번 처리한 칸을 영영 건너뛰면 옛 능력치의 칩이 그대로 남아 틀린 값을 넣게 된다.
  it('같은 행의 능력치가 바뀌면 칩을 새 능력치로 갈아 끼운다', () => {
    let statId = 'stat.fire_res'
    const c = () => ({ table, itemClass: 'Ring', statIdOf: () => statId })

    attachTierChips(document, c())
    expect([...row.querySelectorAll('.' + CHIP_CLASS)].map((b) => b.dataset.tip)[0]).toBe('41~45 → 최소 41 · 아이템 레벨 82 이상')

    statId = 'stat.three_slots' // 다룰 수 없는 능력치 → 칩이 사라져야 한다
    attachTierChips(document, c())
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
  })

  it('아이템 레벨 상한이 바뀌면 칩을 다시 계산한다', () => {
    attachTierChips(document, ctx())
    expect([...row.querySelectorAll('.' + CHIP_CLASS)].map((b) => b.textContent)).toEqual(['T1', 'T2', 'T3'])

    attachTierChips(document, { ...ctx(), ilvlMax: 65 })
    expect([...row.querySelectorAll('.' + CHIP_CLASS)].map((b) => b.textContent)).toEqual(['T3'])
  })

  it('부위가 정해지면 부위? 버튼이 칩으로 바뀐다', () => {
    attachTierChips(document, { ...ctx(), itemClass: null })
    expect(row.querySelectorAll('.' + ASK_CLASS)).toHaveLength(1)

    attachTierChips(document, ctx())
    expect(row.querySelectorAll('.' + ASK_CLASS)).toHaveLength(0)
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(3)
  })

  it('PoE2 1.0 네 무기에서 실제 물리 피해 접두어의 티어를 고른다', () => {
    const trap = classFromQuery({ type: '점토 덫' }, baseMap, 'poe2')
    expect(trap).toBe('TrapTool')
    row.querySelector('span').textContent = '물리 피해 #% 증가'
    for (const itemClass of ['Dagger', 'One_Hand_Sword', 'Two_Hand_Sword', trap]) {
      attachTierChips(document, { ...ctx(), table: poe2Table, statIdOf: () => 'explicit.stat_1509134228', itemClass })
      expect(row.querySelector('.' + ASK_CLASS)).toBeNull()
      const chips = [...row.querySelectorAll('.' + CHIP_CLASS)]
      expect(chips.map(c => c.textContent)).toEqual(['T1', 'T2', 'T3'])
      min.value = ''
      chips[0].click()
      expect(min.value).toBe('170')
    }
  })

  it('ilvlMax: 65 면 T3 만 붙는다', () => {
    attachTierChips(document, { ...ctx(), ilvlMax: 65 })
    const chips = row.querySelectorAll('.' + CHIP_CLASS)
    expect(Array.from(chips).map((c) => c.textContent)).toEqual(['T3'])
  })
})

describe('입력칸이 한 겹 더 감싸인 구조', () => {
  it('이름이 행 바로 아래, 입력칸이 하위 div 안에 있어도 행을 찾는다', () => {
    const { row, min } = wrappedRow('냉기 저항 #%')
    document.body.appendChild(row)
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })
    const chips = row.querySelectorAll('.' + CHIP_CLASS)
    expect(chips).toHaveLength(3)
    expect(chips[0].parentElement).toBe(row.querySelector('span')) // 이름 뒤
    expect(min.parentElement).not.toBe(chips[0].parentElement) // 입력칸 칸은 안 건드린다
  })
})

describe('영문 거래소 — placeholder 가 min/max', () => {
  it('대소문자 무시하고 min 입력칸을 찾는다', () => {
    const { row, min } = flatRow('Fire Resistance #%', 'Min', 'Max')
    document.body.appendChild(row)
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(3)
    expect(row.querySelector('span').lastElementChild.className).toBe(CHIP_CLASS)
    expect(min.value).toBe('') // 입력칸은 그대로
  })
})

// 값이 음수인 능력치는 거래소에서 작을수록 좋다. 최소칸에 -25 를 넣으면 "-25 이상"이 되어
// 더 나쁜 아이템과 부호가 뒤집힌 아이템까지 다 걸린다 — 그래서 최대칸에 넣는다.
// 실측(2026-09-13): 이 형태가 배포본에 이미 3건 들어 있었고(Belt 충전 소모량 2건 · Jewel 저주
// 활성화 1건) 최소칸에 음수를 넣어 사실상 전부 걸리는 상태였다.
describe('음수 능력치 — 최대칸에 넣는다', () => {
  const negTable = {
    Belt: {
      'stat.charges_used': [
        { t: 1, l: 68, v: [[-25, -23]] },
        { t: 2, l: 55, v: [[-22, -20]] },
      ],
    },
  }
  const ctx = () => ({ table: negTable, itemClass: 'Belt', statIdOf: () => 'stat.charges_used' })

  it('T1 을 누르면 최소칸이 아니라 최대칸에 -23 이 들어간다', () => {
    const { row, min, max } = flatRow('호신부 충전 소모량 #% 감소')
    document.body.appendChild(row)
    let applied = null
    attachTierChips(document, { ...ctx(), onApply: (result, tier) => { applied = { result, tier } } })
    const t1 = Array.from(row.querySelectorAll('.' + CHIP_CLASS)).find((c) => c.textContent === 'T1')
    t1.click()
    expect(max.value).toBe('-23')
    expect(min.value).toBe('') // 최소칸은 건드리지 않는다
    expect(applied.tier.t).toBe(1)
  })

  it('title 이 최대칸임을 말한다', () => {
    const { row } = flatRow('호신부 충전 소모량 #% 감소')
    document.body.appendChild(row)
    attachTierChips(document, ctx())
    expect(row.querySelector('.' + CHIP_CLASS).dataset.tip).toBe('-25~-23 → 최대 -23 · 아이템 레벨 68 이상')
  })

  it('영문 거래소의 max placeholder 도 찾는다', () => {
    const { row, max } = flatRow('#% reduced Charm Charges used', 'Min', 'Max')
    document.body.appendChild(row)
    attachTierChips(document, ctx())
    Array.from(row.querySelectorAll('.' + CHIP_CLASS)).find((c) => c.textContent === 'T2').click()
    expect(max.value).toBe('-20')
  })

  // 넣을 칸이 없으면 **아무것도 붙이지 않는다.** 최소칸에 대신 넣으면 조용히 틀린 검색이 된다.
  it('최대칸이 없으면 칩을 붙이지 않고 이유를 센다', () => {
    const row = el('div')
    row.appendChild(el('span', { textContent: '호신부 충전 소모량 #% 감소' }))
    row.appendChild(el('input', { placeholder: '최소' }))
    document.body.appendChild(row)
    const seen = attachTierChips(document, ctx())
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
    expect(seen.chips).toBe(0)
    expect(seen.noMaxInput).toBe(1)
  })

  it('양수 능력치는 최대칸이 없어도 그대로 붙는다', () => {
    const row = el('div')
    row.appendChild(el('span', { textContent: '화염 저항 #%' }))
    const min = el('input', { placeholder: '최소' })
    row.appendChild(min)
    document.body.appendChild(row)
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(3)
  })
})

describe('여러 행이 한 컨테이너 안에 — 너무 위로 안 올라간다', () => {
  it('각 행을 따로 잡고, 공유 컨테이너를 행으로 오인하지 않는다', () => {
    const container = el('div')
    const a = wrappedRow('화염 저항 #%')
    const b = wrappedRow('냉기 저항 #%')
    container.appendChild(a.row)
    container.appendChild(b.row)
    document.body.appendChild(container)

    const seen = []
    attachTierChips(document, {
      table,
      itemClass: 'Ring',
      statIdOf: (row) => {
        seen.push(row)
        return row.textContent.includes('화염') ? 'stat.fire_res' : null
      },
    })

    // 화염 저항 행에만 칩이 붙는다 (냉기는 표에 없어 statIdOf가 null 반환 → no-stat 취급)
    expect(a.row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(3)
    expect(b.row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
    // statIdOf 에 넘어온 row 가 공유 컨테이너(container)가 아니라 각자의 행이었다
    expect(seen).not.toContain(container)
    expect(seen).toContain(a.row)
  })
})

describe('no-stat · multi-slot — 아무것도 붙이지 않는다', () => {
  it('표에 없는 stat id 면 아무것도 안 붙는다', () => {
    const { row } = flatRow('알 수 없는 옵션')
    document.body.appendChild(row)
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.unknown' })
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
    expect(row.querySelectorAll('.' + ASK_CLASS)).toHaveLength(0)
  })

  it('슬롯이 셋인 stat 이면 아무것도 안 붙는다', () => {
    const { row } = flatRow('알 수 없는 세 칸 옵션')
    document.body.appendChild(row)
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.three_slots' })
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
  })

  it('statIdOf 가 null 이면 아무것도 안 붙는다', () => {
    const { row } = flatRow('알 수 없는 옵션')
    document.body.appendChild(row)
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => null })
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
    expect(row.querySelectorAll('.' + ASK_CLASS)).toHaveLength(0)
  })
})

// 거래소는 `#~# 추가` 를 두 값의 평균으로 거른다 (2026-09-15 API 실측).
describe('슬롯이 둘인 능력치 — 공격 시 화염 피해 #~# 추가', () => {
  it('칩을 누르면 최소칸에 평균 하한이 들어가고, title 이 평균임을 말한다', () => {
    const { row, min, max } = flatRow('공격 시 화염 피해 #~# 추가')
    document.body.appendChild(row)
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.added_fire' })
    const chip = row.querySelector('.' + CHIP_CLASS)
    expect(chip.dataset.tip).toBe('(25~29)~(37~45) 평균 → 최소 31 · 아이템 레벨 75 이상')
    chip.click()
    expect(min.value).toBe('31')
    expect(max.value).toBe('')
  })
})

describe('부위를 모를 때 — 부위? 버튼', () => {
  it('itemClass 가 null 이면 칩 대신 부위? 버튼이 붙고, 누르면 onAskClass(row) 가 불린다', () => {
    const { row } = flatRow('화염 저항 #%')
    document.body.appendChild(row)
    let asked = null
    attachTierChips(document, {
      table,
      itemClass: null,
      statIdOf: () => 'stat.fire_res',
      onAskClass: (r) => { asked = r },
    })
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
    const askBtn = row.querySelector('.' + ASK_CLASS)
    expect(askBtn).toBeTruthy()
    expect(askBtn.textContent).toBe('부위?')
    askBtn.click()
    expect(asked).toBe(row)
  })
})

describe('한 행이 터져도 다른 행은 계속 처리한다', () => {
  it('statIdOf 가 특정 행에서 throw 해도 나머지 행에는 칩이 붙는다', () => {
    const boom = flatRow('터지는 행')
    const ok = flatRow('화염 저항 #%')
    document.body.appendChild(boom.row)
    document.body.appendChild(ok.row)
    boom.row.dataset.throwme = '1'

    attachTierChips(document, {
      table,
      itemClass: 'Ring',
      statIdOf: (row) => {
        if (row.dataset.throwme) throw new Error('boom')
        return 'stat.fire_res'
      },
    })

    expect(ok.row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(3)
    expect(boom.row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
  })
})

// 실제 거래소 마크업을 아무도 못 봤으므로, 칩이 안 뜰 때 왜 안 뜨는지 알 방법이 필요하다.
// 이 요약이 Task 9 실측에서 그대로 진단 자료가 된다.
describe('진단 요약을 돌려준다', () => {
  it('붙은 것과 안 붙은 이유를 센다', () => {
    const ok = flatRow('화염 저항 #%')
    const multi = flatRow('세 칸 옵션')
    const unknown = flatRow('우리가 모르는 능력치')
    for (const r of [ok, multi, unknown]) document.body.appendChild(r.row)

    const byName = {
      '화염 저항 #%': 'stat.fire_res',
      '세 칸 옵션': 'stat.three_slots',
    }
    const seen = attachTierChips(document, {
      table,
      itemClass: 'Ring',
      statIdOf: (row) => byName[row.textContent.trim()] ?? null,
    })

    expect(seen.minInputs).toBe(3)
    expect(seen.chips).toBe(3) // ok 행의 T1·T2·T3
    expect(seen.multiSlot).toBe(1) // 슬롯 셋이라 못 붙임
    expect(seen.noStatId).toBe(1) // 능력치를 알아보지 못함
    expect(seen.noRow).toBe(0)
  })

  it('행을 못 찾으면 noRow 로 잡힌다 — 조용히 사라지지 않는다', () => {
    // 이름이 텍스트 노드가 아니라 aria-label 로만 있는 구조 (실제 거래소가 이럴 수 있다)
    const row = el('div')
    row.setAttribute('aria-label', '화염 저항')
    row.appendChild(el('input', { placeholder: '최소' }))
    document.body.appendChild(row)

    const seen = attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })
    expect(seen.minInputs).toBe(1)
    expect(seen.noRow).toBe(1)
    expect(seen.chips).toBe(0)
  })

  it('두 번째 호출은 unchanged 로 잡혀 다시 그리지 않는다', () => {
    const { row } = flatRow('화염 저항 #%')
    document.body.appendChild(row)
    const c = { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' }
    attachTierChips(document, c)
    const seen = attachTierChips(document, c)
    expect(seen.unchanged).toBe(1)
    expect(seen.chips).toBe(0)
  })
})

describe('행 찾기의 알려진 한계 (의도된 동작을 못박는다)', () => {
  it('한 행에 최소 입력칸이 둘이면 컨테이너로 오판해 칩을 안 붙인다', () => {
    const row = el('div')
    row.appendChild(el('span', { textContent: '화염 저항 #%' }))
    row.appendChild(el('input', { placeholder: '최소' }))
    row.appendChild(el('input', { placeholder: '최소' })) // 같은 행에 둘
    document.body.appendChild(row)

    const seen = attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })
    expect(seen.noRow).toBe(2)
    expect(row.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
  })

  it('이름이 7단계 위에 있으면 깊이 상한(6)에 막힌다', () => {
    let node = el('div')
    const min = el('input', { placeholder: '최소' })
    node.appendChild(min)
    for (let i = 0; i < 6; i += 1) { const up = el('div'); up.appendChild(node); node = up }
    node.appendChild(el('span', { textContent: '화염 저항 #%' })) // 7단계 위에만 이름이 있다
    document.body.appendChild(node)

    const seen = attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })
    expect(seen.noRow).toBe(1)
    expect(document.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(0)
  })
})

// 2026-09-04 거래소(poe.kakaogames.com/trade2)에서 그대로 떠온 마크업이다.
// 그룹 배지 <i>비고정</i> 을 빼지 않으면 "비고정 화염 저항 #%" 가 나와 스탯 목록과
// 한 건도 안 맞는다 — 실제 페이지 대조에서 빼기 전 0/2, 뺀 뒤 2/2 였다.
describe('실제 거래소 마크업 (2026-09-04 실측)', () => {
  const REAL_ROW = `
    <span class="filter-body">
      <div class="filter-title filter-title-clickable">
        <i class="mutate-type mutate-type-explicit">비고정</i> <span>화염 저항 #%</span>
      </div>
      <!----> <!---->
      <span class="sep"></span>
      <input type="number" placeholder="최소" class="form-control minmax modified">
      <span class="sep"></span>
      <input type="number" placeholder="최대" class="form-control minmax">
    </span>`

  function mountReal() {
    const host = el('div')
    host.innerHTML = REAL_ROW
    document.body.appendChild(host)
    return host.querySelector('.filter-body')
  }

  it('그룹 배지를 빼고 능력치 이름만 읽는다', () => {
    const row = mountReal()
    expect(rowStatText(row)).toBe('화염 저항 #%')
  })

  it('실제 마크업에서 행을 찾아 칩을 붙인다', () => {
    mountReal()
    const seen = attachTierChips(document, {
      table,
      itemClass: 'Ring',
      // 배선(content-main)이 하는 것과 같은 방식 — 읽은 문구로 id 를 되찾는다
      statIdOf: (row) => (rowStatText(row) === '화염 저항 #%' ? 'stat.fire_res' : null),
    })
    expect(seen.noRow).toBe(0)
    expect(seen.chips).toBe(3)
    expect([...document.querySelectorAll('.' + CHIP_CLASS)].map((c) => c.textContent)).toEqual(['T1', 'T2', 'T3'])
  })

  // 2026-12-23 라이브 — 「원하는 베이스만」이 넣은 몽상 반지 고정 속성(11~23%) 줄에 접두 T1(최소 35)이 붙었다
  it('줄의 갈래를 배지로 가려 접두·접미가 아닌 줄에는 칩이 붙지 않는다', () => {
    const chaos = '카오스 피해 #% 증가'
    const speed = '이동 속도 #% 증가'
    const statMap = {
      'pseudo.pseudo_increased_movement_speed': speed, 'explicit.stat_2250533757': speed,
      'explicit.stat_1': chaos, 'implicit.stat_2': chaos, 'desecrated.stat_1': chaos, 'rune.stat_1': chaos,
    }
    const index = { any: buildStatIdIndex(statMap), groups: buildStatIdGroups(statMap) }
    const row = mountReal()
    const read = (kind, text) => {
      row.querySelector('span').textContent = text
      row.querySelector('i').className = 'mutate-type mutate-type-' + kind
      return [rowStatId(row, index), rowTierStatId(row, index)]
    }
    expect(read('explicit', chaos)).toEqual(['explicit.stat_1', 'explicit.stat_1'])
    expect(read('desecrated', chaos)).toEqual(['desecrated.stat_1', 'explicit.stat_1']) // 티어는 비고정 것을 쓴다
    expect(read('augment', chaos)).toEqual(['rune.stat_1', null])
    expect(read('explicit', speed)).toEqual(['explicit.stat_2250533757', 'explicit.stat_2250533757']) // 유사(pseudo)가 먼저 와도
    expect(read('unknownbadge', chaos)[1]).toBe('explicit.stat_1') // 모르는 배지는 종전대로 문구로만
    expect(read('implicit', chaos)).toEqual(['implicit.stat_2', null])
    const seen = attachTierChips(document, { table: poe2Table, itemClass: null, statIdOf: (r) => rowTierStatId(r, index) })
    expect([seen.chips, seen.ask]).toEqual([0, 0]) // 「부위?」도 묻지 않는다
  })

  it('칩을 누르면 그 행의 최소 칸에 값이 들어간다', () => {
    const row = mountReal()
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })
    const min = row.querySelector('input[placeholder="최소"]')
    ;[...document.querySelectorAll('.' + CHIP_CLASS)].find((c) => c.textContent === 'T2').click()
    expect(min.value).toBe('36')
  })

  // 2026-09-05 실측 회귀. min 입력칸 뒤에 넣었더니 거래소 CSS 가 우리 버튼에
  // `display:block; float:left; width:80px` 를 먹여 칩이 세로로 쌓이고 행 높이가
  // 30 → 70px 로 무너졌다. 그 행에는 가로 여유가 0 이고(제목 502 + 최소 84 + 최대 64
  // = 656 = 전폭), 여유는 제목 칸 안쪽(약 390px)에만 있다.
  // jsdom 은 높이를 재지 못하므로 **자리**를 고정해 재발을 막는다.
  it('칩은 이름 <span> 안에 들어가고 입력칸 형제로는 새지 않는다', () => {
    const row = mountReal()
    attachTierChips(document, { table, itemClass: 'Ring', statIdOf: () => 'stat.fire_res' })

    const nameSpan = row.querySelector('.filter-title span')
    const chips = [...document.querySelectorAll('.' + CHIP_CLASS)]
    expect(chips).toHaveLength(3)
    for (const c of chips) expect(c.parentElement).toBe(nameSpan)
    expect(nameSpan.firstChild.textContent).toBe('화염 저항 #%') // 이름이 먼저, 칩이 뒤

    // 입력칸이 있는 칸(.filter-body 직속)에는 우리 버튼이 하나도 없어야 한다
    const min = row.querySelector('input[placeholder="최소"]')
    expect([...min.parentElement.children].filter((c) => c.classList.contains(CHIP_CLASS))).toHaveLength(0)
  })

  it('다시 그려도 이름 텍스트가 살아 있고 칩이 3개다', () => {
    const row = mountReal()
    const c = (ilvlMax) => ({ table, itemClass: 'Ring', ilvlMax, statIdOf: () => 'stat.fire_res' })
    attachTierChips(document, c(null))
    attachTierChips(document, c(90)) // 서명이 바뀌어 다시 그린다
    expect(rowStatText(row)).toBe('화염 저항 #%')
    expect(document.querySelectorAll('.' + CHIP_CLASS)).toHaveLength(3)
  })
})

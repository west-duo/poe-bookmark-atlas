// 퍼지 검색 — 조용히 틀릴 수 있는 판정만 실제 검색어로 고정한다(미러 아틀라스 매처를 옮김, 2026-12-08).
import { describe, it, expect, vi } from 'vitest'
import { filterAffixes, createPreparedAffixFilter } from '../src/lib/affixList.js'
import { fuzzyAlternatives, createFuzzyScorer, createSharedFieldScorer } from '../src/lib/fuzzySearch.js'

const items = [
  { text: '최대 생명력 +#' },
  { text: '냉기 저항 +#%' },
  { text: '화염 저항 +#%' },
  { text: '화염 및 냉기 저항 +#%' },
]
const texts = (term) => filterAffixes(items, term).map((it) => it.text)

describe('퍼지 검색', () => {
  it('띄어쓰기·순서를 무시하고 초성으로도 찾는다', () => {
    expect(texts('저항 화염')).toEqual(['화염 저항 +#%', '화염 및 냉기 저항 +#%'])
    expect(texts('화염저항')).toEqual(['화염 저항 +#%', '화염 및 냉기 저항 +#%'])
    expect(texts('ㅅㅁㄹ')).toEqual(['최대 생명력 +#'])
  })

  it('바로 맞은 것이 글자 사이가 빠진 것보다 위에 온다', () => {
    // 「화저」: 둘 다 글자 사이가 빠진 일치 — 빠진 글자가 적은 「화염 저항」이 위
    expect(texts('화저')).toEqual(['화염 저항 +#%', '화염 및 냉기 저항 +#%'])
    expect(texts('냉기')[0]).toBe('냉기 저항 +#%')
  })

  it('쉼표·`|` 는 「또는」 — 덩어리 안의 띄어쓰기는 「모두 포함」', () => {
    expect(fuzzyAlternatives('화염 저항, 생명력 | ~냉기,,')).toEqual([['화염', '저항'], ['생명력'], ['냉기']])
    expect(texts('생명력, 냉기')).toEqual(['냉기 저항 +#%', '최대 생명력 +#', '화염 및 냉기 저항 +#%'])
    expect(texts('생명력|냉기')).toEqual(texts('생명력, 냉기'))
    expect(texts('화염 냉기, 생명력')).toEqual(['화염 및 냉기 저항 +#%', '최대 생명력 +#'])
    expect(texts(', |')).toHaveLength(items.length) // 낱말이 없으면 거르지 않는다
  })
})

it('uses shared normalization but keeps list-specific ranking and no typo truncation', () => {
  const source = Array.from({ length: 25 }, (_, i) => ({ text: '생명력', id: i }))
  expect(filterAffixes(source, '생명럭')).toEqual(source)
  expect(fuzzyAlternatives('  ~화염 ， ＮＥＷ ｜５０ ')).toEqual([['화염'], ['new'], ['50']])
  const numbers = [{ text: '피해 50%' }, { text: '피해 -50%' }, { text: '피해 150%' }]
  expect(filterAffixes(numbers, '５０')).toEqual([numbers[0]])
  expect(filterAffixes(numbers, '-50')).toEqual([numbers[1]])
  expect(filterAffixes(source, '~ , |')).toBe(source)
})


it('준비한 속성 색인은 한 목록에서만 유지하고 매 입력·초기화의 후보 순서를 보존한다', () => {
  const read = vi.fn(() => '화염 저항 Fire Resistance')
  const a = { get text() { return read() } }
  const b = { text: '냉기 저항 Cold Resistance' }
  const source = [a, b]
  const finder = createPreparedAffixFilter(source)
  expect(finder.find(' , | ')).toBe(source)
  expect(read).not.toHaveBeenCalled()
  expect(finder.find('fire')).toEqual([a])
  read.mockClear()
  expect(finder.find('저항 냉기')).toEqual([b])
  expect(finder.find('ㅎㅇㅈㅎ, cold').length).toBe(2)
  expect(finder.find('')).toBe(source)
  expect(read).not.toHaveBeenCalled()
  expect(createPreparedAffixFilter([b]).find('fire')).toEqual([])
  finder.clear()
  expect(finder.find('화염')).toEqual([a])
  expect(read).toHaveBeenCalled()
})


it('중복 문구 색인은 각 항목의 자기 필드와 이름 가산 점수를 그대로 보존한다', () => {
  const source = [
    { names: ['Chaos Ring', '같은 문구', '화염 저항', '화염 저항'] },
    { names: ['화염 저항', '같은 문구', 'Cold Resistance'] },
    { names: ['', '마나', '50%', '피해 -10'] },
  ]
  const baseline = createFuzzyScorer(source, item => item.names, 1)
  const primary = createSharedFieldScorer(source, item => item.names.slice(0, 1), 1)
  const others = createSharedFieldScorer(source, item => item.names.slice(1))
  for (const q of ['카오스', 'Chaos', 'ｃｈａｏｓ', '화염 저항', 'ㅎㅇㅈㅎ', '화염저항', '화염 저항, 같은', '화욤', '-10', '50', '없는값']) {
    for (const tokens of fuzzyAlternatives(q)) for (const item of source) {
      const a = primary.tokenScores(tokens, item)
      const b = others.tokenScores(tokens, item)
      expect(a.map((score, i) => Math.max(score, b[i]))).toEqual(baseline.tokenScores(tokens, item))
    }
  }
})

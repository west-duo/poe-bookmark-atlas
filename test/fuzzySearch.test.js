// 퍼지 검색 — 조용히 틀릴 수 있는 판정만 실제 검색어로 고정한다(미러 아틀라스 매처를 옮김, 2026-12-08).
import { describe, it, expect } from 'vitest'
import { filterAffixes } from '../src/lib/affixList.js'
import { fuzzyAlternatives } from '../src/lib/fuzzySearch.js'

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

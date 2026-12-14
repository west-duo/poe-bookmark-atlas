import { describe, it, expect } from 'vitest'
import { isFreshSearchPage, normalizePriceDefault } from '../src/lib/priceDefault.js'

const K = 'https://poe.kakaogames.com'

describe('isFreshSearchPage — 새 검색 화면에서만 화폐 기본값을 넣는다', () => {
  it('리그까지만 있는 주소는 새 화면', () => {
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Fate%20of%20the%20Vaal`, 'poe2')).toBe(true)
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Standard/`, 'poe2')).toBe(true)
    expect(isFreshSearchPage('https://www.pathofexile.com/trade2/search/poe2', 'poe2')).toBe(true)
  })
  it('저장된 검색(id)·?q= 주소·PoE1 은 건드리지 않는다', () => {
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Standard/Ab3dEfGhi`, 'poe2')).toBe(false)
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Standard?q=%7B%7D`, 'poe2')).toBe(false)
    expect(isFreshSearchPage(`${K}/trade/search/Standard`, 'poe1')).toBe(false)
    expect(isFreshSearchPage(`${K}/trade2/exchange/poe2/Standard`, 'poe2')).toBe(false)
  })
})

describe('normalizePriceDefault', () => {
  it('모르는 값은 거래소 기본(null)', () => {
    expect(normalizePriceDefault('exalted_divine')).toBe('exalted_divine')
    expect(normalizePriceDefault('chaos')).toBe(null)
    expect(normalizePriceDefault(undefined)).toBe(null)
  })
})

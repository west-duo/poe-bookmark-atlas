import { describe, it, expect } from 'vitest'
import { isBlankSearchPage, isFreshSearchPage, normalizePriceDefault } from '../src/lib/priceDefault.js'

const K = 'https://poe.kakaogames.com'

describe('isFreshSearchPage — 새 검색 화면에서만 화폐 기본값을 넣는다', () => {
  it('리그까지만 있는 주소는 새 화면', () => {
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Fate%20of%20the%20Vaal`, 'poe2')).toBe(true)
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Standard/`, 'poe2')).toBe(true)
    expect(isFreshSearchPage('https://www.pathofexile.com/trade2/search/poe2', 'poe2')).toBe(true)
    expect(isFreshSearchPage(`${K}/trade2`, 'poe2')).toBe(true)
  })
  it('저장된 검색(id)·?q= 주소·PoE1 은 건드리지 않는다', () => {
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Standard/Ab3dEfGhi`, 'poe2')).toBe(false)
    expect(isFreshSearchPage(`${K}/trade2/search/poe2/Standard?q=%7B%7D`, 'poe2')).toBe(false)
    expect(isFreshSearchPage(`${K}/trade/search/Standard`, 'poe1')).toBe(false)
    expect(isFreshSearchPage(`${K}/trade2/exchange/poe2/Standard`, 'poe2')).toBe(false)
  })
})

describe('isBlankSearchPage — 대량 교환에서 옮겨 온 검색 화면이 비어 있는가', () => {
  const id = async (q) => {
    const gz = await new Response(new Blob([JSON.stringify(q)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
    return Buffer.from(gz).toString('base64url')
  }
  it('거래소가 붙인 빈 조건 주소(실측)만 참', async () => {
    const real = 'H4sIAAAAAAAACqtWKi5JLCktVrKqVsovKMnMz1OyUipOTS4tSkzKSVWq1QHLFytZRVcrlVQWpCpZKSXmpSjpKKVl5pSkFoEkYmtjawH6Jta0RwAAAA'
    expect(await isBlankSearchPage(`${K}/trade2/search/poe2/Standard/${real}`)).toBe(true)
    expect(await isBlankSearchPage(`${K}/trade2/exchange/poe2/Standard/${real}`)).toBe(false)
    expect(await isBlankSearchPage(`${K}/trade2/search/poe2/Standard/Ab3dEfGhi`)).toBe(false)
  })
  it('조건이 하나라도 있으면 거짓', async () => {
    const stats = [{ type: 'and', filters: [] }]
    for (const q of [{ stats, term: '반지' }, { stats: [{ type: 'and', filters: [{ id: 'explicit.stat_1' }] }] }, { stats, filters: { trade_filters: { filters: { price: { option: 'exalted' } } } } }]) {
      expect(await isBlankSearchPage(`${K}/trade2/search/poe2/Standard/${await id(q)}`)).toBe(false)
    }
  })
})

describe('normalizePriceDefault', () => {
  it('모르는 값은 거래소 기본(null)', () => {
    expect(normalizePriceDefault('exalted_divine')).toBe('exalted_divine')
    expect(normalizePriceDefault('chaos')).toBe(null)
    expect(normalizePriceDefault(undefined)).toBe(null)
  })
})

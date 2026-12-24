// @vitest-environment jsdom
// 새 검색 화면의 화폐 기본값 — 거래소가 새 화면에도 `H4sI…` 주소를 붙여, 지금 주소로 판정하면 조용히 안 바뀐다(2026-12-24 실측).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { initPriceDefault } from '../src/content/price-default.js'

const BASE = '/trade2/search/poe2/Standard'
const EMPTY_ID = 'H4sIAAAAAAAACqtWKi5JLCktVrKqVsovKMnMz1OyUipOTS4tSkzKSVWq1QHLFytZRVcrlVQWpCpZKSXmpSjpKKVl5pSkFoEkYmtjawH6Jta0RwAAAA'
let asked, listeners, changeSetting

const bridge = (data) => window.dispatchEvent(new MessageEvent('message', { data: { __baSource: 'ba-bridge', ...data }, source: window, origin: location.origin }))
const reply = (status) => bridge({ kind: 'price-option-set', reqId: asked.at(-1).reqId, status })
const moveTo = (path) => {
  history.replaceState(null, '', path)
  window.navigation.dispatchEvent(new Event('currententrychange'))
}
/** loaded = 페이지를 열 때의 주소. now 를 안 주면 거래소가 붙인 빈 조건 주소. */
const open = async (loaded, now = `${BASE}/${EMPTY_ID}`) => {
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ name: location.origin + loaded }])
  history.replaceState(null, '', now)
  initPriceDefault('poe2')
  await vi.advanceTimersByTimeAsync(0)
}

beforeEach(() => {
  vi.useFakeTimers()
  asked = []
  window.navigation = new EventTarget()
  listeners = []
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target)
    vi.spyOn(target, 'addEventListener').mockImplementation((t, f, o) => { listeners.push([target, t, f, o]); add(t, f, o) })
  }
  vi.spyOn(window, 'postMessage').mockImplementation((d) => { if (d.kind === 'set-price-option') asked.push(d) })
  globalThis.chrome = { storage: { local: { get: async () => ({ uiPriceCurrency: 'exalted' }) }, onChanged: { addListener(f) { changeSetting = (v) => f({ uiPriceCurrency: { newValue: v } }, 'local') } } } }
  document.body.innerHTML = '<button class="clear-btn"><span>지우기</span></button>'
})
afterEach(() => {
  for (const [target, t, f, o] of listeners) target.removeEventListener(t, f, o)
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('initPriceDefault', () => {
  it('주소가 이미 H4sI 로 바뀐 새 화면에서도 그룹이 그려질 때까지 부탁하고, 바꾼 뒤 멈춘다', async () => {
    await open(BASE)
    reply('no-group')
    await vi.advanceTimersByTimeAsync(400)
    expect(asked.map((d) => d.option)).toEqual(['exalted', 'exalted'])
    reply('set')
    await vi.advanceTimersByTimeAsync(8000)
    expect(asked).toHaveLength(2)
  })
  it('/trade2 로 들어와도 넣는다', async () => {
    await open('/trade2')
    expect(asked).toHaveLength(1)
  })
  it('저장된 검색으로 연 페이지는 조건이 비어 있어도 건드리지 않는다', async () => {
    await open(`${BASE}/${EMPTY_ID}`)
    await vi.advanceTimersByTimeAsync(8000)
    expect(asked).toHaveLength(0)
  })
  it('검색한 뒤에는 넣지 않고, 「지우기」를 누르면 다시 넣는다', async () => {
    await open(BASE)
    reply('no-group')
    bridge({ kind: 'search' })
    await vi.advanceTimersByTimeAsync(8000)
    expect(asked).toHaveLength(1)
    document.querySelector('.clear-btn span').click()
    await vi.advanceTimersByTimeAsync(400)
    expect(asked).toHaveLength(2)
  })
  it('설정을 바꾸면 우리가 넣은 값에서만 새 값으로 — 넣을 때 생긴 주소 변화가 답보다 먼저 와도 기억한다', async () => {
    await open(BASE)
    const first = asked[0].reqId
    moveTo(`${BASE}/${EMPTY_ID}x`) // 우리가 넣은 값 때문에 바뀐 주소 → 다음 부탁이 먼저 나간다
    bridge({ kind: 'price-option-set', reqId: first, status: 'set' })
    reply('kept')
    asked = []
    changeSetting('divine')
    expect(asked).toMatchObject([{ option: 'divine', from: 'exalted' }])
    reply('set')
    changeSetting(null)
    expect(asked.at(-1)).toMatchObject({ option: null, from: 'divine' })
  })
  it('필터가 6초 넘게 늦게 그려져도, 그려질 때의 주소 변화로 다시 부탁한다', async () => {
    await open(BASE, BASE)
    for (let i = 0; i < 20; i++) { reply('no-group'); await vi.advanceTimersByTimeAsync(400) }
    const n = asked.length
    moveTo(`${BASE}/${EMPTY_ID}`)
    expect(asked).toHaveLength(n + 1)
  })
})

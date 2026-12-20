import { describe, it, expect, vi } from 'vitest'
import { createRatesStore, expiresAtOf, FALLBACK_TTL_MS, GRACE_MS, STORAGE_KEY } from '../src/lib/ratesStore.js'

const MIN = 60 * 1000
// 실제 응답 형식: generated_at 은 오프셋이 붙은 ISO (매시 :06)
const GEN = '2026-12-21T08:06:05+09:00'
const genMs = Date.parse(GEN)
const payload = (generated_at = GEN) => ({ generated_at, exchange_rates: { chaos_per_divine: { price: 10 } } })

function memStorage(init = {}) {
  const o = { ...init }
  return { get: async (k) => ({ [k]: o[k] }), set: async (x) => { Object.assign(o, JSON.parse(JSON.stringify(x))) }, raw: o }
}

describe('expiresAtOf', () => {
  it('다음 산출물(+1시간) 뒤 여유까지', () => {
    expect(expiresAtOf(payload(), genMs + 10 * MIN)).toBe(genMs + 60 * MIN + GRACE_MS)
  })
  it('generated_at 없음·깨짐·미래·1시간 넘게 묵음 → 짧은 TTL', () => {
    const t = genMs + 10 * MIN
    expect(expiresAtOf({}, t)).toBe(t + FALLBACK_TTL_MS)
    expect(expiresAtOf({ generated_at: 'x' }, t)).toBe(t + FALLBACK_TTL_MS)
    expect(expiresAtOf(payload('2026-12-21T09:06:05+09:00'), t)).toBe(t + FALLBACK_TTL_MS)
    expect(expiresAtOf(payload(), genMs + 90 * MIN)).toBe(genMs + 90 * MIN + FALLBACK_TTL_MS)
  })
})

describe('createRatesStore', () => {
  it('산출물이 바뀔 때까지 다시 받지 않고, 지나면 다시 받는다', async () => {
    let t = genMs + 10 * MIN
    const fetchJson = vi.fn(async () => payload())
    const s = createRatesStore({ fetchJson, now: () => t })
    await s.get('poe2', 'Runes of Aldur'); await s.get('poe2', 'Runes of Aldur')
    t = genMs + 61 * MIN; await s.get('poe2', 'Runes_of_Aldur') // 공백/언더스코어는 같은 리그
    expect(fetchJson).toHaveBeenCalledTimes(1)
    t = genMs + 63 * MIN
    await s.get('poe2', 'Runes of Aldur')
    expect(fetchJson).toHaveBeenCalledTimes(2)
  })

  it('게임·리그마다 따로 캐시한다', async () => {
    const fetchJson = vi.fn(async () => payload())
    const s = createRatesStore({ fetchJson, now: () => genMs + MIN })
    await s.get('poe1', 'Mirage'); await s.get('poe2', 'Mirage'); await s.get('poe1', 'Standard')
    expect(fetchJson).toHaveBeenCalledTimes(3)
  })

  it('서비스 워커가 내려갔다 올라와도(새 인스턴스) storage 에서 이어 쓴다', async () => {
    const storage = memStorage()
    const now = () => genMs + 10 * MIN
    await createRatesStore({ fetchJson: async () => payload(), storage, now }).get('poe2', 'Standard')
    const fetchJson = vi.fn(async () => payload())
    const again = await createRatesStore({ fetchJson, storage, now }).get('poe2', 'Standard')
    expect(fetchJson).not.toHaveBeenCalled()
    expect(again.exchange_rates.chaos_per_divine.price).toBe(10)
  })

  it('실패 응답은 캐시하지 않는다(throw·빈 본문), 다음 호출이 다시 받는다', async () => {
    const fetchJson = vi.fn()
      .mockRejectedValueOnce(new Error('rates 500'))
      .mockResolvedValueOnce({ error: 'x' })
      .mockResolvedValue(payload())
    const storage = memStorage()
    const s = createRatesStore({ fetchJson, storage, now: () => genMs + MIN })
    await expect(s.get('poe2', 'A')).rejects.toThrow()
    await expect(s.get('poe2', 'A')).rejects.toThrow()
    expect(storage.raw[STORAGE_KEY]).toBeUndefined()
    await s.get('poe2', 'A'); await s.get('poe2', 'A')
    expect(fetchJson).toHaveBeenCalledTimes(3)
  })

  it('동시에 부르면 한 번만 받는다', async () => {
    const fetchJson = vi.fn(async () => payload())
    const s = createRatesStore({ fetchJson, now: () => genMs + MIN })
    await Promise.all([s.get('poe2', 'A'), s.get('poe2', 'A'), s.get('poe2', 'A')])
    expect(fetchJson).toHaveBeenCalledTimes(1)
  })

  it('storage 가 실패해도 응답은 준다', async () => {
    const storage = { get: async () => { throw new Error('x') }, set: async () => { throw new Error('quota') } }
    const s = createRatesStore({ fetchJson: async () => payload(), storage, now: () => genMs + MIN })
    expect((await s.get('poe2', 'A')).exchange_rates).toBeTruthy()
  })
})

describe('createRatesStore — 리뷰 보강', () => {
  it('시계가 미래였을 때 저장된 만료 시각은 믿지 않는다', async () => {
    const t = genMs + MIN
    const storage = memStorage({ [STORAGE_KEY]: { 'poe2|A': { data: payload(), expiresAt: t + 5 * 24 * 60 * MIN } } })
    const fetchJson = vi.fn(async () => payload())
    await createRatesStore({ fetchJson, storage, now: () => t }).get('poe2', 'A')
    expect(fetchJson).toHaveBeenCalledTimes(1)
  })

  it('storage 읽기가 실패한 동안은 쓰지 않고, 나중에 다시 읽는다', async () => {
    const t = genMs + MIN
    const stored = { 'poe2|B': { data: payload(), expiresAt: t + 30 * MIN } }
    let fail = true
    const sets = vi.fn()
    const storage = { get: async () => { if (fail) throw new Error('x'); return { [STORAGE_KEY]: stored } }, set: sets }
    const s = createRatesStore({ fetchJson: async () => payload(), storage, now: () => t })
    await s.get('poe2', 'A')
    expect(sets).not.toHaveBeenCalled() // B 를 덮어 지우지 않는다
    fail = false
    const fetchB = vi.fn()
    const s2 = createRatesStore({ fetchJson: fetchB, storage, now: () => t })
    await s2.get('poe2', 'B')
    expect(fetchB).not.toHaveBeenCalled()
  })
})

describe('서비스 워커 배선', () => {
  it('createRatesStore 를 한 번 import·생성하고 fetchRates 가 캐시를 거친다', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(new URL('../src/background/service-worker.js', import.meta.url), 'utf8')
    expect(src.match(/import \{ createRatesStore \}/g)).toHaveLength(1)
    expect(src).toMatch(/const ratesStore = createRatesStore\(\{ fetchJson: fetchRatesRaw/)
    expect(src).toMatch(/const fetchRates = \(game, league\) => ratesStore\.get\(game, league\)/)
  })
})

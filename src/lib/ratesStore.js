// ratesStore.js — 서비스 워커용 환율 캐시 (게임·리그별, chrome.storage 에 영속).
//
// 왜: content-main 이 거래소 검색 결과마다 fetchRates 를 보내고, 서비스 워커는 매번 전체 환율
// (gzip 약 127KB)을 받았다. 2026-12-21 Cloudflare 실측에서 이 엔드포인트가 하루 1.78만 건·2.26GB 였다.
// MV3 서비스 워커는 수십 초 유휴면 내려가므로 메모리 Map 만으로는 부족하다 — storage 에 같이 둔다.
//
// 유효기간: 서버가 환율을 시간 단위로 만든다(generated_at 매시 :06). 다음 산출물이 나올 때까지 쓰고,
// generated_at 을 못 읽으면 짧은 고정 TTL 로 폴백한다. 실패 응답은 캐시하지 않는다.
// 순수 로직이라 fetch·storage·시계를 주입해 테스트한다.

const HOUR = 60 * 60 * 1000
export const FALLBACK_TTL_MS = 5 * 60 * 1000 // generated_at 이 없거나 믿을 수 없을 때
export const GRACE_MS = 2 * 60 * 1000 // 다음 산출물이 나온 뒤 서버가 올라오길 기다려 주는 여유
export const MAX_TTL_MS = HOUR + GRACE_MS // 어떤 경우에도 이보다 오래 쓰지 않는다
export const STORAGE_KEY = 'baRatesCache'

/** 이 응답을 언제까지 쓸 수 있나(ms epoch). */
export function expiresAtOf(data, fetchedAt) {
  const gen = Date.parse(data && data.generated_at)
  // generated_at 이 없거나, 미래이거나(시계 어긋남), 한 시간 넘게 오래됐으면(서버가 멈춤) 짧게만 쓴다.
  if (!Number.isFinite(gen) || gen > fetchedAt + GRACE_MS || fetchedAt - gen >= HOUR) return fetchedAt + FALLBACK_TTL_MS
  return Math.min(gen + HOUR + GRACE_MS, fetchedAt + MAX_TTL_MS)
}

const keyOf = (game, league) => `${game}|${String(league).replace(/ /g, '_')}`

/**
 * @param {{fetchJson:(game:string, league:string)=>Promise<any>, storage?:{get:(k:string)=>Promise<any>, set:(o:object)=>Promise<void>}, now?:()=>number}} deps
 * fetchJson 은 실패 시 throw 해야 한다(그러면 캐시하지 않는다).
 */
export function createRatesStore({ fetchJson, storage, now = () => Date.now() }) {
  const mem = new Map() // key → { data, expiresAt }
  const inflight = new Map() // key → Promise (같은 리그를 동시에 부르면 한 번만 받는다)
  let loaded = null // storage 에서 한 번만 읽는다(실패하면 다음 호출에서 다시 시도)
  let unreadable = false // 읽기가 실패한 동안은 쓰지 않는다 — 읽지 못한 다른 리그 캐시를 덮어 지우지 않게

  async function load() {
    if (!storage) return
    if (!loaded) {
      loaded = (async () => {
        try {
          const o = (await storage.get(STORAGE_KEY))[STORAGE_KEY]
          unreadable = false
          if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (v && v.data && !mem.has(k)) mem.set(k, v)
        } catch (_) { loaded = null; unreadable = true /* storage 가 막혀도 메모리 캐시로 동작한다 */ }
      })()
    }
    await loaded
  }

  async function persist() {
    if (!storage || unreadable) return
    const t = now()
    const out = {}
    for (const [k, v] of mem) if (v.expiresAt > t) out[k] = v // 만료분은 쓰지 않는다 — 저장소가 불어나지 않게
    try { await storage.set({ [STORAGE_KEY]: out }) } catch (_) { /* 용량·권한 실패는 무시 — 다음에 다시 받을 뿐 */ }
  }

  async function get(game, league) {
    await load()
    const key = keyOf(game, league)
    const hit = mem.get(key)
    // 만료 시각이 MAX_TTL 보다 먼 미래면 시계가 어긋났을 때 저장된 값이다 — 믿지 않는다.
    if (hit && hit.expiresAt > now() && hit.expiresAt - now() <= MAX_TTL_MS) return hit.data
    if (inflight.has(key)) return inflight.get(key)
    const p = (async () => {
      const data = await fetchJson(game, league) // throw 하면 아래로 안 간다 = 실패는 캐시 안 됨
      if (!data || typeof data !== 'object' || !data.exchange_rates) throw new Error('rates empty')
      const fetchedAt = now()
      mem.set(key, { data, expiresAt: expiresAtOf(data, fetchedAt) })
      await persist()
      return data
    })().finally(() => inflight.delete(key))
    inflight.set(key, p)
    return p
  }

  return { get }
}

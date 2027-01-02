// src/store/store.js
import { sanitizeQuery, isAllowedTradeUrl } from '../lib/tradeSearch.js'

const KEY = 'records'
const FOLDERS_KEY = 'folders'
const SETS_KEY = 'conditionSets' // 조건 묶음 — records(북마크·히스토리)와 생명주기가 달라 folders처럼 별도 키
const WATCH_KEY = 'watchlist' // 찜한 매물 — 팔리면 사라지므로 records와 생명주기가 다르다(같은 근거로 별도 키)
const SCHEMA_KEY = 'schemaVersion'
const CURRENT_SCHEMA = 3 // 데이터 스키마 버전. 구조를 바꾸면 +1 하고 MIGRATIONS에 단계 변환을 추가
export const HISTORY_CAP = 200 // 히스토리 보관 상한. renderList "더 보기"(60+200)가 실제로 동작하도록 상향

function uid(prefix) { return (prefix || 'r_') + Math.random().toString(36).slice(2) + Date.now().toString(36) }
async function readAll() { return (await chrome.storage.local.get(KEY))[KEY] ?? [] }
async function writeAll(records) { await chrome.storage.local.set({ [KEY]: records }) }
async function readSets() { return (await chrome.storage.local.get(SETS_KEY))[SETS_KEY] ?? [] }
async function writeSets(sets) { await chrome.storage.local.set({ [SETS_KEY]: sets }) }
async function readFolders() { return (await chrome.storage.local.get(FOLDERS_KEY))[FOLDERS_KEY] ?? [] }
async function writeFolders(folders) { await chrome.storage.local.set({ [FOLDERS_KEY]: folders }) }

// ── 스키마 버전 & 마이그레이션 ───────────────────────────────
// 버전 키가 없으면 기존(레거시)·신규 데이터 모두 현재 구조(v1, 지금까지 전부 additive)와 호환되므로 v1로 마킹만 한다.
// 향후 구조를 바꿀 때: CURRENT_SCHEMA를 올리고 MIGRATIONS[새버전] = async (s) => {...} 단계 변환을 추가하면 순차 적용된다.
// 주의: 실제 변환 단계를 넣으면 데이터를 읽기 전에 await ensureSchema()가 끝나도록 호출부를 조정해야 한다.
const MIGRATIONS = {
  // v2 (2026-08-13): 북마크 메모 기능 제거 — 저장된 note 필드를 지운다(사용자 결정: 되돌리지 않음).
  //   대부분 저장 시 자동 요약으로 채워진 값이었고 조건 요약 칩과 내용이 겹쳤다.
  2: async (s) => {
    for (const r of s.records) delete r.note
    return s
  },
  // v3 (2026-08-16): dedupeKey 에 리그를 넣는다. 옛 형식은 `game|조건`이라 리그가 달라도 같은 키가 나와,
  //   하드코어 올플레임과 올플레임의 같은 조건 검색이 **한 북마크로 뭉개졌다**(제보).
  //   레코드가 league 를 이미 갖고 있으므로 결정적으로 다시 쓸 수 있다: `game|리그|조건`.
  3: async (s) => {
    for (const r of s.records) r.dedupeKey = withLeagueKey(r.dedupeKey, r.game, r.league)
    return s
  },
}

/**
 * dedupeKey 의 리그 자리를 채우거나 바꾼다. 형식은 `game|리그|조건` 이고, 조건 부분에도 '|' 가
 * 들어가므로 **앞의 두 칸만** 잘라 낸다.
 * 옛 형식(`game|조건`)은 리그 칸이 없으므로 game 뒤에 끼워 넣는다.
 * 우리가 만든 키가 아니면(데모·시드 등 game 접두사가 없는 것) 손대지 않는다.
 */
const LEGACY_KEY_RE = /^t:/ // 옛 키는 game 바로 뒤에 조건이 온다. 조건은 searchIdentity 상 항상 `t:` 로 시작한다.
export function withLeagueKey(key, game, league) {
  if (!key || !game || !String(key).startsWith(game + '|')) return key
  const rest = String(key).slice(game.length + 1)
  const identity = LEGACY_KEY_RE.test(rest) ? rest : rest.slice(rest.indexOf('|') + 1)
  return game + '|' + (league || '') + '|' + identity
}
export async function ensureSchema() {
  const got = (await chrome.storage.local.get(SCHEMA_KEY))[SCHEMA_KEY]
  if (got === CURRENT_SCHEMA) return
  let v = typeof got === 'number' ? got : 1 // 미설정 = 레거시/신규 모두 v1 구조로 간주
  while (v < CURRENT_SCHEMA) {
    const step = MIGRATIONS[v + 1]
    if (step) {
      const s = await step({ records: await readAll(), folders: await readFolders() })
      await writeAll(s.records); await writeFolders(s.folders)
    }
    v++
  }
  await chrome.storage.local.set({ [SCHEMA_KEY]: CURRENT_SCHEMA })
}

// ── 가이드 투어 전용 데모 데이터 ──────────────────────────
// 빈 첫 화면에서도 투어가 기능을 시연하도록 임시 주입(__demo 플래그), 투어 종료 시 제거한다. 실제 저장소는 오염되지 않는다.
const DEMO_FOLDER_ID = '__demo_folder'

/**
 * 투어가 가리킬 대상이 실제로 있는지 — 없으면 데모를 띄운다.
 * "저장소가 통째로 비었나"로 판정하면 안 된다: 히스토리만 쌓이고 북마크는 0개인 흔한 상태에서
 * 북마크 이름·가격·폴더 아이콘 스텝이 통째로 가리킬 게 없어진다(사용자 제보 2026-07-22, 5·6·8스텝).
 * 데모는 폴더 1 + 북마크 2(가격 스냅샷 포함)를 넣으므로 아래 세 조건을 모두 메운다.
 */
export async function needsTourDemo(game) {
  const all = await readAll()
  const bookmarks = all.filter((r) => r.kind === 'bookmark' && r.game === game && !r.__demo)
  const folders = (await readFolders()).filter((f) => !f.__demo && (!f.game || f.game === game))
  return bookmarks.length === 0 || folders.length === 0 || !bookmarks.some((b) => b.snapshot)
}

export async function seedDemoData(game, league) {
  const all = await readAll()
  if (all.some((r) => r.__demo)) return // 이미 주입됨
  const folders = await readFolders()
  const now = Date.now()
  // 데모 링크도 게임에 맞는 경로로 — 투어 중 실수로 클릭해도 엉뚱한 게임의 404로 가지 않게
  const basePath = game === 'poe1' ? '/trade/search/' : '/trade2/search/poe2/'
  // 데모 링크는 **보고 있는 거래소**를 가리켜야 한다 — 카카오로 고정하면 영문 거래소 사용자가
  // 투어 중 데모 카드를 눌렀을 때 로그인도 안 되는 카카오로 끌려간다(제보 2026-08-16과 같은 증상).
  const origin = (typeof location !== 'undefined' && /^https:\/\/(poe\.kakaogames\.com|www\.pathofexile\.com)$/.test(location.origin))
    ? location.origin
    : 'https://poe.kakaogames.com'
  const u = (h) => `${origin}${basePath}${encodeURIComponent(league || 'Standard')}/__demo_${h}`
  const snap = (v, n, low) => ({ valueDiv: v, value: v, unit: 'divine', sampleN: n, lowestAsk: low, method: 'sellable_p25', capturedAt: now })
  const base = { game, league, createdAt: now, updatedAt: now, snapshotAt: now, __demo: true }
  const records = [
    // query(원본 검색 바디)를 함께 넣는다 — 없으면 조건 칩이 '클릭해서 능력치 추가'(.ba-cond--add)로 살아나지 않아
    // 조건 칩 스텝과 ⋯ → "조건 묶음으로 등록" 액션이 데모 카드에서 통째로 사라진다.
    { ...base, id: '__demo_b1', kind: 'bookmark', name: '예시 — 화염 저항 반지', title: '반지', itemType: '반지', url: u('b1'), stats: ['화염 저항 #%', '최대 생명력 #'], otherFilters: [{ key: 'category', label: '유형', value: '반지' }], snapshot: snap(2.3, 12, 1.8), folderId: DEMO_FOLDER_ID, order: -1, lastUsedAt: now, query: { query: { status: { option: 'online' }, type: '반지', stats: [{ type: 'and', filters: [{ id: 'explicit.stat_demo_fire_res', value: { min: 30 } }, { id: 'explicit.stat_demo_life', value: { min: 80 } }] }] } } },
    { ...base, id: '__demo_b2', kind: 'bookmark', name: '예시 — 카오스 단검', title: '단검', itemType: '단검', url: u('b2'), stats: ['물리 피해 #', '공격 속도 #%', '치명타 확률 #%'], snapshot: snap(0.5, 8, 0.3), folderId: null, order: -2, lastUsedAt: now },
    { ...base, id: '__demo_h1', kind: 'history', name: '예시 검색 — 생명력 갑옷', title: '갑옷', itemType: '갑옷', url: u('h1'), stats: ['최대 생명력 #', '방어도 #'], snapshot: snap(1.1, 7, 0.9), dedupeKey: '__demo_h1' },
  ]
  await writeFolders([...folders, { id: DEMO_FOLDER_ID, name: '예시 폴더', game, color: '#a78bfa', __demo: true }])
  await writeAll([...all, ...records])
}
export async function clearDemoData() {
  const all = await readAll()
  if (all.some((r) => r.__demo)) await writeAll(all.filter((r) => !r.__demo))
  const folders = await readFolders()
  if (folders.some((f) => f.__demo)) await writeFolders(folders.filter((f) => !f.__demo))
}

/**
 * 조건 묶음 줄(#ba-sets)은 묶음이 0개면 hidden이라 투어가 가리킬 대상이 없다.
 * 북마크 데모(needsTourDemo)와 판정을 합치면 안 된다 — 북마크가 잔뜩 있어도 묶음은 0개일 수 있고,
 * 그때 북마크 데모까지 주입하면 멀쩡한 목록에 '예시' 카드가 끼어든다.
 */
export async function needsConditionSetDemo(game) {
  return !(await readSets()).some((s) => s && !s.__demo && (!game || s.game === game))
}

export async function seedDemoSets(game) {
  const sets = await readSets()
  if (sets.some((s) => s.__demo)) return // 이미 주입됨
  const now = Date.now()
  const maxOrder = sets.reduce((m, s) => Math.max(m, s.order ?? 0), 0)
  // 스탯 id는 '__demo_' 접두 — 실수로 얹혀도 거래소가 모르는 id라 검색이 바뀌지 않는다.
  const demo = [
    { name: '예시 — 저항 묶음', itemType: null, stats: [
      { id: 'explicit.stat_demo_fire_res', text: '화염 저항 #%', value: { min: 35 } },
      { id: 'explicit.stat_demo_cold_res', text: '냉기 저항 #%', value: { min: 35 } },
    ] },
    { name: '예시 — 생명력', itemType: null, stats: [{ id: 'explicit.stat_demo_life', text: '최대 생명력 #', value: { min: 90 } }] },
  ]
  await writeSets([
    ...sets,
    ...demo.map((d, n) => ({
      id: `__demo_cs${n + 1}`, name: d.name, game: game ?? null,
      stats: d.stats, groups: [{ type: 'and', filters: d.stats }], itemType: d.itemType,
      order: maxOrder + 1 + n, createdAt: now, __demo: true,
    })),
  ])
}

export async function clearDemoSets() {
  const sets = await readSets()
  if (sets.some((s) => s.__demo)) await writeSets(sets.filter((s) => !s.__demo))
}

// URL 안전성(거래소 도메인만 허용)의 정본은 lib/tradeSearch.js — 그쪽이 이관용 URL 조립에도 쓰기 때문에
// 순환 import를 피하려고 정의를 옮겼다. 기존 import 경로(store)를 유지하기 위해 재수출한다.
export { isAllowedTradeUrl }

// 아이템 썸네일 이미지: POE 공식 CDN(web.poecdn.com, https)만 허용 — 가져온 북마크의 악성·트래킹 이미지 차단.
const ALLOWED_ICON_HOSTS = ['web.poecdn.com']
export function isAllowedIconUrl(url) {
  try { const u = new URL(String(url)); return u.protocol === 'https:' && ALLOWED_ICON_HOSTS.includes(u.hostname) } catch (_) { return false }
}

// 새 북마크는 폴더 맨 앞(최신 우선)에 오도록 현재 가장 작은 order - 1을 부여
const minBookmarkOrder = (all) => all.reduce((m, r) => (r.kind === 'bookmark' ? Math.min(m, r.order ?? 0) : m), 0)

/** 히스토리 추가(동일 dedupeKey 갱신, 50개 캡). @returns {Promise<object>} */
export async function addHistory(rec) {
  const all = await readAll()
  const now = Date.now()
  const idx = all.findIndex((r) => r.kind === 'history' && r.dedupeKey === rec.dedupeKey)
  let record
  if (idx >= 0) {
    record = { ...all[idx], ...rec, kind: 'history', updatedAt: now }
    all.splice(idx, 1)
  } else {
    record = { ...rec, id: uid(), kind: 'history', createdAt: now, updatedAt: now }
  }
  const histories = all.filter((r) => r.kind === 'history')
  const others = all.filter((r) => r.kind !== 'history')
  const trimmed = [record, ...histories].slice(0, HISTORY_CAP)
  await writeAll([...others, ...trimmed])
  return record
}

/** kind별 조회. game 지정 시 해당 게임만. 북마크는 order 오름차순, 히스토리는 최신순. */
export async function listByKind(kind, game) {
  const list = (await readAll()).filter((r) => r.kind === kind && (!game || r.game === game))
  if (kind === 'bookmark') return list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  return list.sort((a, b) => b.updatedAt - a.updatedAt)
}

/** 같은 dedupeKey(조건)·game의 북마크가 있으면 반환 — 중복 저장 방지용 */
export async function findBookmark(dedupeKey, game) {
  if (!dedupeKey) return null
  return (await readAll()).find((r) => r.kind === 'bookmark' && r.dedupeKey === dedupeKey && (!game || r.game === game)) || null
}

export async function promoteToBookmark(id, name) {
  const all = await readAll()
  const r = all.find((x) => x.id === id)
  if (!r) return
  r.kind = 'bookmark'
  r.name = name ?? r.name ?? r.title
  r.folderId = r.folderId ?? null
  r.order = minBookmarkOrder(all) - 1
  r.updatedAt = Date.now()
  await writeAll(all)
}

export async function rename(id, name) {
  const all = await readAll()
  const r = all.find((x) => x.id === id)
  if (r) { r.name = name; r.updatedAt = Date.now(); await writeAll(all) }
}

export async function remove(id) {
  await writeAll((await readAll()).filter((r) => r.id !== id))
}

/** 명시적 북마크 저장(현재 검색 직접 저장 시) */
export async function addBookmark(rec, name) {
  const all = await readAll()
  const now = Date.now()
  const record = {
    ...rec, id: uid(), kind: 'bookmark', name: name ?? rec.title,
    folderId: rec.folderId ?? null, order: minBookmarkOrder(all) - 1,
    createdAt: now, updatedAt: now,
  }
  await writeAll([...all, record])
  return record
}

/** 북마크를 새 검색(source)으로 덮어쓰기 — name·folderId·order·id·createdAt 유지 */
export async function overwriteBookmark(id, source) {
  const all = await readAll()
  const r = all.find((x) => x.id === id && x.kind === 'bookmark')
  if (!r) return
  r.game = source.game
  r.league = source.league
  r.url = source.url
  r.title = source.title
  r.itemType = source.itemType
  r.stats = source.stats
  r.statGroups = source.statGroups
  r.otherFilters = source.otherFilters
  r.priceFilter = source.priceFilter
  r.query = source.query // 리그 이관용 raw 검색 조건도 새 검색 것으로 교체
  if (source.icon !== undefined) r.icon = source.icon
  r.snapshot = source.snapshot
  r.dedupeKey = source.dedupeKey
  delete r.migrateFail // 새 검색으로 바꿨으니 '옮길 수 없음' 사유도 더는 맞지 않는다
  r.updatedAt = Date.now()
  await writeAll(all)
}

/**
 * 리그 이관 실패 사유를 북마크에 남긴다 — 어느 거래소·어느 때 다시 눌러도 같은 실패(만료+조건 없음·조건 손상)만.
 * 거래소 5xx·거절·다른 거래소 링크는 화면이 그 세션에만 기억한다(renderList) — 남기면 일시 오류가 리그 내내 '옮길 수 없음'이 된다(독립 검토).
 * 토스트는 사라지고 카드에는 리그 칩만 남아 "옮기기가 안 된다"로 읽혔다(2026-12-10). 카드가 이유를 들고 있게 한다.
 * league = 옮기려던 리그. 시즌이 또 바뀌면 화면이 이 기록을 무시하고 다시 시도한다(renderList migrateFailOf).
 * 요청 제한·로그인·연결처럼 잠깐 막힌 실패는 남기지 않는다 — 다음 클릭에 그대로 다시 시도해야 한다.
 * @returns {Promise<boolean>} 대상 북마크를 찾아 기록했으면 true
 */
export async function markMigrateFailed(id, reason, league) {
  const all = await readAll()
  const r = all.find((x) => x.id === id && x.kind === 'bookmark')
  if (!r) return false
  r.migrateFail = { reason: String(reason || 'unknown'), league, at: Date.now() }
  await writeAll(all)
  return true
}

/** DnD: 북마크의 폴더/순서 갱신 */
export async function moveBookmark(id, patch) {
  const all = await readAll()
  const r = all.find((x) => x.id === id && x.kind === 'bookmark')
  if (!r) return
  if (patch.folderId !== undefined) r.folderId = patch.folderId
  if (typeof patch.order === 'number') r.order = patch.order
  r.updatedAt = Date.now()
  await writeAll(all)
}

/**
 * 여러 북마크를 한 폴더로 한 번에 옮긴다(대상 폴더 맨 뒤에 붙이되 서로의 상대 순서는 유지).
 * 하나씩 moveBookmark를 부르면 매번 저장소 읽기·쓰기가 반복되고 중간 상태가 노출되므로 한 번에 쓴다.
 * @param {string[]} ids @param {string|null} folderId
 * @returns {Promise<number>} 실제로 옮긴 개수
 */
export async function moveBookmarks(ids, folderId) {
  const wanted = new Set(Array.isArray(ids) ? ids : [])
  if (!wanted.size) return 0
  const all = await readAll()
  const target = folderId ?? null
  let order = all.reduce((m, r) => (r.kind === 'bookmark' && (r.folderId ?? null) === target ? Math.max(m, r.order ?? 0) : m), 0)
  // 화면에 보이던 순서(order 오름차순) 그대로 뒤에 붙인다
  const moving = all
    .filter((r) => r.kind === 'bookmark' && wanted.has(r.id))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  if (!moving.length) return 0
  const now = Date.now()
  for (const r of moving) { r.folderId = target; r.order = ++order; r.updatedAt = now }
  await writeAll(all)
  return moving.length
}

/**
 * 저장된 검색을 열어 결과가 실제 로드되면 호출 — 해당 URL 북마크의 lastUsedAt 갱신(만료 경고 해제),
 * 스냅샷·아이콘 갱신. fields가 오면 검색 조건을 최신 파서 형식으로 재기록한다
 * (구 북마크에 능력치 수치 등 반영 = 하위호환 업그레이드). 표시명(name)·폴더·순서·id·생성시각은 보존.
 */
export async function markUsedByUrl(url, snapshot, icon, fields) {
  const all = await readAll()
  const now = Date.now()
  let changed = false
  for (const r of all) {
    if (r.kind === 'bookmark' && r.url === url) {
      r.lastUsedAt = now
      if (snapshot) { r.snapshot = snapshot; r.snapshotAt = now } // 북마크를 열어 결과가 뜨면 가격 스냅샷 자동 갱신
      if (icon) r.icon = icon // 결과 대표 이미지도 최신 최빈으로 갱신
      if (fields) { // 검색 조건 재기록(구 북마크 업그레이드) — name·folderId·order·id·createdAt는 건드리지 않음
        r.title = fields.title
        r.itemType = fields.itemType
        r.stats = fields.stats
        r.statGroups = fields.statGroups
        r.otherFilters = fields.otherFilters
        r.priceFilter = fields.priceFilter
        if (fields.dedupeKey) r.dedupeKey = fields.dedupeKey
        if (fields.query) { r.query = fields.query; delete r.migrateFail } // 리그 이관용 raw 조건 — 구 북마크 업그레이드. 조건이 생겼으니 '조건 없음' 사유도 끝
      }
      changed = true
    }
  }
  if (changed) await writeAll(all)
}

/**
 * 같은 조건(dedupeKey)의 북마크 중 raw 검색 조건(query)이 없는 것에 채운다.
 * query는 나중에 도입돼서 그 전에 저장한 북마크엔 없다 → 사용자가 그 조건으로 다시 검색하는 순간
 * 자동으로 채워 넣어 리그 이관이 가능해진다(있는 값은 덮지 않는다).
 * @returns {Promise<number>} 채운 개수
 */
export async function backfillQuery(dedupeKey, game, query) {
  if (!dedupeKey || !query) return 0
  const all = await readAll()
  let filled = 0
  for (const r of all) {
    if (r.kind === 'bookmark' && r.dedupeKey === dedupeKey && (!game || r.game === game) && !r.query) { r.query = query; delete r.migrateFail; filled++ }
  }
  if (filled) await writeAll(all)
  return filled
}

/**
 * 리그 이관 성공 반영 — 북마크의 링크·리그를 새로 만든 검색으로 교체한다.
 * 이름·폴더·순서·메모·id·생성시각·조건(query)은 그대로 두어 "같은 북마크가 되살아난" 것으로 보이게 한다.
 * 방금 사용했으므로 lastUsedAt도 갱신(= 오래됨 경고 해제).
 * @returns {Promise<boolean>} 대상 북마크를 찾아 갱신했으면 true
 */
export async function migrateBookmarkLeague(id, url, league) {
  const all = await readAll()
  const r = all.find((x) => x.id === id && x.kind === 'bookmark')
  if (!r) return false
  const now = Date.now()
  r.url = url
  r.league = league
  delete r.migrateFail // 옮겼으니 '옮길 수 없음' 표시도 끝난다
  // 키의 리그 칸도 함께 옮긴다 — 안 그러면 이관한 북마크가 옛 리그 이름을 단 키로 남아,
  // 지금 리그에서 같은 조건을 저장할 때 '이미 저장된 검색'으로 잡히지 않는다.
  r.dedupeKey = withLeagueKey(r.dedupeKey, r.game, league)
  r.updatedAt = now
  r.lastUsedAt = now
  await writeAll(all)
  return true
}

/** 오래된(staleMs 이상 미사용) 북마크 일괄 삭제. game 스코프. @returns {Promise<number>} 삭제 개수 */
export async function removeStaleBookmarks(game, staleMs, now = Date.now()) {
  const all = await readAll()
  const isStale = (r) =>
    r.kind === 'bookmark' &&
    (!game || r.game === game) &&
    now - (r.lastUsedAt || r.createdAt || r.updatedAt || 0) > staleMs
  const kept = all.filter((r) => !isStale(r))
  const removed = all.length - kept.length
  if (removed > 0) await writeAll(kept)
  return removed
}

/** 히스토리 전체 삭제 (game 스코프). 북마크는 보존. @returns {Promise<number>} 삭제 개수 */
export async function clearHistory(game) {
  const all = await readAll()
  const kept = all.filter((r) => !(r.kind === 'history' && (!game || r.game === game)))
  const removed = all.length - kept.length
  if (removed > 0) await writeAll(kept)
  return removed
}

/**
 * 한 폴더의 북마크를 전부 삭제한다 — **폴더 자체는 남긴다**(비우기). folderId === null 이면 미분류.
 * deleteFolder(폴더를 지우고 내용은 미분류로 밀어냄)와 짝을 이룬다: 둘을 이어 쓰면 "폴더째 통째로"가
 * 되고, 각 단계가 따로 되돌려진다. 미분류에는 deleteFolder가 없어서 **이 함수가 유일한 정리 경로**다
 * (제보 2026-08-24: 폴더를 지울 때마다 북마크가 미분류로 밀려 쌓이는데 비울 방법이 없었다).
 * @returns {Promise<object[]>} 삭제된 레코드 — restoreRecords로 되돌릴 재료
 */
export async function clearFolderBookmarks(game, folderId) {
  const all = await readAll()
  const target = folderId ?? null
  const hit = (r) => r.kind === 'bookmark' && (!game || r.game === game) && (r.folderId ?? null) === target
  const removed = all.filter(hit)
  if (!removed.length) return []
  await writeAll(all.filter((r) => !hit(r)))
  return removed
}

/**
 * 고른 북마크만 지운다(폴더 선택 모드의 삭제). 지운 레코드를 그대로 돌려줘 `restoreRecords` 로 되살릴 수 있다.
 * 북마크가 아닌 id(히스토리 등)는 건드리지 않는다 — 선택 모드는 북마크 행에만 붙는다.
 * @param {string[]} ids
 * @returns {Promise<object[]>} 지운 레코드
 */
export async function removeBookmarks(ids) {
  const wanted = new Set(Array.isArray(ids) ? ids : [])
  if (!wanted.size) return []
  const all = await readAll()
  const hit = (r) => r.kind === 'bookmark' && wanted.has(r.id)
  const removed = all.filter(hit)
  if (!removed.length) return []
  await writeAll(all.filter((r) => !hit(r)))
  return removed
}

/**
 * 삭제한 레코드를 그대로 되돌린다(실행취소). id·order·시간을 보존하므로 원래 자리에 되살아난다.
 * 이미 같은 id가 있으면 건너뛴다 — 되돌리기가 두 번 실행돼도 복제되지 않는다.
 * 되살릴 곳의 폴더가 그새 사라졌으면 미분류로 내린다: 없는 폴더를 가리키는 북마크는 **어느 그룹에도
 * 안 그려져** 화면에서 통째로 사라진다(renderList는 미분류 + 현존 폴더만 순회한다).
 * @returns {Promise<number>} 실제로 되살린 개수
 */
export async function restoreRecords(records) {
  const list = Array.isArray(records) ? records.filter((r) => r && r.id) : []
  if (!list.length) return 0
  const all = await readAll()
  const have = new Set(all.map((r) => r.id))
  const alive = new Set((await readFolders()).map((f) => f.id))
  const back = list
    .filter((r) => !have.has(r.id))
    .map((r) => (r.folderId && !alive.has(r.folderId) ? { ...r, folderId: null } : r))
  if (!back.length) return 0
  await writeAll([...all, ...back])
  return back.length
}

// ── 폴더 (game 스코프) ──
/** game 지정 시 해당 게임 폴더 + 게임 미지정(레거시) 폴더. */
export async function listFolders(game) {
  const folders = await readFolders()
  return game ? folders.filter((f) => !f.game || f.game === game) : folders
}

// 폴더 색상 — 자수정(시그니처 바이올렛) 기준 유사색·보색 10색 큐레이트 팔레트.
// 다크 보라 글래스에 어울리도록 선별(무지개 나열 X): 유사색(자수정·인디고·퍼플·푸시아·핑크)
// → 따뜻 대비(로즈·코랄·골드) → 시원 보색(민트·스카이). 새 폴더에 순환 자동 배정.
export const FOLDER_PALETTE = ['#a78bfa', '#818cf8', '#c084fc', '#e879f9', '#f472b6', '#fb7185', '#fb923c', '#fbbf24', '#5eead4', '#38bdf8']
export async function addFolder(name, game, color) {
  const folders = await readFolders()
  const scopeCount = folders.filter((f) => (f.game ?? null) === (game ?? null)).length
  const folder = {
    id: uid('f_'), name: name || '새 폴더', game: game ?? null,
    color: color || FOLDER_PALETTE[scopeCount % FOLDER_PALETTE.length],
  }
  folders.push(folder)
  await writeFolders(folders)
  return folder
}

/** 폴더 색상 변경 */
export async function setFolderColor(id, color) {
  const folders = await readFolders()
  const f = folders.find((x) => x.id === id)
  if (f) { f.color = color; await writeFolders(folders) }
}

export async function renameFolder(id, name) {
  const folders = await readFolders()
  const f = folders.find((x) => x.id === id)
  if (f) { f.name = name; await writeFolders(folders) }
}

/** 폴더 순서 이동 — folders 배열에서 같은 game 스코프의 인접 폴더와 스왑. dir<0 위로, dir>0 아래로. */
export async function moveFolder(id, dir) {
  const folders = await readFolders()
  const idx = folders.findIndex((f) => f.id === id)
  if (idx < 0) return
  const scope = folders[idx].game ?? null
  const sameScope = (f) => (f.game ?? null) === scope
  let swapIdx = -1
  if (dir < 0) { for (let i = idx - 1; i >= 0; i--) if (sameScope(folders[i])) { swapIdx = i; break } }
  else { for (let i = idx + 1; i < folders.length; i++) if (sameScope(folders[i])) { swapIdx = i; break } }
  if (swapIdx < 0) return
  const tmp = folders[idx]; folders[idx] = folders[swapIdx]; folders[swapIdx] = tmp
  await writeFolders(folders)
}

/**
 * 폴더를 드래그로 임의 위치에 재배치(인접뿐 아니라 원거리도). moveFolder(±1 스왑)와 별개.
 * beforeId: '' → 맨 앞(미분류 자리), 폴더 id → 그 폴더 바로 앞, null/미발견 → 맨 뒤.
 */
export async function reorderFolder(id, beforeId) {
  if (id === beforeId) return
  const folders = await readFolders()
  const idx = folders.findIndex((f) => f.id === id)
  if (idx < 0) return
  const [moved] = folders.splice(idx, 1)
  const bIdx = beforeId ? folders.findIndex((f) => f.id === beforeId) : -1
  if (beforeId === '') folders.unshift(moved)
  else if (beforeId == null || bIdx < 0) folders.push(moved)
  else folders.splice(bIdx, 0, moved)
  await writeFolders(folders)
}

// ── 조건 묶음 (game 스코프) ──
// 자주 쓰는 조건 뭉치. 칩 하나로 현재 검색에 얹는다(lib/conditionSet.js 참조).
// 게임별로 스탯 id 체계가 달라 poe1/poe2를 섞으면 검색이 깨지므로 스코프를 엄격히 지킨다.

/** 이 게임의 조건 묶음 — 등록 순(order) */
export async function listConditionSets(game) {
  return (await readSets())
    .filter((s) => s && (!game || s.game === game))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

/**
 * 조건 묶음 등록. set은 extractConditionSet 결과({stats, itemType}).
 * @returns {Promise<object|null>} 담을 조건이 없으면 null
 */
export async function addConditionSet(name, game, set) {
  const stats = Array.isArray(set && set.stats) ? set.stats.filter((s) => s && s.id) : []
  const itemType = (set && set.itemType) || null
  if (!stats.length && !itemType) return null
  const sets = await readSets()
  const maxOrder = sets.reduce((m, s) => Math.max(m, s.order ?? 0), 0)
  // groups(능력치 그룹 구조)는 검색 의미 그 자체라 반드시 함께 보관한다 —
  // 평탄 stats만 남기면 '숫자 N' 그룹이 and 로 합쳐져 훨씬 좁은 검색이 된다(lib/conditionSet.js 참조).
  const groups = Array.isArray(set && set.groups) ? set.groups : []
  const record = {
    id: uid('cs_'), name: name || itemType || '새 묶음', game: game ?? null,
    stats, groups, itemType, order: maxOrder + 1, createdAt: Date.now(),
  }
  sets.push(record)
  await writeSets(sets)
  return record
}

/** @returns {Promise<object|null>} 삭제한 레코드 — 실행취소로 되살릴 때 그대로 넘긴다 */
export async function removeConditionSet(id) {
  const sets = await readSets()
  const removed = sets.find((s) => s.id === id) || null
  if (removed) await writeSets(sets.filter((s) => s.id !== id))
  return removed
}

/** 삭제 실행취소 — order까지 그대로 되살려 원래 자리로 돌아오게 한다. 이미 있으면 무시. */
export async function restoreConditionSet(record) {
  if (!record || !record.id) return
  const sets = await readSets()
  if (sets.some((s) => s.id === record.id)) return
  sets.push(record)
  await writeSets(sets)
}

export async function renameConditionSet(id, name) {
  const sets = await readSets()
  const s = sets.find((x) => x.id === id)
  if (s && name) { s.name = name; await writeSets(sets) }
}

/**
 * 칩 순서 이동 — 같은 game 스코프의 인접 묶음과 order를 스왑. dir<0 앞으로, dir>0 뒤로.
 * ⚠ moveFolder와 달리 배열 인덱스가 아니라 **정렬된 순서**에서 이웃을 찾는다 —
 * 폴더는 배열 순서 그대로 표시하지만 묶음은 order로 정렬해 표시하므로, 인덱스로 찾으면
 * 한 번 스왑한 뒤부터 화면 순서와 배열 순서가 어긋나 이동이 먹지 않는다.
 */
export async function moveConditionSet(id, dir) {
  const sets = await readSets()
  const cur = sets.find((s) => s.id === id)
  if (!cur) return
  const scope = cur.game ?? null
  const scoped = sets.filter((s) => (s.game ?? null) === scope).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const target = scoped[scoped.findIndex((s) => s.id === id) + (dir < 0 ? -1 : 1)]
  if (!target) return
  const t = target.order ?? 0
  target.order = cur.order ?? 0
  cur.order = t
  await writeSets(sets)
}

/**
 * 칩 순서 재배치(드래그) — beforeId 칩의 **앞**에 끼워 넣는다. beforeId가 null이면 맨 뒤로.
 * 인접 스왑(moveConditionSet)과 달리 원거리 이동을 한 번에 하므로 앞뒤 order 사이의
 * 중간값을 새 order로 쓴다(북마크 재정렬과 같은 방식 — 다른 칩의 order는 건드리지 않는다).
 */
export async function moveConditionSetBefore(id, beforeId) {
  if (!id || id === beforeId) return
  const sets = await readSets()
  const cur = sets.find((s) => s.id === id)
  if (!cur) return
  const scope = cur.game ?? null
  const rest = sets
    .filter((s) => (s.game ?? null) === scope && s.id !== id)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const at = beforeId ? rest.findIndex((s) => s.id === beforeId) : rest.length
  if (at < 0) return // 다른 게임 스코프의 칩 위에 놓은 경우 — 섞이면 검색이 깨진다
  const prev = rest[at - 1]
  const next = rest[at]
  if (prev && next) cur.order = ((prev.order ?? 0) + (next.order ?? 0)) / 2
  else if (next) cur.order = (next.order ?? 0) - 1
  else if (prev) cur.order = (prev.order ?? 0) + 1
  else cur.order = 0
  await writeSets(sets)
}

/**
 * 폴더 삭제 — 해당 폴더의 북마크는 미분류(folderId=null)로.
 * 되살릴 재료를 함께 돌려준다(실행취소용): 폴더 레코드 · 목록에서의 원래 자리 · 미분류로 밀려난 북마크 id.
 * 폴더 이름·색은 여기서만 남으므로 되돌리려면 이 스냅샷이 있어야 한다.
 * @returns {Promise<{folder: object, index: number, movedIds: string[]}|null>} 없는 폴더면 null
 */
export async function deleteFolder(id) {
  const folders = await readFolders()
  const index = folders.findIndex((f) => f.id === id)
  if (index < 0) return null
  const [folder] = folders.splice(index, 1)
  await writeFolders(folders)
  const all = await readAll()
  const movedIds = []
  for (const r of all) if (r.kind === 'bookmark' && r.folderId === id) { r.folderId = null; movedIds.push(r.id) }
  if (movedIds.length) await writeAll(all)
  return { folder, index, movedIds }
}

/**
 * 폴더 삭제 실행취소 — 폴더를 원래 자리에 되살리고 미분류로 밀려났던 북마크를 되돌린다.
 * 되돌리는 대상은 **아직 미분류인 북마크뿐**이다: 삭제 후 사용자가 직접 다른 폴더에 넣었다면
 * 그 분류가 더 최신 의사라 덮어쓰지 않는다.
 * @param {{folder: object, index: number, movedIds: string[]}|null} snapshot deleteFolder의 반환값
 */
export async function restoreFolder(snapshot) {
  if (!snapshot || !snapshot.folder || !snapshot.folder.id) return
  const { folder, index, movedIds } = snapshot
  const folders = await readFolders()
  if (!folders.some((f) => f.id === folder.id)) {
    folders.splice(Math.max(0, Math.min(index ?? folders.length, folders.length)), 0, folder)
    await writeFolders(folders)
  }
  const ids = new Set(movedIds || [])
  if (!ids.size) return
  const all = await readAll()
  let changed = false
  for (const r of all) if (ids.has(r.id) && (r.folderId ?? null) === null) { r.folderId = folder.id; changed = true }
  if (changed) await writeAll(all)
}

// ── 스코프 통째 교체 (동기화용) ─────────────────────────────
// 두 PC를 오가며 내보내기·가져오기로 손 동기화하는 사용자가 있다. 그런데 가져오기는 **합치기 전용**이라
// 같은 dedupeKey를 통째로 건너뛴다 — 추가만 되고 **삭제·이름변경·폴더이동은 전파되지 않는다.**
// 반복할수록 단조증가해 지저분해진다(제보 2026-08-24). '교체'는 그 축적을 끊는 유일한 경로다.
//
// ⚠ 게임 표시가 없는 레거시 폴더(f.game == null)는 **두 게임 모두에 보이므로 건드리지 않는다.**
//    여기서 지우면 다른 게임 쪽 폴더까지 함께 사라진다. game이 없으면(스코프 전체) 그 보호도 없다.
const inScopeFolder = (f, game) => (game ? f.game === game : true)
const inScopeBookmark = (r, game) => r.kind === 'bookmark' && (!game || r.game === game)

/** 교체 전 되돌릴 재료 — 지금 게임의 북마크 + 그 게임에 속한 폴더. */
export async function snapshotScope(game) {
  const all = await readAll()
  const folders = await readFolders()
  return {
    game: game ?? null,
    records: all.filter((r) => inScopeBookmark(r, game)),
    folders: folders.filter((f) => inScopeFolder(f, game)),
  }
}

async function wipeScope(game) {
  await writeAll((await readAll()).filter((r) => !inScopeBookmark(r, game)))
  await writeFolders((await readFolders()).filter((f) => !inScopeFolder(f, game)))
}

/** 교체 실행취소 — 스코프를 스냅샷 시점으로 되돌린다(그 사이 가져온 것은 사라진다). */
export async function restoreScope(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.records)) return false
  const game = snapshot.game ?? null
  await wipeScope(game)
  await writeAll([...(await readAll()), ...snapshot.records])
  await writeFolders([...(await readFolders()), ...(snapshot.folders || [])])
  return true
}

/**
 * 교체 직전 자동 백업 — **어떤 필터도 걸지 않는다.** exportBookmarksJSON(공유용)과 목적이 다르다:
 * 이건 되돌릴 수 없게 되기 전의 마지막 사본이라 하나라도 빠지면 안 된다. 내보내기가 빼는
 * '허용 도메인 외 URL'까지 담는 이유가 그것이다 — 지워진 뒤엔 원본이 어디에도 없다.
 * 형식은 내보내기와 같아 그대로 가져오기로 되살릴 수 있다.
 */
export async function backupBookmarksJSON(game, now = Date.now()) {
  const all = await listByKind('bookmark', game)
  return {
    json: {
      app: 'poe-bookmark-atlas', version: 1, exportedAt: new Date(now).toISOString(),
      game: game ?? null, scope: 'backup',
      folders: await listFolders(game), bookmarks: all, // 폴더는 레거시까지 포함 — 되살릴 때 이름 매칭에 쓰인다
    },
    count: all.length,
  }
}

// ── JSON 내보내기 / 가져오기 ──

/**
 * 북마크를 JSON으로 내보낼 데이터 생성. folderId === undefined → 전체, null → 미분류, 'fid' → 특정 폴더.
 *
 * **오래 안 쓴 북마크도 그대로 담는다.** 사용자가 '오래된 정리'(removeStaleBookmarks)를 직접
 * 누르지 않은 이상 그건 아직 쓰는 북마크다 — 삭제 판단은 이 함수가 아니라 사용자가 한다.
 * 게다가 lastUsedAt은 PC마다 따로라 "집에서만 쓰는 북마크"가 직장 PC에서는 오래된 것으로
 * 잡히는데, 그걸 뺀 파일로 '교체'하면 영구 소실이다.
 *
 * 허용 도메인 외 URL만 제외하고(피싱 전파 차단) 그 개수를 함께 반환한다.
 * @returns {Promise<{json: object, count: number, unsafeExcluded: number}>}
 */
export async function exportBookmarksJSON(game, folderId, now = Date.now()) {
  const all = await listByKind('bookmark', game)
  let scoped = folderId === undefined ? all : all.filter((b) => (b.folderId ?? null) === folderId)
  const total = scoped.length
  scoped = scoped.filter((b) => isAllowedTradeUrl(b.url)) // 허용 도메인 외 URL은 내보내지 않음(피싱 전파 차단)
  const unsafeExcluded = total - scoped.length
  const folders =
    folderId === undefined
      ? await listFolders(game)
      : (await listFolders(game)).filter((f) => f.id === folderId)
  return {
    json: {
      app: 'poe-bookmark-atlas', version: 1, exportedAt: new Date(now).toISOString(),
      game: game ?? null, scope: folderId === undefined ? 'all' : (folderId || 'uncategorized'),
      unsafeExcluded, folders, bookmarks: scoped,
    },
    count: scoped.length,
    unsafeExcluded,
  }
}

/**
 * JSON에서 북마크를 가져오기. 같은 dedupeKey 중복은 건너뛰고, 없는 폴더만 이름 기준으로 생성(id 매핑),
 * 북마크는 새 id·order를 발급한다.
 *
 * opts.replace = true 면 **먼저 이 게임의 북마크·폴더를 전부 지우고** 파일 내용으로 다시 채운다
 * (동기화용 — 위 '스코프 통째 교체' 주석 참조). 히스토리·조건 묶음·찜한 매물은 건드리지 않는다.
 * 되돌릴 스냅샷을 함께 돌려주므로 호출부가 실행취소를 붙일 수 있다.
 * @param {{replace?: boolean}} [opts]
 * @returns {Promise<{added: number, skipped: number, foldersAdded: number, blocked: number, snapshot: object|null}>}
 */
export async function importBookmarksJSON(game, data, opts = {}) {
  const inB = Array.isArray(data && data.bookmarks) ? data.bookmarks : []
  const inF = Array.isArray(data && data.folders) ? data.folders : []
  // ⚠ 지우기는 아래 existing(현재 폴더 목록)을 읽기 **전에** 끝나야 한다 — 뒤에 두면 이미 지운 폴더에
  //   이름을 매칭해 idMap이 죽은 id를 가리킨다.
  let snapshot = null
  if (opts && opts.replace) {
    snapshot = await snapshotScope(game)
    await wipeScope(game)
  }
  const existing = await listFolders(game)
  const idMap = {} // 가져온 폴더 id → 현재 폴더 id
  let foldersAdded = 0
  for (const f of inF) {
    if (!f || !f.name) continue
    const match = existing.find((x) => x.name === f.name)
    if (match) { idMap[f.id] = match.id }
    else { const created = await addFolder(f.name, game); idMap[f.id] = created.id; existing.push(created); foldersAdded++ }
  }
  let added = 0
  let skipped = 0
  let blocked = 0
  for (const b of inB) {
    if (!b) continue
    if (!isAllowedTradeUrl(b.url)) { blocked++; continue } // 허용 도메인 외 URL은 가져오지 않음(피싱 차단)
    if (b.dedupeKey && (await findBookmark(b.dedupeKey, game))) { skipped++; continue }
    const folderId = b.folderId != null ? (idMap[b.folderId] ?? null) : null
    // 기존 메타(id·kind·order·시간)는 버리고 addBookmark가 새로 발급하도록 한다
    // migrateFail 은 그 PC·그 거래소에서 시도한 결과라 옮겨 오지 않는다 — 여기서는 다시 시도해 볼 일이다
    const { id, kind, order, createdAt, updatedAt, lastUsedAt, migrateFail, ...rest } = b
    if (rest.icon && !isAllowedIconUrl(rest.icon)) delete rest.icon // 허용 CDN 외 이미지는 제거(북마크 자체는 유지)
    if (rest.query) { // 남이 만든 raw 검색 조건 — 거래소 API로 그대로 보내므로 형태·크기를 검증(불합격이면 조건만 버림)
      const s = sanitizeQuery(rest.query)
      if (s.ok) rest.query = s.query
      else delete rest.query
    }
    await addBookmark({ ...rest, game, folderId }, b.name || b.title)
    added++
  }
  return { added, skipped, foldersAdded, blocked, snapshot }
}

// ── 찜한 매물(watchlist) ─────────────────────────────────────
// 검색 조건 북마크(records)와 달리 **개별 매물**을 저장한다. 생명주기가 완전히 달라 별도 키를 쓴다
// (conditionSets·folders와 같은 근거) — 매물은 팔리면 사라지고, 북마크는 안 사라진다.
//
// 설계 판단 2건:
//  1) origin을 키의 일부로 쓴다. 카카오와 글로벌은 **매물 id 공간이 다르다** — 합치면 한쪽에서 조회했을 때
//     멀쩡한 매물이 null로 와서 "판매됨"으로 조용히 오판한다.
//  2) 상태 갱신은 사용자가 트리거할 때만 한다(자동 폴링 없음). 거래소 fetch API에 rate limit이 있고,
//     장기 보관 용도라 목록을 여는 순간이 곧 확인 시점이라 자동화 이득이 작다.
// 상한. 예전 주석은 "10개씩 배치 → 최대 10요청" 이라고 적혀 있었는데 그 배치 방식은 2026-08-13 에
// 사라졌다(대기 없이 쏴서 429 를 맞았다). 지금은 **일괄 확인이 스스로 멈춘다** — 남은 요청 예산을
// 헤더에서 읽고 사용자 몫을 남긴 채 중단한다(lib/watchRefresh.js). 그래도 상한을 두는 이유는
// 저장 용량과 한 화면에 담기는 양이다.
export const WATCH_CAP = 100

async function readWatch() { return (await chrome.storage.local.get(WATCH_KEY))[WATCH_KEY] ?? [] }
async function writeWatch(list) { await chrome.storage.local.set({ [WATCH_KEY]: list }) }

const watchKeyOf = (listingId, origin) => `${origin}|${listingId}`

export async function listWatched(game) {
  const all = await readWatch()
  return all.filter((w) => !game || w.game === game).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
}

export async function isWatched(listingId, origin) {
  const all = await readWatch()
  return all.some((w) => watchKeyOf(w.listingId, w.origin) === watchKeyOf(listingId, origin))
}

// 실패를 조용히 삼키지 않는다 — 상한 초과·중복은 사유를 돌려줘 UI가 알릴 수 있게 한다.
export async function addWatch(rec) {
  const all = await readWatch()
  if (all.some((w) => watchKeyOf(w.listingId, w.origin) === watchKeyOf(rec.listingId, rec.origin))) {
    return { ok: false, reason: 'dup' }
  }
  if (all.length >= WATCH_CAP) return { ok: false, reason: 'cap' }
  // 방금 화면에서 본 매물이므로 alive로 시작한다. checkedAt은 일부러 비워 둔다 — '아직 확인한 적 없음'이 드러나야 한다.
  const saved = { ...rec, id: uid('w_'), savedAt: Date.now(), status: 'alive' }
  all.push(saved)
  await writeWatch(all)
  return { ok: true, rec: saved }
}

export async function removeWatch(id) {
  const all = await readWatch()
  await writeWatch(all.filter((w) => w.id !== id))
}

/**
 * 재조회 결과 반영. results = [{ id, alive, price?, options? }] — **확인한 항목만** 넘긴다.
 * 목록에 있어도 results에 없으면 건드리지 않는다(다른 거래소 매물은 여기서 확인할 수 없으므로,
 * 확인 못 한 것을 'sold'로 떨어뜨리면 거짓말이 된다).
 * 찜한 시점 가격(price)은 보존하고 현재가는 lastPrice에 따로 담는다 — 변동을 보여주려면 둘 다 필요하다.
 */
export async function applyWatchStatus(results, now = Date.now()) {
  const byId = new Map((results || []).map((r) => [r.id, r]))
  const all = await readWatch()
  await writeWatch(all.map((w) => {
    const r = byId.get(w.id)
    if (!r) return w
    // 옵션이 없던 옛 찜은 첫 성공 때 채운다. 판매된 뒤에도 처음 저장한 옵션은 보존한다.
    return { ...w, status: r.alive ? 'alive' : 'sold', checkedAt: now, ...(r.price ? { lastPrice: r.price } : {}),
      ...(!w.options && r.alive && r.options ? { options: r.options } : {}) }
  }))
}

// scripts/unique-rule-ids.mjs
// PoE1 고유 표에서 문구만으로 거래소 조건을 못 이은 줄 → 게임 데이터의 속성 규칙으로 잇는다.
//
// 거래소 조건 번호는 게임 내부 속성 이름에서 나온다: 이름마다 murmur2(이름, 0xC58F1A7B), 그 값들을 이어 붙여
// 다시 murmur2(…, 0x02312233). lock 판 stat-rules.json 규칙 17,590개 중 9,318개가 거래소 목록의 번호와 맞았다(2026-12-23).
// 그래서 거래소가 다른 변형의 문구로 들고 있는 조건(「항상 X」 ↔ 「#%의 확률로 X」 · 「증가」 ↔ 「감소」)도 비슷한 글을 고르지 않고 잇는다.
//
// 규칙: 거래소 목록에 그 번호가 있을 때만 잇는다. 값은 규칙의 조건(conds)·변환(handlers)으로 읽고, 애매하면 비운다(틀린 값보다 빈칸이 낫다).

import { brotliDecompressSync } from 'node:zlib'

const M = 0x5bd1e995
function murmur2(buf, seed) {
  let len = buf.length
  let h = (seed ^ len) >>> 0
  let i = 0
  while (len >= 4) {
    let k = Math.imul(buf.readUInt32LE(i), M) >>> 0
    k ^= k >>> 24
    k = Math.imul(k, M) >>> 0
    h = (Math.imul(h, M) ^ k) >>> 0
    i += 4
    len -= 4
  }
  if (len >= 3) h ^= buf[i + 2] << 16
  if (len >= 2) h ^= buf[i + 1] << 8
  if (len >= 1) { h ^= buf[i]; h = Math.imul(h, M) }
  h >>>= 0
  h ^= h >>> 13
  h = Math.imul(h, M) >>> 0
  h ^= h >>> 15
  return h >>> 0
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }

/** 게임 내부 속성 이름들(한 규칙) → 거래소 번호 `stat_…`. */
export const tradeStatId = (stats) => 'stat_' + murmur2(Buffer.concat(stats.map((s) => u32(murmur2(Buffer.from(s), 0xc58f1a7b)))), 0x02312233)

/** stat-rules.json → 규칙 목록. 변형 문구는 언어마다 규칙 순서대로 한 배열에 놓여 있다. */
export function decodeRules(json) {
  const d = JSON.parse(brotliDecompressSync(Buffer.from(json.blocks, 'base64')).toString('utf8'))
  const at = { en: 0, kr: 0 }
  const take = (r, lang) => r[lang].map((v) => ({ conds: v.conds, handlers: v.handlers ?? [], text: d[lang][at[lang]++] }))
  const rules = d.blocks.map((r) => ({ stats: r.stats, id: tradeStatId(r.stats), en: take(r, 'en'), kr: take(r, 'kr') }))
  if (at.en !== d.en.length || at.kr !== d.kr.length) throw new Error('stat-rules.json: 규칙과 문구 수가 맞지 않습니다')
  return rules
}

const RANGE = String.raw`[-+]?\([-+]?\d+(?:\.\d+)?-[-+]?\d+(?:\.\d+)?\)`
const NUM = String.raw`(${RANGE}|[-+]?\d+(?:\.\d+)?)`
const SLOT = /\{(\d*)(?::[^}]*)?\}/g
const clean = (t) => String(t).replace(/\[[^\]|[]+\|([^\][]+)\]/g, '$1').replace(/\[([^\][|]+)\]/g, '$1')
/** 수 자리와 빈칸을 지운 모양 — 후보를 찾는 색인용. 맞는지는 정규식(variantRe)이 정한다. */
const shape = (t) => clean(t).replace(SLOT, '#').replace(new RegExp(RANGE, 'g'), '#').replace(/[-+]?\d+(?:\.\d+)?/g, '#').replace(/[-+]#/g, '#').replace(/\s+/g, '').trim()

/** 변형 문구 → { re, slots } — 박힌 수는 그대로 맞아야 하고 `{n}` 자리만 값을 받는다. */
function variantRe(text) {
  const slots = []
  let next = 0
  const src = clean(text).split(SLOT)
  let re = ''
  src.forEach((part, i) => {
    if (i % 2) { slots.push(part === '' ? next++ : Number(part)); re += NUM; return }
    re += part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')
  })
  return { re: new RegExp(`^\\s*${re}\\s*$`), slots }
}
const squash = (t) => String(t).replace(/\s+/g, '')
const readNum = (raw) => {
  const r = /^([-+]?)\(([-+]?[\d.]+)-([-+]?[\d.]+)\)$/.exec(raw)
  if (!r) return [Number(raw), Number(raw)]
  return r[1] === '-' ? [-Number(r[3]), -Number(r[2])] : [Number(r[2]), Number(r[3])]
}
const negate = ([a, b]) => [-b || 0, -a || 0]
const handlersOf = (v, i) => v.handlers.filter((h) => h[0] === i).map((h) => h[1])
const isNegated = (v, i) => handlersOf(v, i).includes('negate')
const conversions = (v, i) => handlersOf(v, i).filter((h) => h !== 'negate').sort().join()

/** 조건 한 칸(`#|-1` · `2|#` · `100` · `!0`)에 값이 드나. */
function condAllows(cond, n) {
  if (cond == null || cond === '#') return true
  if (cond.startsWith('!')) return n !== Number(cond.slice(1))
  const [lo, hi = lo] = cond.split('|')
  return (lo === '#' || n >= Number(lo)) && (hi === '#' || n <= Number(hi))
}
/** 문구에 수가 없을 때 조건이 말하는 값 — 하나로 정해질 때만(「항상」은 100, 「없음」은 -100). */
function condValue(cond) {
  if (/^-?\d+$/.test(cond ?? '')) return Number(cond)
  if (cond === '100|#' || cond === '99|#') return 100
  if (cond === '#|-100') return -100
  return null
}

/** 줄에 맞은 변형과 거래소가 쓰는 변형 → 거래소 값 자리마다 [최소, 최대]. 정하지 못하면 null. */
function tradeValues(rule, variant, got, tradeText) {
  const holes = (String(tradeText).match(/#/g) ?? []).length
  const tv = rule.kr.find((v) => shape(v.text) === shapeOfTrade(tradeText) && variantRe(v.text).slots.length === holes)
  if (!tv) {
    // 지도 조건은 목록 문구가 규칙에 없다(「지도에서 발견하는 아이템 희귀도 #% 증가」) — 값 하나에 증감 방향이 같으면 그대로 읽는다
    const way = (t) => ['증가', '감소', '증폭', '감폭'].filter((w) => t.includes(w)).join()
    return holes === 1 && got.size === 1 && way(variant.text) === way(tradeText) && !variant.handlers.length ? [...got.values()] : null
  }
  const slots = variantRe(tv.text).slots
  // 줄은 두 수인데 거래소 자리는 하나(「1~(180-220)의 번개 피해」 ↔ 「#의 번개 피해」) — 어느 수인지 알 수 없다
  if (slots.length && got.size > slots.length) return null
  // 거래소 문구에 수 자리가 없으면(「화살이 대상을 추가 관통」) 속성이 하나일 때만 줄의 수가 그 값이다
  const want = slots.length ? slots : rule.stats.length === 1 && got.has(0) ? [0] : []
  if (!want.length) return null
  const out = []
  for (const i of want) {
    let raw = got.get(i)
    if (raw) {
      if (conversions(variant, i) !== conversions(tv, i)) return null
      if (isNegated(variant, i)) raw = negate(raw)
    } else {
      const n = condValue(variant.conds[i])
      if (!n || conversions(tv, i)) return null
      raw = [n, n]
    }
    out.push(isNegated(tv, i) ? negate(raw) : raw)
  }
  return out
}

const shapeOfTrade = (t) => shape(String(t).replace(/\([^()#\d]*\)\s*$/, '')) // 끝의 「(방패)」·「(지도)」 표시는 문구가 아니다
// 매물이 규칙 번호가 아니라 다른 번호로 색인되는 것 — 희망의 실타래의 묶음 줄은 매물에 「모든 원소 저항」 번호로 붙어 있다(2026-12-23 매물 6/6)
//    저항이 없는 「…할당 가능 / 통로」 줄은 규칙 번호 그대로다
const SOLD_AS = { stat_1725885727: 'stat_2901986750' }
const soldId = (h) => (h.got.size && SOLD_AS[h.rule.id]) || h.rule.id
// 지도의 희귀도·무리 규모는 매물에 속성 줄이 아니라 지도 정보로 붙는다 — 이 조건으로 찾으면 0건이다(2026-12-23 액턴의 악몽·빙타 광장)
const MAP_INFO = new Set(['explicit.stat_918884277', 'explicit.stat_2379532196'])
// 문구가 같은 두 조건 중 매물이 0건인 쪽에 이어져 있던 줄 — 게임 데이터의 속성 이름과 매물 수(2026-12-23)로 확인한 것만
const RELINK = {
  '헤즈마나의 유혈 충동': { 'explicit.stat_55876295': 'explicit.stat_3593843976' },
  '울네톨의 입맞춤': { 'explicit.stat_3967845372': 'explicit.stat_2213584313' },
  '트리파논 모조품': { 'explicit.stat_691932474': 'explicit.stat_803737631' },
}
const isMapRule = (r) => r.stats.every((s) => s.startsWith('map_') || s.startsWith('atlas_'))

/**
 * @param {ReturnType<typeof decodeRules>} rules
 * @param {Array<{id:string,text:string}>} entries 거래소 능력치 목록
 */
export function createRuleMatcher(rules, entries) {
  const trade = new Map(entries.map((e) => [e.id, e.text]))
  const byShape = { en: new Map(), kr: new Map() }
  for (const rule of rules) for (const lang of ['en', 'kr']) rule[lang].forEach((variant) => {
    const k = shape(variant.text)
    if (!byShape[lang].has(k)) byShape[lang].set(k, [])
    byShape[lang].get(k).push({ rule, variant })
  })

  /** 문구에 맞는 규칙들(거래소에 있든 없든). */
  function rulesOf(text, lang = 'kr', loose = false) {
    const out = []
    for (const h of byShape[lang].get(shape(text)) ?? []) {
      const { re, slots } = variantRe(h.variant.text)
      const m = re.exec(text)
      if (!m) continue
      const got = new Map(slots.map((i, at) => [i, readNum(m[at + 1])]))
      const fits = [...got].every(([i, r]) => conversions(h.variant, i) || (isNegated(h.variant, i) ? negate(r) : r).some((n) => condAllows(h.variant.conds[i], n) || (loose && (n === 0 || n === 1))))
      if (fits) out.push({ ...h, got })
    }
    return out
  }

  /**
   * 문구 → 거래소 조건 하나. 번호가 둘 이상이면 지도 여부, 다음은 문구가 똑같은 것으로 가르고, 그래도 둘이면 잇지 않는다.
   * @param {{map?:boolean, loose?:boolean}} opts loose — 여럿일 때 쓰는 변형에 1·0 을 넣어 적은 줄(「마나 연소 1개 유발」·「번개 피해 0~3 추가」)도 받는다
   * @returns {{id:string, v:number[][]|null}|null}
   */
  function match(text, group, { map = false, loose = false } = {}) {
    let hits = rulesOf(text, 'kr', loose).filter((h) => trade.has(`${group}.${soldId(h)}`))
    const several = () => new Set(hits.map(soldId)).size > 1
    if (several()) hits = hits.filter((h) => isMapRule(h.rule) === map)
    if (several()) hits = hits.filter((h) => squash(trade.get(`${group}.${soldId(h)}`)) === squash(text))
    if (!hits.length || several()) return null
    const id = `${group}.${soldId(hits[0])}`
    if (map && MAP_INFO.has(id)) return null
    return { id, v: tradeValues(hits[0].rule, hits[0].variant, hits[0].got, trade.get(id)) }
  }

  /** 영문 문구 → 같은 변형의 한국어 문구(값은 그대로). */
  function koreanOf(text) {
    const h = rulesOf(text, 'en')[0]
    const kr = h?.rule.kr.find((v) => v.conds.join() === h.variant.conds.join() && v.handlers.join() === h.variant.handlers.join())
    if (!kr) return null
    let next = 0
    return clean(kr.text).replace(/\{(\d*)(?::([^}]*))?\}/g, (_, i, fmt) => {
      const [a, b] = h.got.get(i === '' ? next++ : Number(i)) ?? []
      const s = a === b ? String(a) : `(${a}-${b})`
      return fmt === '+d' && a >= 0 ? `+${s}` : s
    })
  }

  return { match, rulesOf, koreanOf, trade }
}

const GRANT = /^\d+레벨 (.+) 부여$/
const GRANT_NAME = { '움직이는 수호자의 무기': '기동된 수호자의 무기' } // 지휘관의 사슬 — 스킬 카드와 속성 줄의 번역이 다르다
const bare = (l) => !l.id && !l.alt && !l.all && l.k !== 'r'
const line = (t, hit) => ({ t, id: hit.id, ...(hit.v ? { v: hit.v } : {}) })

/** 두 글자 조각이 겹치는 비율 — 수와 빈칸은 빼고 본다. */
function likeness(a, b) {
  const grams = (t) => { const s = squash(t).replace(/[-+()\d.~%]/g, ''); return new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2))) }
  const x = grams(a), y = grams(b)
  const both = [...x].filter((g) => y.has(g)).length
  return x.size + y.size ? 2 * both / (x.size + y.size) : 0
}

/**
 * 변형이 정해진 목록에서 하나 붙는 줄 — 거래소는 변형마다 조건을 따로 둔다. 목록 전체를 풀로 싣는다.
 */
const OPTION_POOLS = [
  { line: /^반경 Passive Skill 내 패시브 스킬이\s*트리와 연결되지 않아도 할당 가능\s*통로$/, entry: /^explicit\.stat_2422708892\|\d+$/ }, // 불가능한 탈출
  { line: /^금단의 살점에 일치하는 속성이 있을 경우 Passive Skill 할당$/, entry: /^explicit\.stat_1190333629\|\d+$/ }, // 금단의 화염
  { line: /^금단의 화염에 일치하는 속성이 있을 경우 Passive Skill 할당$/, entry: /^explicit\.stat_2460506030\|\d+$/ }, // 금단의 살점
  { line: /^장착된 젬에 (\(\d+-\d+\)|\d+)레벨 \(1-172\) 보조 효과 적용$/, entry: /^explicit\.indexable_support_\d+$/ }, // 금단의 샤코(모조품)
  // 소아사의 진주 — 투구만 적혀 있지만 매물에는 장갑·장화·패시브 트리도 붙는다(2026-12-23 매물 6개)
  { line: /^투구에 장착된 스킬에 (\d+)레벨 \(2-164\) 보조 효과 적용$/, entry: /^explicit\.stat_4089743927\|\d+\|\d+$/ },
  // 거래소 문구는 「모든 # 젬 레벨 +고드름 지뢰」로 자리가 뒤바뀌어 있다 — 화면에는 게임 틀대로 적는다
  { line: /^모든 \(1-288\) 젬 레벨 (\+\d+)$/, entry: /^explicit\.indexable_skill_\d+$/, text: (t, n) => t.replace(/^모든 # 젬 레벨 \+(.+)$/, `모든 $1 젬 레벨 ${n}`) }, // 용송곳니의 비상 모조품
]
/** 이미 선택지 하나에 이은 줄(희망의 실타래 「좁은 반경…」 · 어둠의 국왕 「기동된 무기…」) — 매물마다 선택지가 달라 가족 전체를 풀로. */
function optionFamily(l, trade) {
  const base = l.id?.includes('|') ? l.id.split('|')[0] : null
  const rows = base ? [...trade].filter(([id]) => id.startsWith(base + '|')).map(([id, t]) => ({ t, id })) : []
  return rows.length > 1 ? { t: '무작위 속성', k: 'r', r: 1, p: rows, was: l.t } : null
}
/** 무궁한 주얼 — 주얼마다 정복자가 여럿이고 거래소 조건도 정복자마다 다르다. 표에는 한 명만 적혀 있어 다른 정복자 매물이 조용히 빠졌다. (심연 주얼은 이름마다 한 명이라 해당 없음) */
const CONQUERORS = [/의 이름으로 희생된 /, / 휘하 전사 /, /의 아카라에 속한 데카라 /, /^고위 템플러 .+ 개종시킨 새로운 신도 /, / 기념하기 위해 제작한 주화 /, /의 핏줄이 행한 노래로 남을 공적 /]
function conquerorPool(l, trade) {
  const family = l.id?.startsWith('explicit.pseudo_timeless_jewel_') ? CONQUERORS.find((re) => re.test(l.t)) : null
  const range = family && /\(\d+-\d+\)/.exec(l.t)
  if (!range) return null
  const rows = [...trade].filter(([id, t]) => id.startsWith('explicit.pseudo_timeless_jewel_') && family.test(t))
    // 거래소 목록은 아후아나를 「마스코틀」로 적지만 게임 데이터와 매물은 「아후아나」다(2026-12-23 매물)
    .map(([id, t]) => ({ t: (id.endsWith('_ahuana') ? t.replace('마스코틀', '아후아나') : t).replace('#', range[0]), id, v: l.v }))
  return rows.length > 1 ? { t: '무작위 속성', k: 'r', r: 1, p: rows, was: l.t } : null
}
function optionPool(text, trade) {
  for (const p of OPTION_POOLS) {
    const m = p.line.exec(text)
    if (!m) continue
    const v = m[1] ? [readNum(m[1])] : null
    const rows = [...trade].filter(([id]) => p.entry.test(id))
      .map(([id, t]) => ({ t: p.text ? p.text(t, m[1]) : v ? t.replace('#', m[1]) : t, id, ...(v ? { v } : {}) }))
    if (rows.length) return { t: '무작위 속성', k: 'r', r: 1, p: rows, was: text }
  }
  return null
}

/**
 * 고유 하나의 못 이은 줄을 채운다(entry 를 고친다). 이미 이은 줄은 그대로 둔다 — 예외는 셋이다: 한 속성이 여러 줄로 갈라져
 * 일부만 다른 조건에 이어진 것(강철지렁이 「스킬이 투사체 3개 추가 발사」), 지도의 장비 조건, 줄표를 음수로 읽은 값(`fixed`).
 * @param {object} entry 표 항목
 * @param {ReturnType<typeof createRuleMatcher>} matcher
 * @param {string[]} lockTexts 게임 데이터가 적은 이 고유의 고정 줄(표 형식으로 바꾼 문구)
 * @returns {{one:string[], joined:string[], dropped:string[], pool:string[], lock:string[], korean:string[], fixed:string[]}} 보고용
 */
export function fillFromRules(entry, matcher, lockTexts = []) {
  const report = { one: [], joined: [], dropped: [], pool: [], lock: [], korean: [], fixed: [] }
  const map = entry.c === 'Map' || entry.b === '지도'
  const relic = / 유물$/.test(entry.b)
  // 삿된 줄이 대신하는 고정 줄(`rf`)은 f 의 순번이다 — 줄을 묶거나 빼면 밀리므로 문구로 기억했다가 끝에서 다시 센다
  const swaps = (entry.m ?? []).filter((l) => l.rf).map((l) => [l, l.rf.map((i) => entry.f[i].t)])
  for (const kind of ['i', 'f', 'm']) {
    if (!entry[kind]) continue
    const group = kind === 'i' ? 'implicit' : relic ? 'sanctum' : 'explicit'
    const find = (t) => matcher.match(t.replace('보조 보조 효과', '보조 효과'), group, { map })
    const src = entry[kind]
    const out = []
    for (let i = 0; i < src.length; i++) {
      const l = src[i]
      // ① 한 속성이 여러 줄로 갈라진 것 — 긴 묶음부터. 못 이은 줄이 섞인 묶음만 본다
      let done = false
      for (let size = Math.min(8, src.length - i); size > 1 && !done; size--) {
        const win = src.slice(i, i + size)
        if (win.some((x) => x.k === 'r') || !win.some(bare)) continue
        const text = win.map((x) => x.t).join('\n')
        const pool = optionPool(text, matcher.trade)
        const hit = pool ? null : find(text)
        const own = win.filter((x) => !bare(x))
        // 무궁한 주얼처럼 거래소가 앞줄에 전용 조건을 둔 것 — 앞줄의 조건을 그대로 쓰고 문구만 잇는다
        const keep = !pool && !hit && own.length === 1 && own[0] === win[0] && matcher.rulesOf(text).length
        if (!pool && !hit && !keep) continue
        out.push(pool ?? (hit ? line(text, hit) : { ...own[0], t: text }))
        ;(pool ? report.pool : report.joined).push(text)
        i += size - 1
        done = true
      }
      if (done) continue
      if (!/[가-힣]/.test(l.t) && l.k !== 'r') {
        const ko = matcher.koreanOf(l.t)
        if (ko) { report.korean.push(`${l.t} → ${ko}`); l.t = ko }
      }
      if (!bare(l)) {
        const family = kind === 'f' ? optionFamily(l, matcher.trade) : null
        if (family) { out.push(family); report.pool.push(l.t); continue }
        // 지팡이 고유의 막기 줄은 지팡이 전용 조건이다(문구가 같은 일반 조건은 매물 0건 — 결백한 순교자 매물 6/6, 게임 데이터의 속성은 9종 모두 staff_block_%)
        if (l.id === 'explicit.stat_1778298516' && /^(Staff|Warstaff)$/.test(entry.c)) { report.fixed.push(`${l.t}: ${l.id} → explicit.stat_1001829678`); l.id = 'explicit.stat_1001829678' }
        const relink = RELINK[entry.n.trim()]?.[l.id]
        if (relink) { report.fixed.push(`${l.t}: ${l.id} → ${relink}`); l.id = relink }
        const hit = l.id && l.k !== 'r' ? find(l.t) : null
        // 지도에는 지도 조건이 붙는다(「경험치 획득 #% 증가(지도)」) — 문구만 보고 장비 조건에 이은 것을 바로잡는다
        if (map && hit && hit.id !== l.id) { report.fixed.push(`${l.t}: ${l.id} → ${hit.id}`); l.id = hit.id }
        // 「(96-120)-(132-160)」의 가운데 줄표를 음수로 읽은 값
        else if (hit && hit.id === l.id && hit.v && l.v && hit.v.join() !== l.v.join()) { report.fixed.push(`${l.t}: ${JSON.stringify(l.v)} → ${JSON.stringify(hit.v)}`); l.v = hit.v }
        for (const p of l.p ?? []) if (bare(p)) { const h = find(p.t); if (h) { Object.assign(p, line(p.t, h)); report.one.push(p.t + ' → ' + h.id + ' ' + matcher.trade.get(h.id)) } }
        out.push(l)
        continue
      }
      const pool = optionPool(l.t, matcher.trade)
      if (pool) { out.push(pool); report.pool.push(l.t); continue }
      const hit = find(l.t)
      if (hit) { out.push(Object.assign(l, line(l.t, hit))); report.one.push(`${l.t} → ${hit.id} ${matcher.trade.get(hit.id)}${hit.v ? ` ${JSON.stringify(hit.v)}` : ''}`); continue }
      out.push(l)
    }
    entry[kind] = out
  }

  // ② 문구가 깨진 줄(「기본 효과의 %에 도달」) — 게임 데이터에서 아직 안 쓴 줄이 서로 하나씩만 닮았을 때
  const lines = () => ['i', 'f', 'm'].flatMap((k) => entry[k] ?? [])
  const used = new Set(lines().flatMap((l) => [l.id, ...(l.alt ?? []), ...(l.p ?? []).map((p) => p.id)]))
  const free = [...new Set(lockTexts)].map((t) => ({ t, hit: matcher.match(t, 'explicit', { map, loose: true }) })).filter((x, i, all) => x.hit && !used.has(x.hit.id) && all.findIndex((o) => o.hit?.id === x.hit.id) === i)
  const loose = (entry.f ?? []).filter((l) => bare(l) && !GRANT.test(l.t))
  for (const l of loose) {
    const near = free.filter((x) => likeness(l.t, x.t) >= 0.7)
    if (near.length !== 1 || loose.filter((o) => likeness(o.t, near[0].t) >= 0.7).length !== 1) continue
    report.lock.push(`${l.t} → ${near[0].t}`)
    Object.assign(l, line(near[0].t, near[0].hit))
    used.add(near[0].hit.id)
  }

  // 그래도 남은 줄 — 「1개」를 여럿 변형으로 적은 것, 수가 빠진 것(「경험치 획득 % 증가」 — 조건만 잇고 값은 비운다)
  for (const l of (entry.f ?? []).filter((x) => bare(x) && !GRANT.test(x.t))) {
    const group = relic ? 'sanctum' : 'explicit'
    const missing = /(^|\s)(?=%|레벨\s)/
    const hit = missing.test(l.t)
      ? { id: matcher.match(l.t.replace(missing, (sp) => sp + '7'), group, { map })?.id }
      : matcher.match(l.t, group, { map, loose: true })
    if (hit?.id) { Object.assign(l, line(l.t, hit)); report.one.push(`${l.t} → ${hit.id} ${matcher.trade.get(hit.id)}`) }
  }

  // ③ poedb 가 스킬 카드로 한 번 더 적은 「N레벨 X 부여」 — 게임 아이템에는 없는 줄이다. 진짜 줄(「장착 시 20레벨 X 발동」)이 있으면 뺀다.
  //    없으면 레벨을 뺀 「X 부여」 조건을 찾는다(「상위 시간의 선구자 소환 부여」 — 매물에도 레벨이 없다)
  if (entry.f) {
    const granted = new Map([...matcher.trade].filter(([id]) => id.startsWith('explicit.effect_')).map(([id, t]) => [t, id]))
    entry.f = entry.f.flatMap((l) => {
      // 레벨이 빠진 옛 줄(질식의 진노 「레벨 동상 스킬 사용 가능」) — 같은 스킬의 「5레벨 동상 부여」가 따로 있다
      const old = bare(l) ? /^레벨 (.+) 스킬 사용 가능$/.exec(l.t) : null
      if (old && entry.f.some((o) => o.id && o.t.endsWith(`레벨 ${old[1]} 부여`))) { report.dropped.push(l.t); return [] }
      const m = bare(l) ? GRANT.exec(l.t) : null
      if (!m) return [l]
      const id = granted.get(`${m[1]} 부여`)
      if (id) { report.one.push(`${l.t} → ${id}`); return [{ ...l, t: `${m[1]} 부여`, id }] }
      const name = squash(GRANT_NAME[m[1]] ?? m[1])
      const real = lines().some((o) => o.id && squash(o.t).includes(name))
        || lockTexts.some((t) => squash(t).includes(name) && used.has(matcher.match(t, 'explicit', { map })?.id))
      if (!real) return [l]
      report.dropped.push(l.t)
      return []
    })
  }
  if (entry.f) entry.f = entry.f.map((l) => {
    const pool = conquerorPool(l, matcher.trade)
    if (pool) report.pool.push(l.t)
    return pool ?? l
  })
  for (const [l, texts] of swaps) {
    l.rf = texts.map((t) => entry.f.findIndex((o) => o.t === t || o.was === t || o.t.split('\n').includes(t))).filter((i) => i >= 0)
    if (!l.rf.length) delete l.rf
  }
  return report
}

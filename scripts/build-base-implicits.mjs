// 베이스별 고정 속성 표 생성 — 속성 목록 창의 「원하는 베이스만」이 쓴다(사용자 요청 2026-12-22).
//
// 실행: node scripts/build-base-implicits.mjs --game poe2 [--stats <경로>] [--items <경로>]
//   거래소 응답은 기본으로 받아온다(scripts/.cache). 게임 데이터 판은 poe-game-data.lock.json 을 따른다.
//
// 게임 데이터의 베이스 고정 속성 문장을 거래소 「고정」 조건 id 와 문구로 잇는다. 거래소 아이템 목록에 없는 베이스는 뺀다.
// 결과: { <부위>: [{ n: 베이스 이름, t: [고정 속성 문장], l: [[조건 id, …], …] }] }
//   l 은 거래소 조건이 있는 문장만, 문장마다 하나. 문구가 같은 조건이 둘이면 둘 다 싣는다 — 어느 쪽이 매물에 붙는지 재지 않았고,
//   쓰는 쪽이 「하나 이상」 그룹이라 둘 다 넣어도 뜻이 같다.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { resolveLockedGameDataRoot } from './poe-game-data-lock.mjs'
import { loadStats } from './build-tier-table.mjs'
import { normalizeTradeText, modTextKeys, polarityFlipped } from '../src/lib/statTextNorm.js'
import { LOCAL_MARK } from '../src/lib/modLineMatch.js'

const here = dirname(fileURLToPath(import.meta.url))
const IMPLICIT_GROUP = '고정'
// 고정 속성으로 베이스를 가를 수 있는 부위 — 거의 모든 베이스에 고정 속성이 있고 한 유형으로 검색하는 곳
const CLASSES = {
  poe2: { Ring: 'jewellery', Amulet: 'jewellery', Belt: 'jewellery', Quiver: 'armour', UtilityFlask: 'flasks' },
  poe1: { Ring: 'jewellery', Amulet: 'jewellery', Belt: 'jewellery', Quiver: 'armour' },
}

// 추가 피해가 「최소」·「최대」 두 줄로 나뉘고 문장이 비어 있는 것(PoE1 철제·강철 반지·화살통).
// 문장 틀은 거래소 조건의 표기 그대로다 — 틀이 틀리면 조건에 이어지지 않아 아래 보고에 나온다.
const SPLIT_DAMAGE = /^(spell_and_attack|attack)_minimum_added_(physical|fire|cold|lightning|chaos)_damage(_with_bow)?$/
const DAMAGE_KR = { physical: '물리', fire: '화염', cold: '냉기', lightning: '번개', chaos: '카오스' }

/**
 * 한 고정 속성 모드의 줄들 → 문장 목록. 문장이 없고 이을 수도 없는 줄은 null.
 * PoE1 은 분당 값(`…_per_minute`)을 나누지 않고 「1초마다」 문장에 넣어 둔다(산호 목걸이 「1초마다 생명력 120~240 재생」 = 실제 2~4) — 60 으로 나눈다.
 * PoE2 문장은 이미 나눈 값이라 문장에 원래 값이 없다.
 * 값이 0인 줄은 아이템에 나오지 않는다(산 송장 살점 부적의 「망령 최대치 0」) — 조건으로 쓰면 아무것도 못 찾으므로 버린다.
 * @param {Array<{stat:string, value?:string, text?:{kr?:string}|null}>} lines
 * @returns {Array<string|null>}
 */
export function implicitTexts(lines) {
  const out = []
  const isMaxOf = (min, max) => !!max && /_minimum_/.test(min?.stat ?? '') && max.stat === min.stat.replace('minimum', 'maximum')
  for (let i = 0; i < lines.length; i++) {
    if (String(lines[i].value) === '0') continue
    let kr = lines[i].text?.kr
    const value = String(lines[i].value ?? '')
    if (kr && value && /_per_minute(?:_%)?$/.test(lines[i].stat ?? '') && kr.includes(value)) {
      kr = kr.replace(value, value.replace(/\d+(?:\.\d+)?/g, (n) => String(Math.round((Number(n) / 60) * 100) / 100)))
    }
    if (kr) {
      out.push(kr)
      if (isMaxOf(lines[i], lines[i + 1]) && !lines[i + 1].text?.kr) i++ // PoE2 는 앞줄 문장에 최대까지 들어 있다
      continue
    }
    const m = SPLIT_DAMAGE.exec(lines[i].stat ?? '')
    const max = lines[i + 1]
    if (!m || !isMaxOf(lines[i], max)) { out.push(null); continue }
    const when = m[1] !== 'attack' ? '주문 및 공격 시' : m[3] ? '활 공격 시' : '공격 시'
    const range = (v) => (/~/.test(v) ? `(${v.replace('~', '-')})` : v)
    out.push(`${when} ${DAMAGE_KR[m[2]]} 피해 ${range(String(lines[i].value))}~${range(String(max.value))} 추가`)
    i++
  }
  return out
}

/** 거래소 「고정」 그룹 → 정규화 문구 → 조건 id 목록. 로컬 표시 「(특정)」은 떼어 같은 문구로 묶는다. */
export function implicitIndex(stats) {
  const index = new Map()
  for (const group of stats.result ?? []) {
    if (group.label !== IMPLICIT_GROUP) continue
    for (const e of group.entries ?? []) {
      const text = normalizeTradeText(e.text)
      const key = text.endsWith(LOCAL_MARK) ? text.slice(0, -LOCAL_MARK.length).trim() : text
      index.set(key, [...(index.get(key) ?? []), e.id])
    }
  }
  return index
}

/**
 * 고정 속성 문장 → 거래소 조건 id 목록. 못 이으면 [], 서로 다른 문구 둘 이상에 붙으면 null(어느 쪽인지 모른다).
 * 게임 데이터는 범위를 「20~30」으로 쓰는데 거래소의 「#~#」는 추가 피해의 최소~최대다 — 두 뜻을 모두 시도한다.
 */
export function implicitIds(text, index) {
  const asRange = text.replace(/([+-]?\d+(?:\.\d+)?)~([+-]?\d+(?:\.\d+)?)/g, '($1-$2)')
  const keysOf = (t) => {
    const slots = (t.match(/\d+(?:\.\d+)?/g) ?? []).length
    const keys = Array.from({ length: slots + 1 }, (_, n) => modTextKeys(t, n)).flat()
    return [...new Set(keys)].filter((k) => index.has(k))
  }
  for (const forms of [[text, asRange], [polarityFlipped(text), polarityFlipped(asRange)]]) {
    const hits = [...new Set(forms.filter(Boolean).flatMap(keysOf))]
    if (hits.length > 1) return null
    if (hits.length) return index.get(hits[0])
  }
  return []
}

/**
 * 한 부위의 베이스 목록. 이름과 조건이 같으면 한 줄로 합치고(값만 다른 판), 이름이 같아도 조건이 다르면 따로 둔다(쌍보석 반지 3종).
 * @returns {{list:Array<{n:string,t:string[],l:string[][]}>, problems:string[]}}
 */
export function basesWithImplicits(bases, index, tradeNames) {
  const seen = new Map()
  const problems = []
  for (const b of bases) {
    const n = b.name?.kr
    if (!n || !tradeNames.has(n)) continue
    // 더 나오지 않는 옛 판 — 지금 판과 이름이 같아(PoE1 넓은 촉 화살통 등) 고르면 지금 판이 빠진다
    // Descent 는 이벤트 시작 장비 판(톱니 화살통)이라 매물이 없다
    if (b.tags?.includes('trade_market_legacy_item') || b.implicits?.some((m) => /Descent$/.test(m.modId ?? ''))) continue
    const texts = (b.implicits ?? []).flatMap((m) => implicitTexts(m.lines ?? []))
    if (texts.includes(null)) problems.push(`${n}: 문장이 빈 고정 속성`)
    const t = texts.filter(Boolean)
    const l = []
    for (const text of t) {
      const ids = implicitIds(text, index)
      if (ids?.length) l.push(ids)
      else problems.push(`${n}: ${ids ? '거래소 조건 없음' : '조건이 둘 이상으로 갈림'} — ${text}`)
    }
    const key = JSON.stringify([n, l])
    const old = seen.get(key)
    if (!old) seen.set(key, { n, t, l })
    else old.t = old.t.map((x, i) => (t[i] && !x.split(' 또는 ').includes(t[i]) ? `${x} 또는 ${t[i]}` : x))
  }
  return { list: [...seen.values()], problems }
}

async function loadItems(game, path) {
  if (path) return JSON.parse(readFileSync(path, 'utf8'))
  const cache = join(here, '.cache', `${game}-items.json`)
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'))
  const url = `https://poe.kakaogames.com/api/${game === 'poe2' ? 'trade2' : 'trade'}/data/items`
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`거래소 아이템 목록을 받지 못했습니다: ${res.status} ${url}`)
  const json = await res.json()
  mkdirSync(dirname(cache), { recursive: true })
  writeFileSync(cache, JSON.stringify(json), 'utf8')
  return json
}

async function main() {
  const argv = process.argv.slice(2)
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null }
  const game = arg('--game') ?? 'poe2'
  if (!CLASSES[game]) throw new Error(`모르는 게임: ${game}`)
  const root = resolveLockedGameDataRoot({ startDir: join(here, '..') })
  const index = implicitIndex(await loadStats(game, arg('--stats')))
  const items = await loadItems(game, arg('--items'))
  const tradeNames = new Set((items.result ?? []).flatMap((g) => g.entries ?? []).filter((e) => !e.name).map((e) => e.type))
  const out = {}
  for (const [cls, dir] of Object.entries(CLASSES[game])) {
    const bases = JSON.parse(readFileSync(join(root, game, 'json', dir, cls, `${cls}_base_types.json`), 'utf8'))
    const { list, problems } = basesWithImplicits(bases, index, tradeNames)
    const usable = list.filter((b) => b.l.length).length
    console.log(`${game} ${cls}: ${list.length}칸 · 고를 수 있는 것 ${usable}`)
    for (const p of problems) console.log(`    ${p}`)
    if (usable < list.length / 2) throw new Error(`${cls}: 절반도 잇지 못했습니다 — 거래소 문구나 데이터 형식을 확인하세요. 표를 쓰지 않았습니다.`)
    out[cls] = list
  }
  const path = join(here, '..', 'src', 'lib', `baseImplicits.${game}.json`)
  writeFileSync(path, JSON.stringify(out), 'utf8')
  console.log(`→ ${path}`)
}

if (process.argv[1]?.endsWith('build-base-implicits.mjs')) main().catch((err) => { console.error(err.message); process.exit(1) })

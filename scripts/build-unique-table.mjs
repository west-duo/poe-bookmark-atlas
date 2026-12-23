// 고유 아이템 속성 표 생성 — 고유 아이템마다 붙는 속성(고정·기본·바알 함양)과 거래소 조건 id 를 잇는다.
//
// 실행: node scripts/build-unique-table.mjs [--game poe2|poe1] [--fetch-pages] [--list <html>] [--stats <json>] [--items <json>] [--min-match 85]
//   PoE2 --extend <기존 표>는 거래소에 남아 있는 기존 항목과 무작위 풀을 보존하면서 신규 고유를 추가한다.
//   PoE1 --extend <기존 표>는 목록 HTML 없이도 돈다 — 기존 고유는 그대로 두고 목록이 싣지 않는 고유(타뷸라 라사·기본 주얼 등)만 더한다.
//   PoE1 은 같은 저자의 poedb.tw(kr) 목록을 읽는다(사용자 결정 2026-11-16) — 카드 마크업이 poe2db 와 같다. 캐시 scripts/.cache/poedb/
//
// 왜 poe2db 인가: 게임 파일(GGPK)에는 고유 전용 속성의 정의(문구·범위)는 있지만 **어느 고유에 붙는지 잇는 정보가 없다**
// (2026-09-23 전수 확인 — Mods 를 가리키는 PoE2 표 68개·컬럼 103개, 스키마 밖 표 15개, Mods 행 폭 693바이트 일치,
// 고유별 태그 없음). poe2db 고유 목록 페이지는 그 묶음을 고유 445개 + 바알 함양 고유 48개 분량으로 보여 준다.
//
// 사용 범위(사용자 결정 2026-09-23): **개발 단계에서만** 쓴다. 목록 페이지는 사용자가 브라우저로 저장한 HTML 을 읽는다
// (기본 경로 scripts/.cache/poe2db/ — git 제외). 산출물에는 게임 문구와 거래소 조건 id 만 싣는다. 확장은 poe2db 에 요청하지 않는다.
// 무작위 풀(우물의 심장 「속성 부여 /73」)은 고유 **개별 페이지**에만 있다 — `--fetch-pages` 로 없는 페이지만 천천히 받아
// scripts/.cache/poe2db/pages/ 에 둔다(사용자 결정 2026-09-25 전수 점검). 새 고유는 화면에서 거래소 매물로 보충한다.
//
// 산출물 src/lib/uniqueMods.poe2.json
//   { u: [{ n: 이름, b: 베이스, c: modifiers 파일명|null, x?: 1(타락 고유), i?: [줄], f?: [줄], m?: [줄], mf?: [줄] }] }
//   i = 기본 속성(거래소 「고정」) · f = 고정 속성(「비고정」) · m = 바알 함양 속성(「비고정」 + 기타 필터 mutated)
//   mf = 함양 카드에 적힌 고정 속성 — **f 와 다를 때만** 싣는다(48개 중 17개). 함양 매물의 고정 속성은 f 가 아니라
//        mf 쪽일 수 있다(어느 쪽이 맞는지는 매물로 확인 전). 소비처는 함양 줄을 고를 때 f ∪ m 으로 합치지 말 것.
//   줄 = { t: 문구, id?: 거래소 조건 id, alt?: [후보 id — 문구가 같은 조건이 둘 이상], v?: [[최소,최대], …] 값 자리별,
//          k?: 'r'(무작위 풀 자리표시), p?: [{t, id?, alt?, all?, v?}] 무작위 풀(개별 페이지 표, 없으면 거래소 문구 규칙 —
//          all = 두 줄짜리 속성의 조건 둘), r?: 무작위로 붙는 개수 }
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { classFromBaseName } from '../src/lib/itemClass.js'
import { loadStats } from './build-tier-table.mjs'
import { implicitTexts } from './build-base-implicits.mjs'
import { lineCondition, tradeIndexes, valuesByKey, flipped, fixedTemplatesOf } from '../src/lib/modLineMatch.js'
import { normalizeTradeText } from '../src/lib/statTextNorm.js'
import { DATA_LOCK, resolveLockedGameDataRoot } from './poe-game-data-lock.mjs'
import { createRuleMatcher, decodeRules, fillFromRules } from './unique-rule-ids.mjs'
// 테스트가 이 파일에서 가져가던 이름 — 정본은 src/lib/modLineMatch.js
export { matchLine, valuesByKey, tradeIndexes } from '../src/lib/modLineMatch.js'

const here = dirname(fileURLToPath(import.meta.url))
const CACHE = join(here, '.cache')
const EXPLICIT_GROUP = '비고정'
const IMPLICIT_GROUP = '고정'
const SKILL_GROUP = '스킬'
const DESECRATED_GROUP = '훼손된'
const CULTIVATED_HEAD = '<h5 class="card-header">Cultivated Uniques'
// PoE1 「삿된」(Foulborn) 고유 — 거래소 기타 필터 「삿된 아이템」(misc_filters.mutated, PoE2 바알 함양과 같은 id).
// poedb 는 카드 하나가 (바뀌는 고정 속성 하나 → 삿된 속성 하나) 짝이다 — 같은 고유가 카드 여러 장(최대 4)으로 나온다.
const FOULBORN_HEAD = '<h5 class="card-header">Foulborn 고유 아이템'

// 게임별 출처 — 사이트(목록·개별 페이지)와 거래소 경로
const SITE = { poe2: { dir: 'poe2db', host: 'https://poe2db.tw' }, poe1: { dir: 'poedb', host: 'https://poedb.tw' } }
const BASE_MAP_FILE = { poe2: 'pobBaseMap.json', poe1: 'pobBaseMap.poe1.json' }

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' }

/** 「감소 (50-40)%」처럼 큰 수가 앞에 온 범위를 작은 수부터로 — 화면 문구가 늘 「최소-최대」가 되게. */
export const ascendingRanges = (t) => t.replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (all, a, b) => (Number(a) > Number(b) ? `(${b}-${a})` : all))

/**
 * 속성 칸 하나의 HTML → 줄 목록. 범위의 대시(`<span class="ndash">—</span>`)는 게임 데이터와 같은 `-` 로 바꾼다
 * (statTextNorm 이 `(30-35)` 모양을 값 자리로 읽는다).
 */
export function htmlLines(inner) {
  return String(inner)
    .replace(/<span class="ndash">[^<]*<\/span>/g, '-')
    .split(/<br\s*\/?>/i)
    // poe2db 가 풀지 못한 키워드 표기 `[HitDamage|명중]` → 게임 문구 「명중」
    .map((s) => s.replace(/<[^>]+>/g, '').replace(/\[[^\]|]+\|([^\]]+)\]/g, '$1').replace(/&[#\w]+;/g, (e) => ENTITIES[e] ?? e).replace(/\s+/g, ' ').trim())
    // 여는 괄호·구분자를 잃은 키워드 「Block막아낼]」(천공의 죔쇠) → 「막아낼」
    .map((s) => ascendingRanges(s.replace(/(^|\s)[A-Za-z]+([가-힣]+)\]/g, '$1$2')))
    .filter(Boolean)
}

/**
 * 저장한 고유 목록 페이지 → 고유 카드와 바알 함양(PoE2)·삿된(PoE1) 줄.
 * @returns {{ cards: Array<{name:string, base:string, corrupted:boolean, implicit:string[][], explicit:string[][]}>,
 *            mutated: Map<string,{explicit:string[][], mutated:string[][], partial?:boolean}> }}
 *   속성은 칸(div) 단위의 줄 묶음이다 — 한 칸이 여러 줄이면 한 속성이 줄바꿈된 것일 수도, 속성 둘일 수도 있다.
 *   함양 카드의 고정 속성은 본 목록과 다를 수 있어(48개 중 17개 — 영혼의 외투 「정신력 +75」 대신 「토템 생명력 감소」)
 *   따로 돌려준다. 어느 쪽이 실제 함양 매물과 맞는지는 매물로 확인할 일이다.
 *   PoE1 삿된 카드의 고정 속성은 **그 카드에서 바뀌는 속성 하나**뿐이라 전체 목록이 아니다 — `partial` 로 알린다(mf 로 싣지 않는다).
 */
export function parseUniquePage(html) {
  // 변이 고유 구역 — PoE2 는 페이지 끝까지, PoE1 은 다음 탭(`tab-pane`) 앞까지다(뒤에 커뮤니티 위키 탭이 붙는다)
  const foul = html.indexOf(FOULBORN_HEAD)
  const cut = foul >= 0 ? foul : html.indexOf(CULTIVATED_HEAD)
  const nextTab = foul >= 0 ? html.indexOf('class="tab-pane', foul) : -1
  const secEnd = nextTab >= 0 ? nextTab : html.length
  const main = cut >= 0 ? html.slice(0, cut) + html.slice(secEnd) : html
  const cards = []
  const cardRe = /<span class="uniqueName">([^<]+)<\/span>\s*<span class="uniqueTypeLine">([^<]+)<\/span><\/a>([\s\S]*?)(?=<div class="col">|$)/g
  // 설명문 칸(poedb PoE1: `<span class="item_description">("최근"은 지난 4초 동안을 의미합니다)</span>`)은 속성이 아니라 뺀다 —
  // PoE1 목록에서 못 이은 줄 1,233개 중 대부분이 이것이었다(2026-11-16). poe2db 목록에는 이 표시가 없다.
  const isNote = (inner) => inner.trimStart().startsWith('<span class="item_description">')
  const blocks = (body, cls) => [...body.matchAll(new RegExp(`<div class="${cls}">([\\s\\S]*?)</div>`, 'g'))]
    .filter((m) => !isNote(m[1]))
    .map((m) => htmlLines(m[1]))
  for (const m of main.matchAll(cardRe)) {
    cards.push({ name: m[1].trim(), base: m[2].trim(), corrupted: m[3].includes('<div class="corrupted">'), implicit: blocks(m[3], 'implicitMod'), explicit: blocks(m[3], 'explicitMod') })
  }
  const mutated = new Map()
  if (cut >= 0) {
    const sec = html.slice(cut, secEnd)
    for (const m of sec.matchAll(/<a class="UniqueItems UniqueItem"[^>]*>([^<]+)<\/a>([\s\S]*?)(?=<div class="col">|$)/g)) {
      const name = m[1].trim()
      if (foul < 0) {
        mutated.set(name, {
          explicit: blocks(m[2], 'explicitMod'),
          mutated: [...m[2].matchAll(/<div class="poe2 mutatedMod"><div>([\s\S]*?)<\/div><\/div>/g)].map((x) => htmlLines(x[1])),
        })
        continue
      }
      // PoE1: `<span class="mutatedMod"><div>문구</div><div><span class="item_description">(설명)</span></div></span> <i …>`.
      // poedb 가 「Not in game」 으로 표시한 카드는 게임에 없는 속성이라 뺀다(373장 중 9장).
      if (m[2].includes('data-bs-title="Not in game"')) continue
      // replaces[k] — 삿된 속성 k 가 대신하는 고정 속성(그 카드의 explicitMod 칸들). 같은 속성이 여러 카드에 나오면 합친다.
      const cur = mutated.get(name) ?? { explicit: [], mutated: [], replaces: [], partial: true }
      const replaced = blocks(m[2], 'explicitMod')
      for (const part of m[2].split('<span class="mutatedMod">').slice(1)) {
        const body = part.split('<i data-hover=')[0]
        const mod = [...body.matchAll(/<div>([\s\S]*?)<\/div>/g)].filter((x) => !isNote(x[1])).flatMap((x) => htmlLines(x[1]))
        if (!mod.length) continue
        let k = cur.mutated.findIndex((x) => x.join('\n') === mod.join('\n'))
        if (k < 0) { k = cur.mutated.push(mod) - 1; cur.replaces.push([]) }
        for (const b of replaced) if (!cur.replaces[k].some((x) => x.join('\n') === b.join('\n'))) cur.replaces[k].push(b)
      }
      mutated.set(name, cur)
    }
  }
  return { cards, mutated }
}

// 화면에 보이지 않는 줄 — poe2db 가 내부 스탯을 그대로 적은 것(`visual use power charges … [1]`, `Has 5 Augment Sockets (Hidden)`)
// poedb(PoE1) 충신의 가죽·군주의 가죽의 `[Six Linked]` 는 속성이 아니라 홈 연결 표시다 — 무작위 자리로 잡히면 개별 페이지의
// 키스톤 풀을 가로챈다(2026-11-17)
const HIDDEN = /^[a-z]|\(Hidden\)$|\[\d+\]$|^\[Six Linked\]$/
// 무작위 풀 자리표시 — `[3 Random Socket Modifiers]`, 줄 중간의 `[Random Curse]`, `Random 1 Keystone Passive Skill [1,33]`,
// 마법사의 피의 `Mage's Legacy의 유산`(poe2db 가 무작위 유산 이름을 풀지 못한 자리),
// 통과의례의 `… [Azmeri Spirit] …`(영문 대괄호 자리 — 개별 페이지 표에 혼백 10가지)
// 살점 도가니의 `(20-10)% less [random stat]`(소문자 — 개별 페이지 표에 ○○ 감폭 6가지)
const RANDOM_SLOT = /^\[[^\]]+\]$|\[Random [^\]]*\]|^Random \d|^Mage'?s Legacy의 유산$|\[[A-Z][A-Za-z' ]+\]|^할당 Passive Skill$|^모든 Specific Skill |\[random stat\]|^Grants .+ random \w+ Affinity$/

/**
 * 무작위 자리 → 거래소 조건 풀 — **개별 페이지에 「속성 부여」 표가 없을 때만** 쓰는 대체 규칙. 거래소 능력치 목록에서 문구로
 * 가려낼 수 있는 것만 싣는다(마법사의 피는 페이지에 표 대신 「Ref」 만 있다 — 선택형 조건 `explicit.stat_264262054|1~14`).
 * 모리오르 인빅투스는 페이지 표(10개, 범위 포함)가 이 규칙(14개 — 다른 고유의 「채운 홈 하나당」까지)보다 정확해 표가 이긴다.
 * 둘 다 못 정하는 자리는 고를 수 없게 둔다.
 *   title — 풀 제목. 자리표시 문구가 영문·깨진 표기라 게임 문구(거래소 문구)에서 온 이름을 쓴다(전역 §30).
 */
const RANDOM_POOLS = [
  { slot: /^\[(\d+) Random Socket Modifiers\]$/, title: '채운 홈 하나당 속성', entry: (e) => e.id.startsWith('explicit.') && e.text.startsWith('채운 홈 하나당 ') },
  { slot: /^Mage'?s Legacy의 유산$/, title: '마법사의 유산', entry: (e) => /^explicit\.stat_264262054\|\d+$/.test(e.id) },
  // 창백한 군주의 요구 — 「Grants a random Lesser Affinity」. 거래소는 「Lesser ○○ Affinity 부여」 선택형 조건(이름은 게임도 영문)
  { slot: /random Lesser Affinity$/, title: 'Lesser Affinity', entry: (e) => /^explicit\.stat_1867001943\|\d+$/.test(e.id) },
  { slot: /random Moderate Affinity$/, title: 'Moderate Affinity', entry: (e) => /^explicit\.stat_3850797892\|\d+$/.test(e.id) },
  { slot: /random Greater Affinity$/, title: 'Greater Affinity', entry: (e) => /^explicit\.stat_2541588780\|\d+$/.test(e.id) },
  // 과대망상 — 「할당 Passive Skill」 3줄(poe2db 가 무작위 패시브 이름을 풀지 못한 자리). 거래소는 「할당 ○○」 선택형 조건
  { slot: /^할당 Passive Skill$/, title: '할당하는 패시브 스킬', entry: (e) => /^explicit\.stat_2954116742\|\d+$/.test(e.id) },
  // 믿음의 분광기 — 「모든 Specific Skill 스킬 레벨 +(1-3)」. 거래소는 「모든 ○○ 스킬 레벨 +#」 선택형 조건(값 = 레벨)
  // 앗지리의 위풍 — 「… as though it was also a [Random socketable equipment type]」. 거래소는 부위별 조건 넷(투구·장화·장갑·방패)
  { slot: /\[Random socketable equipment type\]/, title: '영혼 핵 보너스 부위', entry: (e) => e.id.startsWith('explicit.') && /^이 아이템은 \S+인 것처럼 장착된 영혼 핵의 보너스를 받음$/.test(e.text) },
  { slot: /^모든 Specific Skill 스킬 레벨 \+\((\d+)-(\d+)\)$/, title: '스킬 레벨', entry: (e) => /^explicit\.stat_448592698\|\d+$/.test(e.id), valued: true },
]

// 자리표시 → 풀 제목(우리 화면 말). 「훼손된」은 거래소 그룹 이름(게임 표기) 그대로.
const SLOT_TITLES = [
  [/Desecrated prefix/i, '훼손된 접두어'],
  [/Desecrated suffix/i, '훼손된 접미어'],
  [/Socket Modifiers/i, '채운 홈 하나당 속성'],
  [/Keystone/i, '핵심노드'], // 게임 표기 「할당된 핵심노드 1개당 …」
]
/**
 * 풀 줄의 영문 패시브 이름 → 게임 한국어 표기(전역 §30). 거래소 선택형 조건 중 번역되지 않은 것이 있다
 * (살점 도가니 키스톤 `explicit.stat_3831171903|n` —카카오 거래소도 「Blood Magic」). 조건 id 는 그대로라 검색은 같다.
 * 사전에 없는 이름은 영문 그대로 둔다. 대소문자만 다른 표기(「Dance With Death」)도 같은 이름으로 본다.
 * @param {Array<{f?:object[],m?:object[],mf?:object[]}>} u @param {Map<string,string>} names 소문자 영문 → 한국어
 */
export function koreanizePoolNames(u, names) {
  let n = 0
  for (const e of u) for (const k of ['i', 'f', 'm', 'mf']) for (const l of e[k] ?? []) for (const q of l.p ?? []) {
    const ko = /^[A-Za-z' -]+$/.test(q.t) ? names.get(q.t.toLowerCase()) : null
    if (ko) { q.t = ko; n++ }
  }
  return n
}

/**
 * 패시브 이름 표(소문자 영문 → 한국어) — lock 이 고정한 poe-game-data 판의 `poe2/passives.json`(GGPK 패시브 트리, 판
 * v2026.10.14 부터). 옛 번역 사전(poe-kr-en-dictionary)의 패시브 트리 사전을 읽던 자리다 — 사전 저장소 은퇴(2026-10-19).
 * 그 사전과 판이 함께 가진 이름 1,606개 중 16개가 판 표기와 달랐다(사전이 틀림 — Defensive Stance 「공격 태세」 → 「방어 태세」),
 * 사전에만 있는 2,026개는 지금 트리에 없는 이름이다.
 * 같은 영문의 노드가 여럿이면 처음 것을 쓴다.
 * 판 체크아웃을 못 찾거나(판이 lock 과 다름 포함) 파일이 없으면 **멈춘다** — 다른 빌드 스크립트와 같다. 예전에는 빈 맵으로 넘어갔는데,
 * 매물 관찰의 키스톤 대조(`observedId`)가 이 이름에 기대게 된 뒤(2026-11-16)로는 빈 맵이면 살점 도가니 풀이 조용히 빈다(독립 검토).
 */
/** lock 판 게임 사전(`<game>/dict/stats.json`, 한국어 → 영문)의 `#` 형태 문구 — 없으면 멈춘다(조용히 규칙이 꺼지지 않게). */
function statDictTemplates(game) {
  const f = join(resolveLockedGameDataRoot({ startDir: here }), game, 'dict', 'stats.json')
  if (!existsSync(f)) throw new Error(`스탯 사전: lock 판 ${DATA_LOCK.snapshot} 에 ${game}/dict/stats.json 이 없습니다 (${f})`)
  return fixedTemplatesOf(Object.keys(JSON.parse(readFileSync(f, 'utf8'))))
}

/** 목록 카드의 본 속성 줄 가운데 매물과 다른 것 — 이름 → [목록 문구, 바꿀 문구(없으면 뺀다)]. 2026-12-23 매물로 확인. */
const CARD_FIXES = {
  // 목록이 무작위 스킬 자리를 「모든 스킬 레벨」로 적어, 이 주얼에 없는 고정 조건에 이어졌다
  '믿음의 분광기': [[/^모든 스킬 레벨 \+\((\d+)-(\d+)\)$/, '모든 Specific Skill 스킬 레벨 +($1-$2)']],
  // 매물에는 없는 줄 — 고르면 결과가 0건이 된다
  '대지결속': [[/^치명타 명중 시 낙뢰 스킬 발동$/, null]],
  '시신걸음': [[/^스킬 부여: 부패$/, null]],
  '이그니페리스': [[/^Every 4 seconds, /, null]],
  // PoE1 개별 페이지 — 홈 이야기뿐이라 고를 속성이 없다
  '타뷸라 라사': [[/^\[(?:Six Linked|Sockets are White)\]$/, null]],
  // 변형 가운데 하나(또는 전부)가 고정처럼 적혀 있다 — 가능한 속성은 PAGE_IS_POOL 표가 싣는다
  '페란두스 맹약': [[/^반경 내 패시브 스킬이 추가로 /, null]],
  '권력과 영향력': [[/^(?:반경 내 민첩이 40 이상이면 |쌍수 타격)/, null]],
  '빼앗긴 것': [[/^4 random Charm modifiers$/, null]],
  // 페이지가 앞의 0 을 빼고 적는다 — 매물은 「0~3」
  '하이리의 소멸': [[/^지능 10당 공격 시 번개 피해 ~(\d+) 추가$/, '지능 10당 공격 시 번개 피해 0~$1 추가']],
}
export function fixCard(name, blocks) {
  const fixes = CARD_FIXES[name]
  if (!fixes) return blocks
  return blocks.map((block) => block.flatMap((t) => {
    const hit = fixes.find(([re]) => re.test(t))
    return !hit ? [t] : hit[1] === null ? [] : [t.replace(hit[0], hit[1])]
  })).filter((b) => b.length)
}
/** 개별 페이지 표가 그 고유의 무작위 속성 전부인 것 — 매물 10개의 무작위 줄 47개가 모두 표에 있었다(2026-12-23).
 * PoE1 셋은 매물 10개씩 대조 — 권력과 영향력은 9개가 바뀌기 전 속성(3.11 이전)이라 그 줄은 「매물에서 본 속성」으로 함께 싣는다. */
const PAGE_IS_POOL = new Set(['쿨레막의 손아귀', '페란두스 맹약', '권력과 영향력', '빼앗긴 것'])
const pagePoolLine = (page, ctx) => ({ t: '무작위 속성', k: 'r', p: mergeTiers(poolRows(page, ctx)) })

/** 풀에서 조건이 같은 줄(티어만 다름 — 빼앗긴 것 「(10-19)%」·「(20-30)%」)을 하나로. 문구와 값은 전체의 최소~최대. */
export function mergeTiers(rows) {
  const NUM = /(\(-?\d+(?:\.\d+)?--?\d+(?:\.\d+)?\)|\d+(?:\.\d+)?)/
  const ends = (s) => /^\(?(-?[\d.]+)(?:-(-?[\d.]+))?\)?$/.exec(s).slice(1).filter((x) => x !== undefined).map(Number)
  const out = new Map()
  for (const r of rows) {
    const key = r.id ?? r.alt?.join('+') ?? r.all?.join('+') ?? r.t.replace(new RegExp(NUM, 'g'), '#')
    const cur = out.get(key)
    if (!cur) { out.set(key, { ...r }); continue }
    const a = cur.t.split(NUM), b = r.t.split(NUM)
    // 수 자리 말고 다른 곳이 다르면 같은 속성의 티어가 아니다 — 따로 둔다
    if (a.length !== b.length || a.some((x, i) => i % 2 === 0 && x !== b[i])) { out.set(`${key}\u0000${r.t}`, { ...r }); continue }
    cur.t = a.map((x, i) => {
      if (i % 2 === 0 || x === b[i]) return x
      const n = [x, b[i]].flatMap(ends)
      return `(${Math.min(...n)}-${Math.max(...n)})`
    }).join('')
    if (cur.v && r.v?.length === cur.v.length) cur.v = cur.v.map((s, i) => [Math.min(...s, ...r.v[i]), Math.max(...s, ...r.v[i])])
  }
  return [...out.values()]
}

/**
 * 고유 카드의 기본 속성에서 같은 문구인데 값만 낡은 줄을 베이스 값으로. 목록은 베이스가 둘인 고유의 둘째 베이스 값을
 * 갱신하지 않는다(심야의 끈 생가죽 허리띠 20-30% ↔ 베이스 30-40%). 서판의 「잔여 사용 횟수」는 고유가 따로 정하므로 둔다.
 */
export function freshImplicits(card, baseBlocks) {
  const shape = (t) => t.replace(/-?\d+(?:\.\d+)?/g, '#').replace(/\(#-#\)/g, '#')
  const byShape = new Map((baseBlocks ?? []).map((b) => [shape(b.join('\n')), b]))
  return card.map((b) => {
    const t = b.join('\n')
    return t.includes('잔여 사용 횟수') ? b : byShape.get(shape(t)) ?? b
  })
}

/** 게임 데이터 속성 묶음(`{modId, lines}`) → 문장 묶음. 범위의 ~ 만 `(최소-최대)` 로 바꾼다. */
export function modBlocks(mods) {
  return (mods ?? []).flatMap((m) => {
    // 「최소~최대」 짝(추가 피해)의 ~ 는 범위가 아니다
    const pair = (m.lines ?? []).some((l) => /(?:^|_)minimum_/.test(l.stat ?? ''))
    return implicitTexts(m.lines ?? []).filter(Boolean)
      .map((t) => (pair ? t : t.replace(/(-?\d+(?:\.\d+)?)~(-?\d+(?:\.\d+)?)/g, '($1-$2)')).split('\n'))
  })
}

/** 고유의 영문 이름 → poedb 개별 페이지 주소 조각(`Demigod's Touch` → `Demigods_Touch`). */
export const slugOfName = (en) => encodeURIComponent(String(en).replace(/['’,]/g, '').trim().replace(/\s+/g, '_'))

/**
 * 목록 페이지가 싣지 않는 고유 — 거래소 고유 목록에는 있는데 카드도 기존 표도 없는 것. 지금 베이스마다 하나, 유산뿐인 이름은 그 유산 하나.
 * 이름은 이미 있는데 지금 베이스만 빠진 것(집중 전투 — 주얼 세 종)도 고른다. 옛 베이스만 빠진 것은 고르지 않는다.
 * 지도(속성이 지역에 붙는다)와 화폐로 분류된 고유 조각은 뺀다. 거래소 이름 끝의 공백(「들불 체관 」)은 같은 이름으로 본다.
 * @param {Array<{n:string, b:string}>} known 이미 있는 고유
 * @returns {Array<{name:string, base:string, legacy?:true}>}
 */
export function missingUniques(items, known) {
  const names = new Set(known.map((e) => e.n.trim()))
  const pairs = new Set(known.map((e) => `${e.n.trim()}\u0000${e.b}`))
  const found = []
  for (const g of items.result ?? []) {
    if (g.id === 'map' || g.id === 'currency') continue
    for (const e of g.entries ?? []) if (e.flags?.unique && e.name) found.push({ name: e.name, base: e.type, legacy: !!e.disc })
  }
  const out = []
  for (const e of found) {
    const name = e.name.trim()
    if (pairs.has(`${name}\u0000${e.base}`)) continue
    if (e.legacy && (names.has(name) || found.some((o) => !o.legacy && o.name.trim() === name))) continue
    if (e.legacy) names.add(name) // 유산이 둘이면 앞의 하나
    pairs.add(`${name}\u0000${e.base}`)
    out.push({ name: e.name, base: e.base, ...(e.legacy ? { legacy: true } : {}) })
  }
  return out
}

/**
 * 기존 PoE1 항목의 이름·베이스를 지금 거래소 표기로 — 검색칸은 글자가 똑같아야 들어간다.
 * 거래소가 지도 베이스에서 등급을 뺐고(「지도 (1등급)」 → 「지도」), 「들불 체관 」은 이름 끝에 공백이 있다(2026-12-23).
 * 지금 표기를 못 찾으면 그대로 돌려준다.
 */
export function tradeNamed(entry, items) {
  const same = (items.result ?? []).flatMap((g) => g.entries ?? []).filter((e) => e.flags?.unique && e.name?.trim() === entry.n.trim())
  if (same.some((e) => e.name === entry.n && e.type === entry.b)) return entry
  const hit = same.find((e) => e.type === entry.b) ?? same.find((e) => entry.b.replace(/ \(\d+등급\)$/, '') === e.type)
  return hit ? { ...entry, n: hit.name, b: hit.type } : entry
}

/**
 * 베이스 이름 → 고정 속성 문장 묶음(lock 판 `<game>/json/**`). 고유는 베이스의 고정 속성을 그대로 갖는다
 * (2026-12-23 매물 329건 대조 — PoE2 1.0 이 베이스를 바꾼 고유 20종 모두 이 값과 같았다. 같은 판의 고유 파일은 네뷸록이 틀렸다).
 * 같은 이름의 베이스가 여럿이고 속성이 다르면(PoE1 쌍보석 반지) 어느 것인지 모르므로 뺀다.
 */
export function baseImplicitBlocks(bases) {
  const out = new Map()
  for (const b of bases) {
    const name = b?.name?.kr
    if (!name || !('implicits' in b) || b.tags?.includes('trade_market_legacy_item')) continue
    const blocks = modBlocks(b.implicits)
    const cur = out.get(name)
    if (cur === undefined) out.set(name, blocks)
    else if (JSON.stringify(cur) !== JSON.stringify(blocks)) out.set(name, null)
  }
  for (const [k, v] of out) if (!v) out.delete(k)
  return out
}

function loadBases(game) {
  const list = []
  const visit = (v) => {
    if (Array.isArray(v)) return v.forEach(visit)
    if (!v || typeof v !== 'object') return
    if (v.name?.kr) list.push(v)
    else Object.values(v).forEach(visit)
  }
  const dir = join(resolveLockedGameDataRoot({ startDir: here }), game, 'json')
  for (const f of readdirSync(dir, { recursive: true })) if (String(f).endsWith('_base_types.json')) visit(JSON.parse(readFileSync(join(dir, String(f)), 'utf8')))
  if (!list.length) throw new Error(`베이스 데이터가 비었습니다: ${dir}`)
  return list
}

function passiveNames(game = 'poe2') {
  const root = resolveLockedGameDataRoot({ startDir: here })
  const f = join(root, game, 'passives.json')
  if (!existsSync(f)) {
    throw new Error(`패시브 이름: lock 판 ${DATA_LOCK.snapshot} 에 ${game}/passives.json 이 없습니다 (${f})`)
  }
  const names = new Map()
  for (const row of JSON.parse(readFileSync(f, 'utf8')).passives ?? []) {
    const en = row?.name?.en?.trim()
    const ko = row?.name?.kr?.trim()
    if (en && ko && !names.has(en.toLowerCase())) names.set(en.toLowerCase(), ko)
  }
  return names
}

const slotTitle = (text) => {
  // 충전 자리(선도자의 상징) — 「권능 충전 속성」, 종류가 섞이면 「충전 속성」
  const charges = new Set([...String(text).matchAll(/\b(Power|Frenzy|Endurance) Charge/gi)].map((m) => m[1].toLowerCase()))
  if (charges.size) return charges.size === 1 ? `${CHARGE_KO[[...charges][0]]} 속성` : '충전 속성'
  return SLOT_TITLES.find(([re]) => re.test(text))?.[1] ?? '무작위 속성'
}
const slotSide = (text) => (/prefix/i.test(text) ? 'p' : /suffix/i.test(text) ? 's' : null)

/**
 * 풀 문구 하나 → 거래소 조건. 훼손 자리는 「훼손된」 그룹**만**, 아니면 비고정 그룹**만** 본다 — 다른 그룹으로 넘어가면
 * 매물의 줄과 조건 그룹이 어긋나 결과가 비거나 엉뚱해진다(독립 검토 2026-09-25: 우물의 심장 「처치 시 마나의 (1-2)% 회복」이
 * 비고정 조건으로 이어졌다). 거래소는 주얼 조건에 「(주얼)」을 붙이므로 못 찾으면 한 번 더 본다. 스킬 부여는 「스킬」 그룹.
 */
function poolCondition(t, { desecrated, indexes, explicitIndex, pool }) {
  const index = desecrated ? indexes?.[DESECRATED_GROUP] : explicitIndex
  if (index) {
    for (const text of [t, `${t}(주얼)`]) {
      const { ids, v } = tradeCondition(text, index, desecrated ? null : pool)
      if (ids.length) return { ids, v }
    }
  }
  const skill = skillLine(t, indexes?.[SKILL_GROUP])
  return skill ? { ids: skill.alt ?? [skill.id], v: skill.v ?? null } : { ids: [], v: null }
}

/** 페이지 표의 줄들 → 풀 줄 `{t, id?|alt?|all?, v?}`. 두 줄짜리 속성은 줄마다 조건 하나일 때만 둘 다(`all`, 값 없음). */
function poolRows(rows, ctx) {
  return rows.map((r) => {
    const line = { t: r.t }
    const whole = poolCondition(r.t, ctx)
    if (r.t.includes('\n') && !whole.ids.length) {
      const parts = r.t.split('\n').map((t) => poolCondition(t, ctx))
      if (parts.every((p) => p.ids.length === 1)) line.all = parts.map((p) => p.ids[0])
      return line
    }
    if (whole.ids.length === 1) line.id = whole.ids[0]
    else if (whole.ids.length > 1) line.alt = whole.ids
    if (whole.v) line.v = whole.v
    return line
  })
}

/**
 * 무작위 자리에 쓰이지 않은 페이지 표 → 고유 항목에 반영.
 * - 표의 줄이 **여러 줄짜리 순열 변형**이고 모든 줄이 고정 속성에 이어지면(태양분열자 — 화염·냉기·번개 스킬 레벨
 *   +1/+2/+3 의 순열 6가지) 고정 줄의 값 범위를 변형 전체의 최소~최대로 넓힌다. 목록 페이지는 변형 하나만 적는다.
 * - 그 밖(한 줄짜리 표)은 **싣지 않는다** — 2026-09-25 전수 점검에서 옛 패치의 범위(검은 심장 「(0-30)%」)·옛 문구·
 *   실제 무작위 풀이 한 표에 섞여 있어 가를 수 없었다. 빌드 보고와 scripts/.cache/unique-page-extra.txt 에만 남긴다.
 * @returns {'variant'|'skip'|null}
 */
export function applyUnusedPage(entry, page, ctx) {
  if (!page?.length || !entry.f?.length) return null
  const fixed = new Map(entry.f.filter((l) => l.id).map((l) => [l.id, l]))
  const parsed = page.map((r) => r.t.split('\n').map((t) => ({ t, ...poolCondition(t, ctx) })))
  const variant = parsed.length >= 2 && parsed.every((lines) => lines.length >= 2 && lines.every((l) => l.ids.length === 1 && fixed.has(l.ids[0]) && l.v?.length === 1))
  if (variant) {
    const span = new Map()
    for (const lines of parsed) for (const l of lines) {
      const [a, b] = l.v[0]
      const cur = span.get(l.ids[0]) ?? [a, b]
      span.set(l.ids[0], [Math.min(cur[0], a), Math.max(cur[1], b)])
    }
    for (const [id, [a, b]] of span) {
      const line = fixed.get(id)
      if (line.v?.length !== 1 || a === b) continue
      line.v = [[a, b]]
      // 문구의 수도 범위로 — 목록 페이지가 적은 변형 하나(+1)가 이 고유의 값처럼 보이지 않게. 수가 하나인 문구만.
      const nums = line.t.match(/[+-]?\d+(?:\.\d+)?/g) ?? []
      if (nums.length === 1) line.t = line.t.replace(/([+-]?)\d+(?:\.\d+)?/, (_, sign) => `${sign}(${Math.abs(a)}-${Math.abs(b)})`)
    }
    return 'variant'
  }
  return 'skip'
}

/**
 * 무작위 자리 줄 — 풀을 정할 수 있으면 `p: [{t, id?, alt?, v?}]`, 개수가 적혀 있으면 `r`.
 * 1) 고유 개별 페이지의 「속성 부여」 표(page) — 접두·접미 자리는 그 칸만. 문구는 게임 문구(범위 포함)라 값 범위도 읽는다.
 *    훼손 자리는 거래소 「훼손된」 그룹(`desecrated.stat_*`)으로 잇는다(2026-09-25 매물 실측 — 우물의 심장 매물의 줄 hash 가
 *    모두 `stat.desecrated.stat_*`).
 * 2) 페이지에 표가 없으면 거래소 문구 규칙(RANDOM_POOLS).
 * @param {{payload?:object, page?:Array<{t:string,s?:string}>|null, indexes?:Record<string,Map<string,string[]>>, explicitIndex?:Map, pool?:Set<string>|null}} ctx
 */
// 충전 종류가 정해진 자리 — 선도자의 상징 「[Three Power Charge mods]」(토파즈) · 「[Endurance Charge mod]」(분광 자리 셋 중 하나).
// 개별 페이지 표는 베이스 변형 전부(루비 인내 · 사파이어 격분 · 토파즈 권능 · 분광·쌍보석 섞음)의 충전 속성 57개를 한데 싣는다 —
// 자리에 적힌 충전만 남긴다(독립 검토 2026-11-17). 다른 충전 이름이 함께 든 줄(「최대 … 충전 상태에서」 류는 한 종류)은 뺀다.
const CHARGE_KO = { power: '권능 충전', frenzy: '격분 충전', endurance: '인내 충전' }
export function chargeRows(text, rows) {
  const want = new Set([...String(text).matchAll(/\b(Power|Frenzy|Endurance) Charge/gi)].map((m) => CHARGE_KO[m[1].toLowerCase()]))
  if (!want.size || !rows.length) return rows
  const named = (r) => Object.values(CHARGE_KO).filter((k) => r.t.includes(k))
  return rows.filter((r) => { const n = named(r); return n.length > 0 && n.every((k) => want.has(k)) })
}

/**
 * PoE1 삿된 줄 — 속성마다 따로 이어 `rf`(대신하는 고정 속성 줄 번호, f 기준)를 붙인다. 화면이 「○○ 대신」을 보이고,
 * 대신하는 고정 줄과 함께 고르지 못하게 한다(둘 다 붙은 매물은 없다 — 독립 검토 2026-11-17).
 * 고정 줄은 문구로 찾고, 못 찾으면 조건 id 로 찾는다.
 * - 바뀌는 줄이 이 고유의 고정 속성 목록에 없으면(종자 「모든 홈이 하얀색임」 · 샤브론의 겉옷 「에너지 보호막 재충전 시작 속도 10% 가속」 —
 *   poedb 본 목록 카드에 없는 줄) 문구만 `rt` 로 싣는다. 화면은 「○○ 대신」만 보이고, 함께 고를 줄이 없으니 막을 것도 없다.
 * - 카드에 바뀌는 줄이 비어 있으면(하늘작렬 「공격 속도 (25-27)% 증가」) 다른 고유 카드에서 **같은 삿된 속성**이 대신하는 줄 중
 *   이 고유에 있는 것이 하나뿐일 때 그 줄로 본다(살점난도자: 같은 속성이 「치명타 확률 (20-40)% 증가」 대신). swapByMod 는 main 이 만든다.
 * - 한 삿된 속성이 여러 줄로 적힌 경우(샤브론의 겉옷: 「장착된 젬에 20레벨 살아있는 번개 보조 효과 적용」 + 같은 뜻의 다른 표기 +
 *   「… 소환 부여」) 조건에 이은 줄이 있으면 못 이은 줄은 설명으로 보고 뺀다 — 고를 수 없는 줄이 따로 떠 속성이 많아 보였다.
 */
function foulbornLines(cult, f, { explicitIndex, pool, counts, swapByMod = null }) {
  const out = []
  cult.mutated.forEach((mod, k) => {
    const rf = []
    const rt = []
    let blocks = cult.replaces?.[k] ?? []
    if (!blocks.length && swapByMod) {
      const guess = [...(swapByMod.get(mod.join('\n')) ?? [])].filter((t) => f.some((l) => l.t === t))
      if (guess.length === 1) blocks = [guess[0].split('\n')]
    }
    for (const b of blocks) {
      const text = b.join('\n')
      let at = f.findIndex((l) => l.t === text)
      if (at < 0) {
        const id = linesOf([b], explicitIndex, pool, { hidden: 0 })[0]?.id
        if (id) at = f.findIndex((l) => l.id === id)
      }
      if (at >= 0) { if (!rf.includes(at)) rf.push(at) } else if (!rt.includes(text)) rt.push(text)
    }
    let lines = linesOf([mod], explicitIndex, pool, counts)
    const linked = (l) => l.id || l.alt?.length || l.all?.length || l.k
    if (lines.length > 1 && lines.some(linked)) lines = lines.filter(linked)
    for (const l of lines) {
      const o = { ...l }
      if (rf.length) o.rf = rf.sort((a, b) => a - b)
      if (rt.length) o.rt = rt
      out.push(o)
    }
  })
  return out
}

/**
 * 개별 페이지의 베이스 변형 카드(`newItemPopup`) — 목록 페이지에는 베이스 하나만 실린 고유(선도자의 상징: 목록은 토파즈 반지뿐,
 * 페이지에는 루비·사파이어·토파즈·분광·쌍보석 3종)를 베이스마다 싣는 데 쓴다. 이름이 그 고유인 카드만.
 * 같은 베이스가 여럿이면(쌍보석 3종 — 거래소에서는 유형 하나로 갈리지 않는다) 모든 변형에 있는 줄만 남기고,
 * 충전 자리는 변형들에 나온 충전 종류를 모두 담은 자리 하나로 합친다.
 * @returns {Array<{base:string, implicit:string[][], explicit:string[][]}>}
 */
export function pageVariants(html, name, fallbackBase = null) {
  name = name.trim() // 거래소 이름 끝에 공백이 있는 것(「들불 체관 」)
  const byBase = new Map()
  for (const m of String(html).matchAll(/<div class="newItemPopup[\s\S]*?(?=<div class="newItemPopup|<h5|$)/g)) {
    const pop = m[0]
    const nm = /<div class="itemName">\s*<span class="lc">([^<]+)<\/span>/.exec(pop)?.[1]?.trim()
    const base = /<div class="itemName typeLine">\s*<span class="lc">([^<]+)<\/span>/.exec(pop)?.[1]?.trim() || fallbackBase // 베이스 칸이 빈 카드(파괴의 살)
    if (nm !== name || !base) continue
    const lines = (cls) => [...pop.matchAll(new RegExp(`<div class="${cls}">([\\s\\S]*?)</div>`, 'g'))]
      .filter((x) => !x[1].trimStart().startsWith('<span class="item_description">'))
      .map((x) => htmlLines(x[1]))
    const list = byBase.get(base) ?? []
    list.push({ base, implicit: lines('implicitMod'), explicit: lines('explicitMod') })
    byBase.set(base, list)
  }
  return [...byBase.values()].map((vs) => {
    if (vs.length === 1) return vs[0]
    const key = (l) => l.join('\n')
    const common = (k) => vs[0][k].filter((l) => vs.every((v) => v[k].some((x) => key(x) === key(l))))
    const charges = new Set(vs.flatMap((v) => v.explicit.flatMap((l) => [...l.join(' ').matchAll(/\b(Power|Frenzy|Endurance) Charge/gi)].map((x) => x[1][0].toUpperCase() + x[1].slice(1).toLowerCase()))))
    const explicit = common('explicit')
    if (charges.size) explicit.push([`[${[...charges].map((c) => `${c} Charge`).join(', ')} mods]`])
    const out = { base: vs[0].base, implicit: common('implicit'), explicit }
    // 변형끼리 같은 줄이 하나도 없으면(강철의 군주 — 셋이 두 줄씩 겹친다) 줄 전체가 무작위다
    const seen = (l) => l.some((t) => !HIDDEN.test(t)) // 숨은 줄(장대한 파장 「number of stackable …」)은 세지 않는다
    if (!explicit.some(seen)) out.pool = { pick: vs[0].explicit.filter(seen).length, lines: [...new Map(vs.flatMap((v) => v.explicit).map((l) => [key(l), l])).values()] }
    return out
  })
}

export function randomLine(text, ctx = {}) {
  const out = { t: text, k: 'r' }
  const n = Number((text.match(/(\d+)\s+(?:Random|Unique|Keystone)/i) ?? text.match(/Random (\d+)/i))?.[1])
  if (Number.isInteger(n) && n > 0) out.r = n
  const side = slotSide(text)
  const page = ctx.page ?? []
  const sided = page.some((r) => r.s)
  // 표에 접두·접미 칸이 없으면(태어나지 않은 리치) 그 고유 전용 풀이다 — 일반 훼손 자리(「Custom」 = 사용자가 훼손한 자리)와
  // 키스톤 자리(살점 도가니 — 키스톤은 페이지의 다른 탭 「Passive /33」, 「속성 부여」 표는 「less [random stat]」 줄의 풀)에는 붙이지 않는다
  // 단, poedb(PoE1) 「<영문 이름> Mods」 표는 그 고유의 속성 표 전체라 키스톤 자리에도 붙인다(군주의 가죽 「[Random Keystone]」 35개)
  const keystoneOk = /Keystone/i.test(text) && page.modsTable
  const rows = chargeRows(text, sided ? page.filter((r) => !side || r.s === side) : /Custom|Keystone/i.test(text) && !keystoneOk ? [] : page)
  if (rows.length) {
    const desecrated = /Desecrated/i.test(text)
    if (ctx.used) ctx.used.page = true
    // 접두·접미 칸이 없는 풀은 자리 구분 없이 「훼손된 속성」 한 줄로 접는다(리치 접두 1 + 접미 2 = 3개)
    out.t = !sided && desecrated ? '훼손된 속성' : slotTitle(text)
    out.p = poolRows(rows, { ...ctx, desecrated })
    return out
  }
  // 직접 훼손하는 자리(태어나지 않은 리치 「[Custom Desecrated prefix]」) — 그 부위에 붙는 훼손된 속성 전체(statAffixes 의 d).
  // 종류 키(g)를 실어 화면이 치명타·피해 같은 소분류로 나눠 보인다. 값은 가장 높은 티어의 범위.
  if (/Custom Desecrated/i.test(text) && ctx.affixD) {
    const textOf = new Map((ctx.payload?.result ?? []).flatMap((g) => g.entries ?? []).map((e) => [e.id, e.text]))
    const pool = Object.entries(ctx.affixD).filter(([id, a]) => (!side || a.k === side) && textOf.has(id)).map(([id, a]) => {
      const top = [...(a.r ?? [])].sort((x, y) => y.l - x.l)[0]
      let i = 0
      const t = textOf.get(id).replace(/#/g, () => { const r = top?.v?.[i++]; return r ? (r[0] === r[1] ? String(r[0]) : `(${r[0]}-${r[1]})`) : '#' })
      return top?.v?.length ? { t, id, v: top.v, g: a.c } : { t, id, g: a.c }
    })
    if (pool.length) { out.t = slotTitle(text); out.p = pool; return out }
  }
  const rule = RANDOM_POOLS.find((r) => r.slot.test(text))
  if (!rule) return out
  const entries = (ctx.payload?.result ?? []).flatMap((g) => g.entries ?? []).filter((e) => typeof e?.id === 'string' && typeof e.text === 'string' && rule.entry(e))
  if (!entries.length) return out
  out.t = rule.title
  // 값 자리가 있는 규칙(스킬 레벨 +(1-3))은 자리표시의 범위를 풀 줄마다 싣는다
  const m = rule.valued ? rule.slot.exec(text) : null
  const v = m ? [[Number(m[1]), Number(m[2])]] : null
  out.p = entries.map((e) => (v ? { t: e.text.replace('#', `(${v[0][0]}-${v[0][1]})`), id: e.id, v } : { t: e.text, id: e.id }))
  return out
}

// 스킬 부여 — poe2db 「스킬 부여: 레벨 11 녹아내린 소나기」 ↔ 거래소 「스킬」 그룹 「스킬 부여: #레벨 녹아내린 소나기」.
// 레벨이 없는 줄(「스킬 부여: 창 투척」)은 거래소에 같은 이름이 있을 때만 붙고 값은 비운다.
const SKILL_GRANT = /^스킬 부여: (?:레벨 (\d+) )?(.+)$/
// 거래소가 다른 이름으로 부르는 스킬 — 고유 이름 + 그 조건으로 검색해 매물이 나오는 것을 확인했다(2026-12-23)
const SKILL_NAMES = {
  '생명 잔류물': '생명력 잔류물', // 계약
  '조각한 말뚝': '조각한 말뚝 장전', // 속죄
  '진혼곡': '진혼곡 작곡', // 최후의 한탄
  '해골 전사': '해골 전사 소환수', // 어둠의 모독자·검은 눈물의 손
}
export function skillLine(text, skillIndex) {
  const m = SKILL_GRANT.exec(text)
  if (!m || !skillIndex) return null
  const of = (name) => skillIndex.get(normalizeTradeText(`스킬 부여: #레벨 ${name}`))
  const ids = of(m[2]) ?? of(SKILL_NAMES[m[2]])
  if (!ids?.length) return null
  // 같은 이름의 스킬 조건이 둘이면(시신걸음 「부패」, 비르나바스 「폭풍 시전자」) 둘 중 하나로 찾는다
  const out = ids.length === 1 ? { t: text, id: ids[0] } : { t: text, alt: ids }
  // 둘 중 하나로 찾는 줄에는 값 칸이 열린다 — 매물의 레벨은 제각각(1~20)이라 목록의 레벨을 안내하지 않는다
  if (m[1] && out.id) out.v = [[Number(m[1]), Number(m[1])]]
  return out
}

let GAME = 'poe2' // main 이 바꾼다 — TRADE_IDS 는 PoE2 매물로만 확인했다
let STATS = null // 무작위 풀·스킬 부여용 — main 이 채운다
// 숫자가 박힌 거래소 조건을 이을 근거 — 게임 사전의 `#` 형태 문구(modLineMatch fixedNumberMatch). main 이 lock 판 사전으로 채운다
let FIXED_TEMPLATES = null
let DESECRATED_D = null // 지금 만드는 고유 부위의 훼손된 속성 표(statAffixes[c].d) — main 이 고유마다 바꾼다
let PAGE = null // 지금 만드는 고유의 개별 페이지 풀 — main 이 고유마다 바꾼다
const PAGE_USED = { page: false } // 무작위 자리가 페이지 표를 썼나 — 안 썼으면 main 이 applyUnusedPage
/**
 * 고정 줄의 후보 중 선택형 조건(`…|n`)을 걷어 낸다 — 보통 조건이 **하나만** 남을 때만.
 * 카카오 거래소가 살점 도가니 키스톤 선택지(`explicit.stat_3831171903|n`)를 한글로 옮기면서(2026-11-15 실측, 9-25 에는 영문)
 * 조프리의 성역 「맹신자의 서약」 같은 고정 키스톤 줄이 전용 조건과 그 선택지 양쪽에 맞게 됐다. 고정 줄은 그 고유에 늘 붙는
 * 속성이라 전용 조건이 맞다(선택지는 무작위 자리용). 무작위 풀(`poolRows`)에는 쓰지 않는다 — 거기서는 선택지가 맞는 조건이다.
 * ⚠ 고정 줄의 정답이 선택지인 고유도 있다(영웅적인 비극 `stat_3418580811|21` 등 3개). 지금은 같은 문구의 보통 조건이 없어
 * 이 규칙이 손대지 않지만, 거래소에 생기면 보통 조건이 뽑힌다 — 빌드 보고의 「후보 여럿」 수가 갑자기 줄면 의심할 것.
 * @param {string[]} ids @returns {string[]}
 */
export function preferPlainIds(ids) {
  const plain = ids.filter((id) => !id.includes('|'))
  return plain.length === 1 && plain.length < ids.length ? plain : ids
}

/**
 * 거래소가 다른 문구로 들고 있는 조건 — 목록 문구를 거래소 문구로 바꿔 찾는다(화면 문구는 목록 그대로).
 * 모두 매물의 줄 hash 로 확인했다(2026-12-23, 현재 리그). 목록 문구로 못 찾았을 때만 쓴다.
 */
const TRADE_WORDING = [
  // 앗지리의 걸음 「튕겨내기로 방지하는 피해량 -10%」 = explicit.stat_3552135623
  [/^튕겨내기로 방지하는 피해량 (.+)$/, '튕겨낸 명중의 피해 중 방지하는 피해 $1'],
  // 공포주먹 = explicit.stat_3571024603
  [/^치명타 명중이 1회 꿰뚫음$/, '치명타 명중이 꿰뚫음'],
  // 검은 고양이·버림받은 팔찌(호신부) = explicit.stat_2541588185. 다른 유형의 「지속시간」은 자기 조건에 먼저 이어진다
  [/^(지속시간 \S+ 증가)$/, '$1(호신부)'],
  // 베렉의 반지 — 거래소는 얼음·점화·감전 세 문구를 조건 하나(explicit.stat_2626360934)로 묶고 얼음 문구만 싣는다
  [/^(원소 지대 효과로 향상될 수 있는 바람 스킬이\n)(?:감전|점화) (지대로 향상된 것으로 간주됨)$/, '$1얼음 $2'],
  // 조련 — 세 확률이 조건 하나(explicit.stat_1555892157)고 거래소 문구는 첫 확률만 적는다
  [/^(원소 지대 효과로 향상될 수 있는 바람 스킬이)\n(\S+) 확률로 점화 지대로 향상된 것으로 간주되고,\n[^\n]+\n[^\n]+$/, '$1 $2 확률로\n점화 지대로 향상된 것으로 간주됨'],
]
/**
 * 문구를 바꿔도 못 잇는 조건 — 매물의 줄 hash 가 알려 준 번호(2026-12-23, 고유마다 매물 8~10개가 모두 같은 번호).
 * 거래소 문구와 값의 뜻이 달라(「물리 피해 없음」 = 「물리 피해 #% 증가」 -100) 값은 비운다.
 */
const TRADE_IDS = [
  [/^물리 피해 없음$/, 'explicit.stat_1509134228'], // 겨울의 추위·오로의 희생·보초·하늘의 편린
  [/^투사체 공격 시 1회 추가 연쇄$/, 'implicit.stat_1028592286'], // 벨문드의 파멸
  [/^이 무기로 명중 시 꿰뚫기 \d+회 유발$/, 'explicit.stat_3386654651'], // 벨문드의 파멸
  [/^이 무기로 명중 시 동결된 적을 \d+번 꿰뚫음$/, 'explicit.stat_2380815789'], // 겨울의 추위
  [/^이 무기의 매복 명중이 준 피해의 \S+ 동일한\n타락한 피를 명중 시 유발$/, 'implicit.stat_435806025'], // 독사의 서약
  [/^5초마다 번갈아 적용:\n방어도 100% 증가\n회피 100% 증가$/, 'explicit.stat_3686924792'], // 무사 수행 기사
  [/^플레이어가 유발하는 저주의 강도 0$/, 'explicit.stat_2939415499'], // 경계 감개
  [/^스킬의 마나 소모가 생명력 소모로 전환$/, 'explicit.stat_2480498143'], // 그림자의 짐
  [/^명중 시 원소 노출을 유발하여, 총 원소 저항을 \S+ 낮춤$/, 'explicit.stat_533542952'], // 속삭이는 얼음
  [/^처치 시 생명력의 \d+% 상실$/, 'explicit.stat_2023107756'], // 아우르시즈
  [/^현재 에너지 보호막이 원소 피해 감소도 부여$/, 'explicit.stat_2342939473'], // 숭배의 비단
  [/^막아낼 시 마나 최대치의 \d+% 상실$/, 'explicit.stat_3041288981'], // 라즈워의 보석
  [/^막아낼 시 적이 쇠약화 저주에 걸림$/, 'explicit.stat_3830953767'], // 론델 드 에조
  [/^효과를 받는 동안 적에게 명중되어 받는 번개 피해에 불운 적용$/, 'explicit.stat_3246948616'], // 검은 고양이
  // 올로스의 결의 — 매물의 번호는 stat_3614871769(문구가 DNT-UNUSED)인데 문구가 맞는 이 조건으로도 같은 1,017건이 나온다
  [/^효과가 종료되면 현재 룬 수호의 \d+%를 상실하고\n\d+초 동안 상실량의 \d+%를 가호로 획득$/, 'explicit.stat_555644318'],
  // 거래소 문구가 「명중을 Block막아낼] 시」로 깨져 있다
  [/^적에게 명중되어 받는 번개 피해에 불운 적용$/, 'explicit.stat_4224965099'], // 지식의 매듭
  [/^방패를 올린 동안 명중을 막아낼 시 방어 상승 획득$/, 'explicit.stat_331546874'], // 천공의 죔쇠
  [/^치명타 명중 시 \S+ 확률로 일촉즉발 부여$/, 'explicit.stat_2931872063'], // 대재앙의 씨앗(함양)
]
const hasId = (index, id) => [...(index?.values() ?? [])].some((ids) => ids.includes(id))
function tradeCondition(text, index, pool) {
  const found = lineCondition(text, index, pool, { fixedTemplates: FIXED_TEMPLATES })
  if (found.ids.length) return found
  for (const [re, to] of TRADE_WORDING) if (re.test(text)) return lineCondition(text.replace(re, to), index, pool)
  if (GAME === 'poe2') for (const [re, id] of TRADE_IDS) if (re.test(text) && hasId(index, id)) return { ids: [id], v: null }
  return found
}

/** 줄 → 산출물 줄. */
function lineOut(text, index, pool) {
  if (RANDOM_SLOT.test(text)) return randomLine(text, { payload: STATS?.payload, page: PAGE, indexes: STATS?.indexes, explicitIndex: index, pool, used: PAGE_USED, affixD: DESECRATED_D })
  const found = tradeCondition(text, index, pool)
  const ids = preferPlainIds(found.ids)
  const { v } = found
  const out = { t: text }
  if (ids.length === 1) out.id = ids[0]
  else if (ids.length > 1) out.alt = ids
  if (v) out.v = v
  if (!ids.length) return skillLine(text, STATS?.skill) ?? out
  return out
}

/** 같은 무작위 풀 자리가 줄지어 있으면(마법사의 피 유산 4줄) 한 줄로 — 개수는 `r`. */
function foldRandom(lines) {
  const out = []
  for (const l of lines) {
    const prev = out[out.length - 1]
    if (l.k === 'r' && l.p && prev?.k === 'r' && prev.p && prev.t === l.t) { prev.r = (prev.r ?? 1) + (l.r ?? 1); continue }
    out.push(l.k === 'r' && l.p ? { ...l } : l)
  }
  return out
}

const GRANTED = '스킬 부여'
/** 같은 줄이 두 번 실린 카드(시신걸음 「스킬 부여: 레벨 13 부패」 둘) — 하나만. 레벨 없는 같은 스킬 줄도 레벨 있는 줄로 합친다. */
export function uniqueLines(lines) {
  const plain = (t) => t.replace(/: 레벨 \d+ /, ': ')
  return lines.filter((l, at) => !lines.some((o, j) => j !== at && l.t.startsWith(GRANTED)
    && (o.t === l.t ? j < at : plain(l.t) === l.t && plain(o.t) === l.t)))
}

/**
 * 칸 묶음 → 줄. 칸 하나가 여러 줄이면 **먼저 통째로** 잇는다(한 속성이 줄바꿈된 경우 — 거래소 문구도 한 조건).
 * 안 붙으면 줄마다, 그래도 못 붙은 이웃 줄은 둘씩 붙여 본다.
 */
export function linesOf(blocks, index, pool, counts) {
  const flat = []
  for (const block of blocks) {
    const shown = block.filter((t) => {
      if (HIDDEN.test(t)) { counts.hidden++; return false }
      return true
    })
    if (!shown.length) continue
    if (shown.length > 1) {
      const whole = lineOut(shown.join('\n'), index, pool)
      if (whole.id || whole.alt) { flat.push(whole); continue }
    }
    flat.push(...shown.map((t) => lineOut(t, index, pool)))
  }
  // poe2db 는 한 속성을 칸 여러 개로 쪼개기도 한다(「혈장벽」 두 칸, 「전호의 보관자」 세 칸) — 못 붙은 이웃을 4줄·3줄·2줄로 이어 본다
  const loose = (l) => l && !l.id && !l.alt && l.k !== 'r'
  const out = []
  for (let i = 0; i < flat.length; i++) {
    let joined = null
    for (const size of [4, 3, 2]) {
      const win = flat.slice(i, i + size)
      if (win.length < size || !win.every(loose)) continue
      const tried = lineOut(win.map((l) => l.t).join('\n'), index, pool)
      if (tried.id || tried.alt) { joined = { line: tried, size }; break }
    }
    if (joined) { out.push(joined.line); i += joined.size - 1 } else out.push(flat[i])
  }
  // 한글이 한 글자도 없고 조건도 못 찾은 줄은 풀지 못한 표기다 — 고를 수도 읽을 수도 없어 뺀다(숨은 줄로 센다)
  const shown = out.filter((l) => l.id || l.alt || l.k || /[가-힣]/.test(l.t))
  counts.hidden += out.length - shown.length
  return foldRandom(shown)
}

/**
 * 베이스 이름 → 유형. PoB 베이스 대응표에 없는 유물·서판은 속성 표가 들고 있는 베이스 목록(`b`)으로 찾는다.
 * @returns {string|null} modifiers 파일명
 */
export function classOfBase(base, baseMap, affixes, game) {
  const c = classFromBaseName(base, baseMap, game)
  if (c) return c
  for (const [cls, v] of Object.entries(affixes ?? {})) if (Array.isArray(v?.b) && v.b.some((b) => b?.n === base)) return cls
  return null
}

// 유형 → 속성을 잇는 거래소 그룹. 유물 속성은 「성역」 그룹이다(티어 표 빌드의 GROUP_BY_CLASS 와 같은 근거).
const GROUP_OF_CLASS = { Relic: '성역' }

/** 유형의 일반 속성 id 집합 — `(특정)` 판정용. */
function poolOf(affixes, cls) {
  const a = cls ? affixes[cls] : null
  return a ? new Set([...(a.p ?? []), ...(a.s ?? [])]) : null
}

/**
 * 고유 개별 페이지의 「<이름> 속성 부여 /N」 표 → 무작위로 붙을 수 있는 속성 목록.
 * 우물의 심장은 `Prefix|Suffix` 칸이 있고, 모리오르 인빅투스는 설명 칸만 있다. 설명 뒤의 태그 배지(원소·화염…)는 뺀다.
 * @returns {Array<{t:string, s?:'p'|'s'}>|null} 표가 없으면 null
 */
export function parsePagePool(html, name, slug = null) {
  const heads = [...String(html).matchAll(/<h5 class="card-header"[^>]*>([\s\S]*?)<\/h5>/g)]
  // 「<이름> 속성 부여 /N」 — **제목이 이 고유의 이름으로 시작하는 표만**. 다른 고유의 표가 같은 페이지에 실리기도 한다
  // (쿨레막의 손아귀 페이지에 「지식의 매듭 Modifiers /27」, 2026-09-25 전수 점검)
  // poedb(PoE1)는 일부 고유가 「<영문 이름> Mods /N」 이다(과대망상 「Megalomaniac Mods /287」) — 영문 이름은 페이지 주소(slug)와
  // 글자만 맞춰 본다(`Zana's Ingenuity` ↔ `Zanas_Ingenuity`).
  const letters = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '')
  const titleOf = (h) => h[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  // 같은 페이지에 둘 다 있으면(이중 인격) 한글 「속성 부여」 표가 먼저다
  let at = heads.findIndex((h) => (!name || titleOf(h).startsWith(name)) && /(?:속성 부여|Modifiers)\s*\/\s*\d+/.test(titleOf(h)))
  if (at < 0 && slug) {
    at = heads.findIndex((h) => {
      const en = /^(.+?) Mods\s*\/\s*\d+$/.exec(titleOf(h))
      return !!en && letters(en[1]) === letters(decodeURIComponent(slug))
    })
  }
  if (at < 0 && name === '빼앗긴 것') at = heads.findIndex((h) => /^Charm Mods\s*\/\s*\d+$/.test(titleOf(h)))
  if (at < 0) return null
  const card = html.slice(heads[at].index, heads[at + 1]?.index ?? html.length)
  // 표 하나만 — poedb(PoE1)는 같은 카드에 버전 기록(「Introduced to the game.」)·영문 속성 표가 이어 붙는다
  const tableEnd = card.indexOf('</table>')
  const body = tableEnd >= 0 ? card.slice(0, tableEnd) : card
  // 설명 칸 — 「Mods」 표는 `Pre/Suf · 이름 · Weight · 레벨`(자나의 기발함은 `name · group`)이라 마지막 칸이 설명이 아니다.
  // 설명(Desc·Description) 열이 있으면 종전대로 마지막 칸, 없으면 「이름·name」 열.
  const heads2 = [...((/<thead>([\s\S]*?)<\/thead>/.exec(body) ?? [])[1] ?? '').matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => htmlLines(m[1]).join(''))
  // 설명 열 뒤에 Weight 열이 또 있는 표(빼앗긴 것 「Charm Mods」)는 설명 열을 바로 짚는다
  const descCol = heads2.findIndex((h) => /^desc/i.test(h))
  const nameCol = descCol >= 0 ? (/^weight$/i.test(heads2.at(-1)) ? descCol : -1) : heads2.findIndex((h) => /^(이름|name)$/i.test(h))
  const rows = []
  for (const r of body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const cells = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1])
    if (!cells.length) continue
    const desc = cells[nameCol >= 0 && nameCol < cells.length ? nameCol : cells.length - 1].replace(/<span class="badge[^"]*"[^>]*>[\s\S]*?<\/span>/g, '')
    // 내부 스탯 줄(`use unique blackflame ignite effect [0]`)은 목록 카드처럼 뺀다 — 남기면 두 줄 매칭이 실패한다
    const t = htmlLines(desc).filter((l) => !HIDDEN.test(l)).join('\n')
    if (!t) continue
    const kind = cells.length > 1 && nameCol !== 0 ? htmlLines(cells[0]).join('') : ''
    rows.push(/^(prefix|접두어)$/i.test(kind) ? { t, s: 'p' } : /^(suffix|접미어)$/i.test(kind) ? { t, s: 's' } : { t })
  }
  if (/ Mods\s*\/\s*\d+$/.test(titleOf(heads[at]))) rows.modsTable = true // randomLine 이 키스톤 자리에도 쓴다
  return rows
}

// ── 거래소 매물 관찰 반영 (사용자 요청 2026-09-25: 유형별 매물로 부족한 속성 찾기) ──
// scripts/data/observed-poe2.json(저장소에 실음) — 개발 중에 거래소 페이지에서 유형별 고유 매물(싼 순 100개)을 받아 고유마다 모은 것.
//   { at, uniques: { "<이름>\u0000<베이스>": { n: 매물 수, l: [{ h: 'explicit.stat_…', t: 문구 하나, c: 본 횟수, lo?, hi?, d?: 훼손, m?: 함양 }] } } }
// 매물은 **증거**로만 쓴다 — 매물에 보인 조건이 고정 줄의 「형제」(문구가 한 구간만 다름)면 그 줄이 사실은 무작위였다는 뜻이라
// 형제 가족 **전체**(거래소 능력치 목록)를 풀로 싣는다(어둠에 대한 경외 「○○인 것처럼 장착된」 · 이중 인격 「○○의 시작 지점」 ·
// 영웅적인 비극 칼구르 3). 매물 표본 자체를 풀로 믿지는 않는다(싼 매물 몇 개가 가능한 전부가 아니다).

const words = (t) => normalizeTradeText(t).split(/\s+/).filter(Boolean)
/** 문구가 한 구간(앞·뒤가 같고 가운데 1~3단어)만 다른가 — 「보라나의 핏줄이…」 ↔ 「메드베드의 핏줄이…」 */
export function templateSiblings(a, b) {
  const x = words(a), y = words(b)
  if (x.join(' ') === y.join(' ')) return false
  let p = 0
  while (p < x.length && p < y.length && x[p] === y[p]) p++
  let s = 0
  while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s++
  const same = p + s
  return same >= 2 && same >= Math.min(x.length, y.length) - 3 && x.length - same <= 3 && y.length - same <= 3
}

/** 조건 id 의 형제 가족(자기 포함) — 선택형 조건은 같은 번호 안에서, 아니면 비고정 목록 전체에서(비고유 속성 풀은 뺀다) */
function familyOf(id, entries, regular) {
  const me = entries.find((e) => e.id === id)
  if (!me) return []
  const base = id.split('|')[0]
  const group = id.split('.')[0] // 같은 그룹(비고정·훼손된…) 안에서만 — 그룹이 다르면 매물 줄과 조건이 어긋난다
  const pool = id.includes('|') ? entries.filter((e) => e.id.split('|')[0] === base)
    : entries.filter((e) => e.id.startsWith(`${group}.`) && !e.id.includes('|') && !regular.has(e.id))
  return [me, ...pool.filter((e) => e.id !== id && templateSiblings(me.text, e.text))]
}

/**
 * 매물 줄의 조건 id — 선택형 조건은 매물 hash 에 번호가 없다(`explicit.stat_3831171903` + 「Blood Magic」) → 문구로 번호를 찾는다.
 * 관찰(2026-09-25)은 거래소가 영문으로 적던 때라 이름이 영문이다. 거래소가 한글로 옮긴 뒤(2026-11-15 실측)에도 찾도록
 * 패시브 이름(lock 판 `poe2/passives.json`, 영문 → 한국어)으로 바꾼 문구로도 본다. 돌려주는 `t` 는 맞은 쪽 문구다.
 * @returns {{id: string, t: string} | null}
 */
function observedId(line, entries, names) {
  const id = String(line.h ?? '').replace(/^stat\./, '')
  if (!id) return null
  const ko = names?.get(String(line.t).trim().toLowerCase())
  const exact = entries.find((e) => e.id === id)
  // 번호까지 적힌 hash(`…|19` + 「Oasis」)도 있다 — 아래 `agrees` 가 문구를 대조하므로 번역 이름이 거래소 문구와 같을 때만 그 이름으로
  if (exact) return { id, t: ko && normalizeTradeText(exact.text) === normalizeTradeText(ko) ? ko : line.t }
  for (const t of [line.t, ko]) {
    if (!t) continue
    const hit = entries.find((e) => e.id.startsWith(`${id}|`) && normalizeTradeText(e.text) === normalizeTradeText(t))
    if (hit) return { id: hit.id, t }
  }
  return null
}

/**
 * 한 고유에 매물 관찰을 반영한다. 돌려주는 것은 보고용 요약.
 * ① 고정 줄의 형제가 매물에 보이면 → 그 줄을 형제 가족 풀로(개수 1). 단 `w`(매물 절반 이상에 똑같이 붙은 줄)는 무작위가 아니라 바뀌기 전 판이라 ④로 간다
 * ② 풀이 없는 무작위 자리 + 매물에 표에 없는 선택형 가족 → 그 가족을 풀로(살점 도가니 키스톤 「Blood Magic」 등)
 * ③ 풀이 없는 훼손 자리 + 매물의 훼손 줄 → 매물에서 본 훼손 조건을 풀로(표본이라 제목에 밝힌다)
 * ④ 그 밖에 표에 없는 조건(함양·훼손 제외) → 「매물에서 본 속성」 한 줄(`o:1`, 값 범위는 매물의 굴림 범위)
 */
export function applyObserved(entry, obs, { entries, regular, names }) {
  if (!obs?.l?.length) return null
  const known = new Set()
  for (const k of ['i', 'f', 'm', 'mf']) for (const l of entry[k] ?? []) {
    for (const id of [l.id, ...(l.alt ?? []), ...(l.all ?? [])]) if (id) known.add(id)
    for (const p of l.p ?? []) for (const id of [p.id, ...(p.alt ?? []), ...(p.all ?? [])]) if (id) known.add(id)
  }
  // 수 자리를 # 로 — 매물 「+6%」·목록 「+(5-7)%」·거래소 「+#%」 가 같은 모양이 되게
  const shape = (t) => normalizeTradeText(String(t).replace(/[+-]?\(?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\)?/g, '#').replace(/[+-]#/g, '#'))
  const textOf = new Map(entries.map((e) => [e.id, e.text]))
  // 매물 줄의 hash 와 문구는 **밀릴 수 있다**(uniqueObserved.js 머리말) — 거래소 목록의 그 조건 문구가 매물 문구와 같은 모양일 때만 믿는다
  // (독립 검토 2026-09-25: 유물 「시련에 적용되면 파괴됨」에 「#레벨 미만인 경우 시련 이용 불가」 조건이 붙었다)
  // 같은 조건의 **표기 변형**은 같은 것으로 본다(2026-09-25 관찰 34건 대조): 「항상 X」 = 「#%의 확률로 X」(100%) ·
  // 불운↔행운 · 상실↔회복·획득 · 감소↔증가(값의 부호가 뜻을 나른다) · 끝의 「(플라스크)」「(일반)」 표시.
  // 그 밖으로 다르면(유물 「파괴됨」 ↔ 「#레벨 미만인 경우 시련 이용 불가」 · 보초 「물리 피해 없음」 ↔ 「물리 피해 #% 증가」) 밀린 짝이다
  const canon = (t) => shape(String(t).replace(/\([^)\d][^)]*\)\s*$/, '')) // 끝의 굴림 범위(「회피 +(20-40)」)는 표시가 아니다
    .replace(/#\s*%의? 확률로 |항상 /g, '')
    .replace(/행운|불운/g, '운').replace(/상실|회복|획득/g, '得').replace(/감소|증가/g, '增')
  const agrees = (l) => { const t = textOf.get(l.id); return !!t && (l.y === 1 || canon(t) === canon(l.t)) } // y — 매물 전부에서 이 짝이었고 다른 줄과 겹치지 않아 자료를 만들 때 확인한 것
  const seen = obs.l.map((l) => { const o = observedId(l, entries, names); return o ? { ...l, ...o } : { ...l, id: null } })
    .filter((l) => l.id && !known.has(l.id) && agrees(l))
  const used = new Set()
  const out = { sibling: [], slot: [], extra: 0, filled: 0 }
  // ⓪ 목록 문구로는 조건을 못 찾은 줄 — 매물의 같은 문구(수 자리만 다름)가 조건 id 를 알려 준다(로라타의 파편 「항상 중독 유발」).
  //    값 범위는 목록 문구에서 읽는다 — 없으면 「값 하나뿐」으로 잘못 보인다
  for (const k of ['i', 'f']) for (const line of entry[k] ?? []) {
    if (line.id || line.alt || line.k) continue
    const plainGrant = (t) => t.replace(/^\d+레벨 (?=.+ 부여$)/, '') // 「1레벨 시간의 선구자 소환 부여」 — 매물에는 레벨이 없다
    const hit = seen.find((l) => !used.has(l.id) && l.id.startsWith(k === 'i' ? 'implicit.' : 'explicit.') && (shape(l.t) === shape(line.t) || shape(l.t) === shape(plainGrant(line.t))))
    if (!hit) continue
    used.add(hit.id)
    line.id = hit.id
    const key = normalizeTradeText(textOf.get(hit.id)).replace(/\s*\([^)]*\)\s*$/, '') // 끝의 「(플라스크)」 표시는 값 틀이 아니다
    // 거래소 문구가 수를 # 대신 그대로 적은 조건(「웨이브 1개를」)은 틀로 못 읽는다 — 목록 문구의 범위 하나를 쓴다
    const one = /\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/.exec(line.t)
    const v = valuesByKey(line.t, key, false) ?? valuesByKey(line.t, key, true) ?? (one && line.t.match(/\(\d/g)?.length === 1 ? [[Number(one[1]), Number(one[2])]] : null)
    if (v) line.v = v
    else if (hit.y && Number.isFinite(hit.lo)) line.v = [[hit.lo, hit.hi]] // 문구가 달라 틀로 못 읽는 짝(「덫 5개 감소」 ↔ 「덫 최대 #개 추가」)
    out.filled++
  }
  // ⓪-2 조건은 있는데 매물은 **같은 문구의 다른 조건**을 쓴다(원소포식 「호신부 슬롯 +1개」) — 매물 쪽이 실제로 걸리는 조건이다
  for (const k of ['i', 'f']) for (const line of entry[k] ?? []) {
    if (!line.id || line.k) continue
    const hit = seen.find((l) => !used.has(l.id) && l.id.split('.')[0] === line.id.split('.')[0] && shape(l.t) === shape(line.t))
    if (!hit) continue
    used.add(hit.id)
    line.alt = [line.id, hit.id]
    delete line.id
    out.filled++
  }
  // ① 고정 줄(또는 영문 자리표시가 남은 줄 — 허무의 산물 「반경 Passive Skill 내 …」)의 형제가 매물에 보이면 형제 가족 전체로.
  //    선택형이 아닌 가족이 40 을 넘으면 문구만 비슷한 남남이다(「접근 효과 범위」 ↔ 「주문 스킬의 효과 범위」 80) — 쓰지 않는다
  for (const [i, line] of (entry.f ?? []).entries()) {
    if (line.k || !line.id && line.alt) continue
    let fam = line.id ? familyOf(line.id, entries, regular) : []
    let hits = seen.filter((l) => !used.has(l.id) && !l.m && !l.d && !l.w && fam.some((e) => e.id === l.id && e.id !== line.id))
    if (!line.id && /[A-Za-z]{3,}/.test(line.t)) {
      const probe = seen.find((l) => !used.has(l.id) && !l.m && !l.d && templateSiblings(line.t, l.t))
      if (probe) { fam = familyOf(probe.id, entries, regular); hits = seen.filter((l) => fam.some((e) => e.id === l.id)) }
    }
    if (!hits.length || fam.length < 2) continue
    if (!fam[0].id.includes('|') && fam.length > 40) continue
    // 같은 고유의 다른 고정 줄이 이 가족에 있으면 서로 다른 고정 속성이다(태양분열자 화염·냉기·번개) — 바꾸지 않는다
    if ((entry.f ?? []).some((o, j) => j !== i && o.id && fam.some((e) => e.id === o.id))) continue
    hits.forEach((l) => used.add(l.id))
    entry.f[i] = { t: '무작위 속성', k: 'r', r: 1, p: fam.map((e) => ({ t: e.text, id: e.id })), was: line.t }
    out.sibling.push(`${line.t.replace(/\n/g, ' / ')} → ${fam.length}`)
  }
  // ②·③ — 같은 자리표시가 일반·함양판에 모두 있으면(살점 도가니 키스톤 f·m·mf) 같은 가족을 모두에 싣는다
  const slotFamily = new Map() // 자리표시 문구 → 풀
  for (const k of ['f', 'm', 'mf']) for (const line of entry[k] ?? []) {
    if (line.k === 'r' && !line.p?.length && slotFamily.has(line.t)) {
      const { title, p } = slotFamily.get(line.t)
      line.p = p
      line.t = title
      continue
    }
    if (line.k !== 'r' || line.p?.length) continue
    if (/Desecrated/i.test(line.t)) {
      const des = seen.filter((l) => l.d && !used.has(l.id))
      if (!des.length) continue
      des.forEach((l) => used.add(l.id))
      line.t = '훼손된 속성(매물에서 본 것)'
      line.p = des.map((l) => ({ t: l.t, id: l.id }))
      out.slot.push(`${entry.n}: 훼손 ${des.length}`)
      continue
    }
    const opt = seen.find((l) => l.id.includes('|') && !used.has(l.id))
    if (!opt) continue
    const base = opt.id.split('|')[0]
    const fam = entries.filter((e) => e.id.split('|')[0] === base)
    seen.filter((l) => l.id.split('|')[0] === base).forEach((l) => used.add(l.id))
    line.p = fam.map((e) => ({ t: e.text, id: e.id }))
    slotFamily.set(line.t, { title: slotTitle(line.t), p: line.p })
    line.t = slotTitle(line.t)
    out.slot.push(`${entry.n}: ${fam.length}`)
  }
  // ④
  const extra = seen.filter((l) => !used.has(l.id) && !l.d && !l.m && l.id.startsWith('explicit.'))
  if (extra.length) {
    entry.f ??= []
    entry.f.push({ t: '매물에서 본 속성', k: 'r', o: 1, p: extra.map((l) => (Number.isFinite(l.lo) && Number.isFinite(l.hi) ? { t: l.t, id: l.id, v: [[l.lo, l.hi]] } : { t: l.t, id: l.id })) })
    out.extra = extra.length
  }
  return out
}

/** 목록 페이지의 고유 카드 → poe2db 개별 페이지 주소 조각(`Morior_Invictus`). */
export function uniqueSlugs(html) {
  const cut = html.indexOf(CULTIVATED_HEAD)
  const main = cut >= 0 ? html.slice(0, cut) : html
  const out = new Map()
  const re = /<a class="UniqueItem"[^>]*href="\/kr\/([^"]+)"><span class="uniqueName">([^<]+)<\/span>\s*<span class="uniqueTypeLine">([^<]+)<\/span>/g
  for (const m of main.matchAll(re)) out.set(`${m[2].trim()}\u0000${m[3].trim()}`, m[1])
  return out
}

let PAGES = join(CACHE, SITE.poe2.dir, 'pages') // main 이 게임에 맞춰 바꾼다
let SITE_HOST = SITE.poe2.host
/**
 * 고유 개별 페이지를 받아 캐시한다(사용자 결정 2026-09-25 — 전수 점검). **개발 빌드 때만**, 없는 것만, 천천히 받는다.
 * 확장은 poe2db 에 요청하지 않는다.
 */
async function fetchPages(slugs, { delayMs = 1500 } = {}) {
  mkdirSync(PAGES, { recursive: true })
  const todo = [...new Set(slugs.values())].filter((s) => !existsSync(join(PAGES, `${s}.html`)))
  console.log(`${SITE_HOST} 개별 페이지: 받을 것 ${todo.length}개 (캐시 ${slugs.size - todo.length}개)`)
  for (const [i, slug] of todo.entries()) {
    // 목록의 href 는 이미 퍼센트 인코딩돼 있다(`Mj%C3%B6lner`) — 다시 인코딩하면 404
    const res = await fetch(`${SITE_HOST}/kr/${slug.includes('%') ? slug : encodeURIComponent(slug)}`, { headers: { 'User-Agent': 'Mozilla/5.0 (poe-bookmark-atlas dev build)' } })
    if (!res.ok) { console.log(`  ⚠ ${slug}: ${res.status}`); if (res.status === 429) break; continue }
    writeFileSync(join(PAGES, `${slug}.html`), await res.text(), 'utf8')
    if ((i + 1) % 50 === 0) console.log(`  ${i + 1}/${todo.length}`)
    await new Promise((r) => setTimeout(r, delayMs))
  }
}

async function loadItems(itemsPath, game = 'poe2') {
  if (itemsPath) return JSON.parse(readFileSync(itemsPath, 'utf8'))
  const cache = join(CACHE, `${game}-items.json`)
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'))
  const url = `https://poe.kakaogames.com/api/${game === 'poe2' ? 'trade2' : 'trade'}/data/items`
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`거래소 아이템 목록을 받지 못했습니다: ${res.status} ${url}`)
  const json = await res.json()
  mkdirSync(CACHE, { recursive: true })
  writeFileSync(cache, JSON.stringify(json), 'utf8')
  return json
}

async function main() {
  const argv = process.argv.slice(2)
  const arg = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback }
  const game = arg('--game', 'poe2')
  if (!SITE[game]) { console.error(`모르는 게임: ${game}`); process.exit(1) }
  GAME = game
  PAGES = join(CACHE, SITE[game].dir, 'pages')
  SITE_HOST = SITE[game].host
  const listPath = arg('--list', join(CACHE, SITE[game].dir, 'unique-item.kr.html'))
  const minMatch = Number(arg('--min-match', '85'))
  if (!Number.isFinite(minMatch)) { console.error(`--min-match 값이 숫자가 아닙니다: ${arg('--min-match', '')}`); process.exit(1) }
  // PoE1 은 목록이 없어도 기존 표에 더하기만 할 수 있다 — 기존 고유는 손대지 않는다
  const extend = arg('--extend', null)
  const addOnly = game === 'poe1' && extend && !existsSync(listPath)
  if (!addOnly && !existsSync(listPath)) {
    console.error(`고유 목록 HTML 이 없습니다: ${listPath}\n  ${SITE_HOST}/kr/Unique_item 페이지를 저장해 이 경로에 두세요.`)
    process.exit(1)
  }

  const listHtml = addOnly ? '' : readFileSync(listPath, 'utf8')
  const { cards, mutated } = parseUniquePage(listHtml)
  const slugs = uniqueSlugs(listHtml)
  const previous = extend ? JSON.parse(readFileSync(extend, 'utf8')).u : []
  const items = await loadItems(arg('--items', null), game)
  // 기존 표가 변형 하나만 고정처럼 적은 것 — 개별 페이지로 다시 읽는다(장대한 파장은 주얼마다 셋 가운데 하나)
  if (game === 'poe1') for (let i = previous.length - 1; i >= 0; i--) if (previous[i].n === '장대한 파장') previous.splice(i, 1)
  const missing = game === 'poe1' ? missingUniques(items, [...cards.map((c) => ({ n: c.name, b: c.base })), ...previous.map((e) => tradeNamed(e, items))]) : []
  const lockUniques = missing.length ? new Map(JSON.parse(readFileSync(join(resolveLockedGameDataRoot({ startDir: here }), game, 'uniques/json/uniques.json'), 'utf8')).map((x) => [x.name.kr.trim(), x])) : new Map()
  for (const m of missing) if (lockUniques.has(m.name.trim())) slugs.set(`${m.name}\u0000${m.base}`, slugOfName(lockUniques.get(m.name.trim()).name.en))
  if (argv.includes('--fetch-pages')) await fetchPages(slugs)
  const statsPayload = await loadStats(game, arg('--stats', null))
  const indexes = tradeIndexes(statsPayload)
  STATS = { payload: statsPayload, skill: indexes[SKILL_GROUP], indexes }
  const affixes = JSON.parse(readFileSync(join(here, '..', 'src', 'lib', `statAffixes.${game}.json`), 'utf8'))
  const baseMap = JSON.parse(readFileSync(join(here, '..', 'src', 'lib', BASE_MAP_FILE[game]), 'utf8'))
  const tradeUniques = new Set()
  const legacyUniques = new Set() // 더 떨어지지 않는 유산 — 매물이 옛 값 그대로라 베이스의 지금 값을 씌우지 않는다
  for (const g of items.result ?? []) for (const e of g.entries ?? []) if (e.name && e.disc === 'legacy') legacyUniques.add(`${e.name}\u0000${e.type}`)
  for (const g of items.result ?? []) for (const e of g.entries ?? []) if (e.flags?.unique && e.name) tradeUniques.add(`${e.name}\u0000${e.type}`)
  // 매물 관찰(있으면) — 형제 가족을 가릴 때 비고유 속성 풀은 빼야 한다(「화염 저항」↔「냉기 저항」은 고유의 무작위가 아니다)
  // 저장소에 싣는다(scripts/data/) — 캐시에 두면 다음 빌드가 이 개선을 조용히 잃는다
  const observedPath = join(here, 'data', `observed-${game}.json`)
  const observed = existsSync(observedPath) ? JSON.parse(readFileSync(observedPath, 'utf8')) : null
  const allEntries = (statsPayload.result ?? []).flatMap((g) => g.entries ?? []).filter((e) => typeof e?.id === 'string' && typeof e.text === 'string')
  const regular = new Set()
  for (const v of Object.values(affixes)) for (const k of ['p', 's']) for (const id of v?.[k] ?? []) regular.add(id)
  const observedReport = []

  const counts = { hidden: 0 }
  const u = []
  const noClass = new Set()
  const notInTrade = []
  const mfDiffers = []
  const pagePools = [] // 개별 페이지에 「속성 부여」 표가 있던 고유
  const pageExtra = [] // 자리에도 변형에도 안 쓴 표 — 사람이 볼 목록
  const names = passiveNames(game) // 매물 관찰의 영문 키스톤 이름 찾기와 풀 이름 한글화에 함께 쓴다
  FIXED_TEMPLATES = statDictTemplates(game)
  const baseBlocks = baseImplicitBlocks(loadBases(game))
  // 삿된 속성 문구 → 그 속성이 (어느 고유 카드에서든) 대신하는 고정 줄 문구들 — 카드에 바뀌는 줄이 빈 경우의 추론용(foulbornLines)
  const swapByMod = new Map()
  for (const c of mutated.values()) {
    if (!c.partial) continue
    c.mutated.forEach((mod, k) => {
      const set = swapByMod.get(mod.join('\n')) ?? new Set()
      for (const b of c.replaces?.[k] ?? []) set.add(b.join('\n'))
      swapByMod.set(mod.join('\n'), set)
    })
  }
  // 목록에 베이스 하나만 실린 고유의 다른 베이스 변형 — 개별 페이지 카드에서, 거래소 고유 목록에 있는 이름·베이스만 더한다
  const allCards = []
  for (const card of cards) {
    allCards.push(card)
    const slug = slugs.get(`${card.name}\u0000${card.base}`)
    const pagePath = slug ? join(PAGES, `${slug}.html`) : null
    if (!pagePath || !existsSync(pagePath)) continue
    for (const v of pageVariants(readFileSync(pagePath, 'utf8'), card.name)) {
      const k = `${card.name}\u0000${v.base}`
      if (!tradeUniques.has(k) || cards.some((c) => c.name === card.name && c.base === v.base) || allCards.some((c) => c.name === card.name && c.base === v.base)) continue
      allCards.push({ name: card.name, base: v.base, corrupted: card.corrupted, implicit: v.implicit, explicit: v.explicit, slug })
    }
  }
  // 1.0 목록에서 빠진 고유는 개별 카드 또는 lock 판 게임 데이터로 보충한다.
  // 이름과 베이스는 반드시 거래소에서 가져온다. 유산·룬숙련 등 변형에 기본판 속성을 복사하지 않는다.
  if (extend && game === 'poe2') {
    const pages = {
      '푸른혀': 'Bluetongue', '춤추는 수도승': 'The_Dancing_Dervish',
      '시간에 잊힌 존재': 'Forgotten_By_Time', '기억된 이야기들': 'The_Remembered_Tales', '반신의 미덕': 'Demigods_Virtue',
    }
    const root = resolveLockedGameDataRoot({ startDir: here })
    const uniques = JSON.parse(readFileSync(join(root, game, 'uniques/json/uniques.json'), 'utf8'))
    const blocks = mods => (mods ?? []).map(m => m.lines.flatMap(l => l.text?.kr
      ? [l.text.kr.replace(/(\d+(?:\.\d+)?)~(\d+(?:\.\d+)?)/g, '($1-$2)')] : [])).filter(lines => lines.length)
    const known = new Set([...previous.map(e => e.n + '\u0000' + e.b), ...allCards.map(c => c.name + '\u0000' + c.base)])
    for (const g of items.result) for (const { name, type: base, flags, disc } of g.entries) {
      if (!flags?.unique || !name || known.has(name + '\u0000' + base) || name === '윈드리퍼' || disc || name === '미완성' || /^룬(?:숙련|벼림) /.test(base)) continue
      const slug = Object.hasOwn(pages, name) ? pages[name] : null
      const variant = slug && pageVariants(readFileSync(join(PAGES, slug + '.html'), 'utf8'), name).find(v => v.base === base)
      const mods = uniques.find(e => e.name.kr === name)?.mods
      const card = cards.find(c => c.name.replaceAll(' ', '') === name.replaceAll(' ', '') && c.base === base)
      allCards.push({ implicit: blocks(mods?.implicits), explicit: blocks(mods?.explicits), ...(variant ?? card), name, base })
    }
    // 거래소의 윈드리퍼는 대궁이다. 이중날개 활의 기본 속성은 가져오지 않는다.
    const wind = cards.find(c => c.name === '윈드리퍼')
    if (wind && wind.base !== '대궁' && tradeUniques.has('윈드리퍼\u0000대궁')) allCards.push({ ...wind, base: '대궁', implicit: [] })
  }
  // PoE1 — 목록이 싣지 않는 고유. 개별 페이지 → lock 판 게임 데이터 순으로 찾는다. 페이지는 지금 값인데 게임 데이터의 고유 파일은
  // 옛 변형이 섞여 47/154개가 달랐다(2026-12-23 대조). 둘 다 없으면 매물에서 본 속성(observed-poe1.json)만, 그것도 없으면 이름만 싣는다.
  const noSource = []
  const fromLock = []
  for (const { name, base, legacy } of missing) {
    const key = `${name}\u0000${base}`
    const slug = slugs.get(key)
    const file = slug ? join(PAGES, `${slug}.html`) : null
    const page = file && existsSync(file) ? pageVariants(readFileSync(file, 'utf8'), name, base).find((v) => v.base === base) : null
    const lock = lockUniques.get(name.trim())
    const fromPage = page && (page.explicit.some((l) => l.some((t) => !HIDDEN.test(t))) || page.pool)
    const usable = !fromPage && lock?.mods?.explicits?.length && missing.filter((m) => m.name === name).length === 1 && !previous.some((e) => e.n.trim() === name.trim()) // 게임 데이터 고유에는 베이스 이름이 없다 — 베이스가 하나인 이름만
    if (!fromPage && !usable) noSource.push(`${name} (${base})${observed?.uniques?.[key] ? ' — 매물' : ''}`)
    if (usable) fromLock.push(name)
    const src = fromPage ? page : usable ? { implicit: modBlocks(lock.mods.implicits), explicit: modBlocks(lock.mods.explicits) } : { implicit: [], explicit: [] }
    // 기본 속성을 못 적은 자료는 매물(타락 제외)의 것으로 — 「무거운 화살통」은 같은 이름의 베이스가 둘이라 게임 데이터로 못 고른다.
    // 유산뿐인 고유도 매물이 이긴다 — 페이지는 지금 베이스의 값을 적는데 새 매물이 나올 수 없다.
    // 그 밖에 매물 대부분이 페이지와 다른 기본 속성이면(베이스가 바뀌기 전 매물 — 시간 왜곡 · 바위 폭포) 「매물에서 본 속성」으로 함께 싣는다.
    const seen = observed?.uniques?.[key]?.i ?? []
    const replace = seen.length && (legacy || !src.implicit.length)
    allCards.push({ name, base, corrupted: false, own: true, implicit: replace ? seen.map((x) => x.t.split('\n')) : src.implicit, seenImplicit: replace ? [] : seen, explicit: src.explicit, pool: src.pool, slug })
  }
  if (missing.length) console.log(`목록에 없는 고유 ${missing.length}개 더함 — 게임 데이터만 ${fromLock.length}: ${fromLock.join(' · ')} / 페이지·게임 데이터 없음 ${noSource.length}: ${noSource.join(' · ')}`)
  for (const card of allCards) {
    if (extend && !tradeUniques.has(`${card.name}\u0000${card.base}`)) continue
    const c = classOfBase(card.base, baseMap, affixes, game)
    if (!c) noClass.add(card.base)
    if (!tradeUniques.has(`${card.name}\u0000${card.base}`)) notInTrade.push(`${card.name} (${card.base})`)
    const pool = poolOf(affixes, c)
    const entry = { n: card.name, b: card.base, c: c ?? null }
    if (card.corrupted) entry.x = 1
    const explicitIndex = indexes[GROUP_OF_CLASS[c] ?? EXPLICIT_GROUP]
    const cult = mutated.get(card.name)
    const slug = card.slug ?? slugs.get(`${card.name}\u0000${card.base}`)
    const pagePath = slug ? join(PAGES, `${slug}.html`) : null
    PAGE = pagePath && existsSync(pagePath) ? parsePagePool(readFileSync(pagePath, 'utf8'), card.name, slug) : null
    PAGE_USED.page = false
    DESECRATED_D = affixes[c]?.d ?? null
    // 기본 속성(고정) 자리에는 개별 페이지 표를 쓰지 않는다 — 그 표는 명시 속성 풀이다. 합성 고리 5종의
    // 「[One to three random synthesis implicit modifiers]」 에 전령 명시 풀이 고정 id 로 붙었다(독립 검토 2026-11-17)
    const pageForExplicit = PAGE
    PAGE = null
    const i = uniqueLines(linesOf(card.own || legacyUniques.has(`${card.name}\u0000${card.base}`) ? card.implicit : freshImplicits(card.implicit, baseBlocks.get(card.base)), indexes[IMPLICIT_GROUP], pool, counts))
    PAGE = pageForExplicit
    const f = linesOf(fixCard(card.name, card.explicit), explicitIndex, pool, counts)
    if (card.pool) f.push({ t: '무작위 속성', k: 'r', r: card.pool.pick, p: linesOf(card.pool.lines, explicitIndex, pool, counts) })
    if (PAGE?.length && PAGE_IS_POOL.has(card.name)) {
      f.push(pagePoolLine(PAGE, { indexes, explicitIndex, pool, desecrated: false }))
      PAGE_USED.page = true
    }
    const m = cult?.partial ? foulbornLines(cult, f, { explicitIndex, pool, counts, swapByMod }) : linesOf(cult?.mutated ?? [], explicitIndex, pool, counts)
    if (card.seenImplicit?.length) i.push({ t: '매물에서 본 속성', k: 'r', o: 1, p: card.seenImplicit.map(({ h, t, lo, hi }) => ({ t, id: h, ...(lo != null ? { v: [[lo, hi]] } : {}) })) })
    if (i.length) entry.i = i
    if (f.length) entry.f = f
    if (m.length) entry.m = m
    if (cult && !cult.partial) {
      const mf = linesOf(cult.explicit, explicitIndex, pool, { hidden: 0 })
      const same = mf.length === f.length && mf.every((l) => f.some((x) => x.t === l.t))
      if (!same && mf.length) { entry.mf = mf; mfDiffers.push(card.name) }
    }
    if (PAGE?.length) {
      const how = PAGE_USED.page ? 'slot' : applyUnusedPage(entry, PAGE, { indexes, explicitIndex, pool, desecrated: false })
      pagePools.push(`${card.name} ${PAGE.length}(${how ?? '안 씀'})`)
      if (how === 'skip') pageExtra.push(`== ${card.name} (${card.base})\n${PAGE.map((r) => `   ${r.t.replace(/\n/g, ' / ')}`).join('\n')}`)
    }
    const obs = observed?.uniques?.[`${card.name}\u0000${card.base}`]
    const got = obs ? applyObserved(entry, obs, { entries: allEntries, regular, names }) : null
    if (got && (got.sibling.length || got.slot.length || got.extra || got.filled)) observedReport.push(`${card.name}: 형제 ${got.sibling.join(' · ') || 0} / 자리 ${got.slot.join(',') || 0} / 채움 ${got.filled} / 매물 속성 ${got.extra}`)
    u.push(entry)
  }
  if (extend) {
    const byKey = new Map(u.map(e => [e.n + '\u0000' + e.b, e]))
    const kept = []
    for (const before of previous) {
      const entry = game === 'poe1' ? tradeNamed(before, items) : before
      const key = entry.n + '\u0000' + entry.b
      // 새 목록에 있는 고유는 새 값이 이긴다. 없는 것만 이전 표에서 이어 쓴다(부위는 현재 베이스로 다시 연결).
      if (!tradeUniques.has(key) || byKey.has(key)) continue
      kept.push(`${entry.n} (${entry.b})`)
      if (game === 'poe1') { byKey.set(key, entry); continue }
      const next = { ...entry, c: classOfBase(entry.b, baseMap, affixes, game) ?? entry.c }
      // 함양판의 고정 줄은 1.0 부터 뺀다 — 매물에서 함양이 지우는 줄이 매번 달라(2026-12-23, 고유 6개 60건) 「함양 시 사라짐」이 틀린다
      delete next.mf
      // 기본 속성은 게임 데이터의 베이스 값으로 새로 고친다. 스킬 부여·호신부 슬롯 줄은 베이스 데이터에 없으므로 그대로 둔다.
      const blocks = legacyUniques.has(key) ? null : baseBlocks.get(entry.b)
      if (blocks) {
        const i = [...(entry.i ?? []).filter((l) => l.t.startsWith(GRANTED) || l.t.startsWith('호신부 슬롯')), ...linesOf(blocks, indexes[IMPLICIT_GROUP], poolOf(affixes, next.c), counts)]
        delete next.i
        if (i.length) next.i = i
      }
      byKey.set(key, next)
    }
    // 더하기만 할 때는 기존 순서를 지키고 새 고유를 뒤에 붙인다
    const order = addOnly ? new Map(previous.map((e) => tradeNamed(e, items)).map((e, i) => [e.n + '\u0000' + e.b, i])) : null
    u.splice(0, u.length, ...(order ? [...byKey.entries()].sort((a, b) => (order.get(a[0]) ?? Infinity) - (order.get(b[0]) ?? Infinity) || 0).map((x) => x[1]) : byKey.values()))
    console.log(`새 자료가 없어 이전 표를 그대로 둔 고유 ${kept.length}개${addOnly ? '' : `: ${kept.join(' · ')}`}`)
  }
  // PoE1 — 문구로 못 이은 줄을 게임 데이터의 속성 규칙으로 잇는다(이전 표에서 이어 쓴 고유도 함께)
  if (game === 'poe1') {
    const root = join(resolveLockedGameDataRoot({ startDir: here }), game)
    const matcher = createRuleMatcher(decodeRules(JSON.parse(readFileSync(join(root, 'stat-rules.json'), 'utf8'))), allEntries)
    const gameUniques = new Map(JSON.parse(readFileSync(join(root, 'uniques/json/uniques.json'), 'utf8')).map((x) => [x.name.kr.trim(), x]))
    const done = {}
    for (const e of u) {
      const mods = gameUniques.get(e.n.trim())?.mods?.explicits ?? []
      // 표 형식 문구가 먼저 — modBlocks 는 최솟값이 0 인 줄(평형의 분광기 「0~3」)을 버리므로 원문도 함께 준다
      const report = fillFromRules(e, matcher, [...modBlocks(mods).map((b) => b.join('\n')), ...mods.flatMap((m) => m.lines.map((l) => l.text?.kr).filter(Boolean))])
      for (const [k, list] of Object.entries(report)) (done[k] ??= []).push(...list.map((t) => `${e.n}: ${t.replace(/\n/g, ' / ')}`))
    }
    console.log(`게임 규칙으로 이음: 한 줄 ${done.one.length} · 갈라진 줄 ${done.joined.length} · 목록에서 하나 ${done.pool.length} · 깨진 문구 ${done.lock.length} · 영문 ${done.korean.length} · 겹친 스킬 줄 뺌 ${done.dropped.length} · 바로잡음 ${done.fixed.length} → scripts/.cache/unique-rule-ids.txt`)
    writeFileSync(join(CACHE, 'unique-rule-ids.txt'), Object.entries(done).map(([k, list]) => `== ${k}\n${list.join('\n')}`).join('\n') + '\n', 'utf8')
  }
  // 기본 속성이 게임 데이터의 베이스와 다른 고유 — 목록이 낡았거나 고유가 따로 가진 것이라 사람이 본다
  const idsOf = (lines) => new Set(lines.filter((l) => !l.t.startsWith(GRANTED)).map((l) => l.id ?? l.alt?.join('+') ?? l.t))
  const implicitDiff = u.filter((e) => {
    const blocks = baseBlocks.get(e.b)
    if (!blocks) return false
    const want = idsOf(linesOf(blocks, indexes[IMPLICIT_GROUP], poolOf(affixes, e.c), { hidden: 0 }))
    const have = idsOf(e.i ?? [])
    return [...want].some((k) => !have.has(k)) || [...have].some((k) => !want.has(k))
  }).map((e) => `${e.n} (${e.b}): ${(e.i ?? []).map((l) => l.t).join(' / ') || '없음'} ↔ ${(baseBlocks.get(e.b) ?? []).flat().join(' / ') || '없음'}`)
  const koNames = koreanizePoolNames(u, names)
  console.log(`풀 이름 한국어로: ${koNames}줄`)
  const orphanMutated = [...mutated.keys()].filter((n) => !cards.some((c) => c.name === n))

  const stat = (key) => {
    const lines = u.flatMap((e) => e[key] ?? []).filter((l) => l.k !== 'r')
    const one = lines.filter((l) => l.id).length
    const alt = lines.filter((l) => l.alt).length
    const withValue = lines.filter((l) => (l.id || l.alt) && l.v).length
    return { lines: lines.length, one, alt, none: lines.length - one - alt, withValue, rate: lines.length ? (one + alt) / lines.length * 100 : 100 }
  }
  const sf = stat('f'), sm = stat('m'), si = stat('i')
  const out = join(here, '..', 'src', 'lib', `uniqueMods.${game}.json`)
  const body = JSON.stringify({ u })
  writeFileSync(out, body + '\n', 'utf8')

  const unmatched = u.flatMap((e) => ['i', 'f', 'm'].flatMap((k) => (e[k] ?? []).filter((l) => !l.id && !l.alt && l.k !== 'r').map((l) => `[${k}] ${e.n}: ${l.t.replace(/\n/g, ' / ')}`)))
  writeFileSync(join(CACHE, 'unique-unmatched.txt'), unmatched.join('\n') + '\n', 'utf8')

  const fmt = (s) => `${s.lines}줄 → 조건 하나 ${s.one} · 후보 여럿 ${s.alt} · 못 이음 ${s.none} (${s.rate.toFixed(1)}%) · 값 읽음 ${s.withValue}`
  console.log(`고유 ${u.length}개 (바알 함양 ${mutated.size}개)`)
  console.log(`  고정 속성 : ${fmt(sf)}`)
  console.log(`  함양 속성 : ${fmt(sm)}`)
  console.log(`  기본 속성 : ${fmt(si)}`)
  const randomLines = u.flatMap((e) => ['f', 'm', 'mf'].flatMap((k) => (e[k] ?? []).filter((l) => l.k === 'r').map((l) => ({ e, l }))))
  const poolRows = randomLines.flatMap(({ l }) => l.p ?? [])
  console.log(`  무작위 풀 자리 : ${u.filter((e) => (e.f ?? []).some((l) => l.k === 'r')).length}개 고유 · 자리 ${randomLines.length}줄 중 풀 있음 ${randomLines.filter(({ l }) => l.p?.length).length}` +
    ` · 풀 속성 ${poolRows.length}개 중 조건 이음 ${poolRows.filter((p) => p.id || p.alt || p.all).length}`)
  const noPool = randomLines.filter(({ l }) => !l.p?.length).map(({ e, l }) => `${e.n}: ${l.t}`)
  if (noPool.length) console.log(`  ⚠ 풀을 못 정한 자리: ${noPool.join(' · ')}`)
  console.log(`  개별 페이지 「속성 부여」 표: ${pagePools.length}개 고유 (${pagePools.join(', ')})`)
  writeFileSync(join(CACHE, 'unique-page-extra.txt'), pageExtra.join('\n') + '\n', 'utf8')
  if (pageExtra.length) console.log(`  싣지 않은 표 ${pageExtra.length}개: scripts/.cache/unique-page-extra.txt`)
  if (observed) {
    console.log(`  매물 관찰(${observed.at ?? '?'}): 고유 ${Object.keys(observed.uniques ?? {}).length}개 중 반영 ${observedReport.length}개 → scripts/.cache/unique-observed-applied.txt`)
    writeFileSync(join(CACHE, 'unique-observed-applied.txt'), observedReport.join('\n') + '\n', 'utf8')
  }
  writeFileSync(join(CACHE, 'unique-pool-unmatched.txt'), randomLines.flatMap(({ e, l }) => (l.p ?? []).filter((p) => !p.id && !p.alt && !p.all).map((p) => `${e.n} [${l.t}] ${p.t.replace(/\n/g, ' / ')}`)).join('\n') + '\n', 'utf8')
  console.log(`  숨은 줄(뺌) : ${counts.hidden}`)
  if (noClass.size) console.log(`  ⚠ 유형을 정하지 못한 베이스 ${noClass.size}개: ${[...noClass].join(', ')}`)
  if (notInTrade.length) console.log(`  ⚠ 거래소 고유 목록에 없는 이름·베이스 ${notInTrade.length}개: ${notInTrade.join(', ')}`)
  if (implicitDiff.length) console.log(`  ⚠ 기본 속성이 게임 데이터의 베이스와 다른 고유 ${implicitDiff.length}개(고유 ↔ 베이스):\n    ${implicitDiff.join('\n    ')}`)
  if (orphanMutated.length) console.log(`  ⚠ 본 목록에 없는 바알 함양 고유: ${orphanMutated.join(', ')}`)
  if (mfDiffers.length) console.log(`  함양 카드의 고정 속성이 본 목록과 다른 고유 ${mfDiffers.length}개(mf 로 따로 실음): ${mfDiffers.join(', ')}`)
  console.log(`  타락 고유 : ${u.filter((e) => e.x).length}개`)
  console.log(`  못 이은 줄 목록: scripts/.cache/unique-unmatched.txt`)
  console.log(`→ ${out} (${(body.length / 1024).toFixed(0)}KB, gzip ${(gzipSync(body).length / 1024).toFixed(0)}KB)`)
  if (sf.rate < minMatch) {
    console.error(`고정 속성 매칭률 ${sf.rate.toFixed(1)}% 가 기준 ${minMatch}% 보다 낮습니다 — 거래소 문구나 poe2db 구조가 바뀌었을 수 있습니다.`)
    process.exit(1)
  }
}

if (process.argv[1] && process.argv[1].endsWith('build-unique-table.mjs')) {
  main().catch((err) => { console.error(err); process.exit(1) })
}

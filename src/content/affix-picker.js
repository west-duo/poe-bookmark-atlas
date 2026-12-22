// src/content/affix-picker.js
// 「+ 능력치 필터 추가」 글자 옆 「속성 목록」 칩과, 누르면 뜨는 글래스 시트.
//
// 넣을 곳은 기본으로 **누른 칩의 그룹**이다 — 따로 고르게 하면 엉뚱한 그룹에 넣는 실수가 생긴다(시안 A, 2026-09-15).
// 행에 「필수」·「후보」 를 표시하면 그 속성만 조건에 맞는 그룹으로 간다(stat-adder.js 가 그룹을 찾거나 만든다).
// 디자인: 글래스 시안 1번(가운데 시트) + 트리거는 티어 칩 모양(사용자 결정 2026-09-15).
// 실제로 넣는 일은 MAIN world 의 stat-adder.js 가 한다. 이 파일은 DOM 과 사용자 선택만 다룬다.

import { createPreparedAffixFilter, affixPicksOf, uniquePicks, allAffixItems, SPECIAL_POOLS } from '../lib/affixList.js'
import { groupByCategory } from '../lib/affixCategory.js'
import { bindPageTip, hidePageTip } from './page-tip.js'
import { buildTypeDoll } from './affix-type-doll.js'
import { createUniquePane } from './unique-pane.js'
import { createAffixBand, el, numField, numText, betaChip } from './affix-picker-dom.js'
import { mutationWords } from '../lib/mutationWords.js'
import { uniqueMiscFilters } from '../lib/uniqueList.js'
import { MULTI_TIP, MULTI_HINT_HTML } from './multiHint.js'
import { baseImplicitIds } from '../lib/basePicks.js'
import { createBasePane } from './base-pane.js'
import { baseGroupsOf } from '../lib/affixList.js'
import { DEFENCE_TYPES, WEAPON_FIELDS, gearKindOf, gearFilters, defenceStatsOf } from '../lib/gearPresets.js'
import { parseWeight, parseWeightMin } from '../lib/weightSum.js'

export const AFFIX_BTN_CLASS = 'ba-affix-btn'
export const AFFIX_POP_CLASS = 'ba-affix-pop'
const CHIP_ROW_CLASS = 'ba-affix-chiprow'
/** 「속성 목록」 칩 아이콘 — 투어 예시 카드도 같은 것을 쓴다. */
export const AFFIX_CHIP_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M3 8h10M3 12h6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'
const ADD_PLACEHOLDERS = ['능력치 필터 추가', 'Add Stat Filter']
// 종류 묶음은 개수와 상관없이 펼친 채 시작한다(사용자 요청 2026-12-14). 전에는 80개를 넘으면 접었는데(2026-09-15 주얼 313개 때문),
// 접두어 70·접미어 141 처럼 탭마다 펼침이 달라 보였다. 긴 목록은 머리 줄 「모두 접기」로 한 번에 접는다.

/** 화면의 「+ 능력치 필터 추가」 입력칸 — 그룹마다 하나다. */
export function statAddInputs(root) {
  return [...root.querySelectorAll('input.multiselect__input')].filter((input) => {
    const ph = input.getAttribute('placeholder') || ''
    return ADD_PLACEHOLDERS.some((p) => ph.includes(p))
  })
}

/** 두 world 가 같은 그룹을 가리키는 표식. MAIN world 는 DOM 만 공유한다. */
export function groupToken(group) {
  if (!group.dataset.baGroupToken) {
    group.dataset.baGroupToken = 'g' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
  }
  return group.dataset.baGroupToken
}

/**
 * 그룹마다 칩을 한 번만 붙인다. 화면이 다시 그려져 사라지면 다음 호출에서 되살아난다.
 *
 * 자리는 **추가 줄(「+ 능력치 필터 추가」) 바로 아래의 별도 줄**이다(사용자 요청 2026-09-16).
 * 거쳐 온 자리: 헤더 제목 뒤(밑줄에 붙어 간격이 없었다) → 줄 오른쪽 끝(드롭다운 화살표와 겹쳤다) →
 * 글자 오른쪽(글자 폭을 재서 두었는데 창 폭이 바뀌면 글자를 덮었다).
 * 추가 줄은 그룹 본문의 마지막 자식이고 거래소는 새 행을 그 앞에 끼우므로, 그 뒤에 둔 줄은 행 순서를 흩뜨리지 않는다.
 * @param {ParentNode} root
 * @param {{onOpen:(group:HTMLElement, button:HTMLButtonElement)=>void}} ctx
 * @returns {number} 붙어 있는 칩 수
 */
export function attachAffixButtons(root, { onOpen }) {
  let count = 0
  for (const input of statAddInputs(root)) {
    const group = input.closest('.filter-group')
    const bar = input.closest('.filter')
    if (!group || !bar) continue
    count++
    let row = bar.nextElementSibling?.classList.contains(CHIP_ROW_CLASS) ? bar.nextElementSibling : null
    if (!row) {
      // 화면이 다시 그려져 줄이 떨어져 나갔으면 옛 줄을 치우고 새로 붙인다
      group.querySelectorAll('.' + CHIP_ROW_CLASS).forEach((old) => old.remove())
      row = document.createElement('div')
      row.className = CHIP_ROW_CLASS
      bar.after(row)
    }
    let btn = row.querySelector(':scope > .' + AFFIX_BTN_CLASS)
    if (!btn) {
      btn = document.createElement('button')
      btn.type = 'button'
      btn.className = AFFIX_BTN_CLASS
      btn.innerHTML = `${AFFIX_CHIP_ICON}<span>속성 목록</span>`
      btn.dataset.tip = '이 아이템 유형에 붙는 속성을 보고 골라서\n이 그룹에 바로 넣어요'
      bindPageTip(btn, { placement: 'below' })
      btn.setAttribute('aria-haspopup', 'dialog')
      // 거래소 드롭다운이 mousedown 으로 열리므로 여기서 끊는다 — 안 끊으면 칩을 누를 때 목록이 같이 열린다.
      btn.addEventListener('mousedown', (e) => e.stopPropagation())
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        onOpen(group, btn)
      })
      row.appendChild(btn)
    }
  }
  return count
}

/** 사용자에게 보여 줄 그룹 이름 — 「그룹 2 · 숫자」. 번호는 능력치 그룹끼리의 위→아래 순서다. */
export function groupLabel(root, group) {
  const groups = [...new Set(statAddInputs(root).map((i) => i.closest('.filter-group')).filter(Boolean))]
  const n = groups.indexOf(group) + 1
  // 제목 요소 안에 도움말 문단(`div.filter-tip`)이 숨어 있다 — textContent 로 읽으면 그 문장이 통째로 딸려 온다
  // (2026-09-15 라이브: 「그룹 1 · 숫자 '최소' 및 '최대' 조건을…」). 제목 자신의 글자만 읽는다.
  const titleEl = group.querySelector('.filter-group-header .filter-title')
  const title = titleEl
    ? [...titleEl.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim()
    : ''
  return [n > 0 ? `그룹 ${n}` : '이 그룹', title].filter(Boolean).join(' · ')
}

/** 그룹 안 능력치 행의 이름 텍스트 요소들. 넣을 그룹에 이미 있는 능력치를 막는 데 쓴다. */
export function groupRowTitles(group) {
  return [...group.querySelectorAll('.filter-group-body .filter-title')]
}

let openPop = null

export function closeAffixPopover() {
  if (openPop) openPop.close()
}

// 「후보」 예시 — 처음 보는 사람도 한 번에 알도록 결과를 찾음·빠짐으로 보여 준다(사용자 요청 2026-09-16)
const OR_EXAMPLE = '예) 화염·냉기·번개 저항 3개를 후보로 두고 「2개 이상」으로 정하면\n' +
  '3개 중에 2개만 붙어 있어도 찾아요. 어떤 2개인지는 상관없어요.\n' +
  '  ○ 화염 + 냉기 → 찾아요\n' +
  '  ○ 냉기 + 번개 → 찾아요\n' +
  '  ○ 화염 + 번개 → 찾아요\n' +
  '  ○ 화염 + 냉기 + 번개 (3개 모두) → 찾아요\n' +
  '  × 화염 하나만 → 1개뿐이라 빠져요'

const ROLES = [
  { key: 'and', label: '필수', tip: '필수 — 선택한 속성이 모두 붙은 아이템을 찾아요\n거래소 「모두 만족」 그룹에 넣어요(없으면 새로 만들어요)' },
  { key: 'or', label: '후보', tip: '후보 — 선택한 속성 후보 중 정한 개수 이상인 아이템을 찾아요\n몇 개 이상인지는 접두어·접미어 제목 줄에서 정해요\n(접두어·접미어마다 거래소 「개수」 그룹에 넣어요)\n\n' + OR_EXAMPLE },
]
// 화면에서는 AND·OR 대신 「필수·후보」라고 부른다(사용자 결정 2026-09-16) — AND·OR 를 모르는 사람도 읽히게.
// 내부 역할 키(and·or)와 거래소 그룹 방식(모두 만족·개수)은 그대로다.
const OR_WORD = '후보'
// 고른 속성은 언제나 필수·OR 중 하나다 — 「표시 없음 = 누른 그룹」은 그룹 방식에 따라 결과가 달라져 없앴다(사용자 결정 2026-09-16).
const DEFAULT_ROLE = 'or'

/**
 * 한 아이템에 붙는 접두어·접미어 최대 개수 — OR 「최소 몇 개」를 고를 수 있는 위쪽 끝(사용자 제공 2026-09-16).
 * 장비 3 · 주얼 2 · 플라스크·호신부 1.
 */
export function affixLimitOf(cls) {
  if (cls === 'Jewel' || cls === 'AbyssJewel' || cls === 'ClusterJewel') return 2
  // 팅크(PoE1)도 플라스크처럼 마법까지만 나와 접두·접미 1개씩이다
  if (cls === 'LifeFlask' || cls === 'ManaFlask' || cls === 'HybridFlask' || cls === 'UtilityFlask' || cls === 'Tincture') return 1
  return 3
}
const SOURCE_LABEL = { prefix: '접두', suffix: '접미', corrupted: '타락' }
// 값을 열어 둔 줄 — 띠마다 뜻이 다르다(스킬 부여: 레벨 · 수치 없는 속성: 넣을 값 없음 · 값 직접 입력: 베이스마다 값이 달라 티어 없음)
const OPEN_TEXT = {
  skill: ['레벨 직접 입력', '레벨은 거래소 칸에 직접 넣어요'],
  flag: ['수치 없음', '붙어 있기만 하면 걸려요 — 넣을 값이 없어요'],
  manual: ['값 직접 입력', '베이스마다 수치가 달라 티어를 정하지 않았어요 — 값은 거래소 칸에 직접 넣어요'],
}
const openLabel = (item) => (OPEN_TEXT[item.pool] ?? OPEN_TEXT.skill)[0]
const openTip = (item) => (OPEN_TEXT[item.pool] ?? OPEN_TEXT.skill)[1]
// 서판 — 남은 사용 횟수는 거래소 「유사」 조건 하나로 종류와 상관없이 걸린다(「사용 횟수 #회 남음(서판)」, 2026-09-23 목록 확인).
// 서판 8종 모두 새것은 10회(게임 데이터 implicits 「잔여 사용 횟수 10회」).
const TABLET_CLASS = 'TowerAugmentation'
const TABLET_USES_ID = 'pseudo.pseudo_number_of_uses_remaining'
const TABLET_USES_MAX = 10
// 접히는 공급원 띠 — 에센스·훼손된·합금. 일반 속성보다 드물게 찾으므로 접은 채 시작한다.
const BAND_POOLS = SPECIAL_POOLS.filter((p) => p.sided)
/** 목록 안에서 유일한 표식 — affixListFor 가 붙인 key, 없으면 출처와 id 로 만든다. */
// 고른 것의 키는 **거래소 조건(id)** 이다. 기본·에센스·메커니즘 풀의 같은 속성은 모두 explicit.* 한 조건이라
// 한 줄을 고르면 나머지 줄도 함께 체크된다(사용자 결정 2026-09-16). 훼손된(desecrated.*)·타락(enchant.*)은 id 가 달라 따로 간다.
const keyOf = (item) => item.id
const TABS = [
  { key: 'all', label: '전체' },
  { key: 'prefix', label: '접두어' },
  { key: 'suffix', label: '접미어' },
  { key: 'corrupted', label: '타락' },
]

/**
 * 시트를 연다. 이미 열린 것은 닫는다.
 * @param {object} args
 * @param {HTMLElement} args.anchor 누른 칩
 * @param {string} args.title 넣을 그룹 이름
 * @param {string} args.subtitle 설명 (레벨 등)
 * @param {{status:string, prefix:object[], suffix:object[], corrupted?:object[]}} args.list 지금 유형의 affixListFor 결과
 * @param {Array<{cls:string, label:string}>} [args.classes] 유형 칩 — 누르면 그 유형의 목록을 본다
 * @param {string|null} [args.currentClass]
 * @param {(cls:string, bases:string[]|null)=>object} [args.listForClass] 유형·베이스 칩을 눌렀을 때 그 목록
 * @param {(cls:string)=>Array<{id:string,label:string}>} [args.basesForClass] 유형의 베이스 칩(없으면 빈 배열)
 * @param {(cls:string)=>object[]} [args.baseImplicits] 유형의 베이스별 고정 속성(baseImplicitsFor) — 있으면 「원하는 베이스만」 줄이 뜬다
 * @param {(picks:Array<{id:string, value:{min?:number,max?:number}|null, role:'and'|'or'|'or:prefix'|'or:suffix'|'or:skill'|'or:base'}>, meta:{classes:Array<string|null>, orMin:Record<string,number>})=>Promise<void>|void} args.onAdd
 *   meta.classes — 고른 속성이 온 유형(중복 없음, 넣는 순서). 유형 없이 본 목록이면 null 이 들어간다.
 *   meta.orMin — OR 역할별 「최소 몇 개」(그룹을 만들 때 개수 칸에 넣는다)
 * @param {{baseByClass?:Record<string,string|string[]>, emphasis?:boolean}} [args.prefs]
 *   emphasis — 하단 안내·선택 요약을 강조하고 바뀔 때 짧게 움직인다(기본 켬, 패널 ⚙ 설정에서 끈다)
 * @param {'poe1'|'poe2'} [args.game] 종류 묶음 이름의 게임 표기(PoE1 에는 정신력·호신부가 없다)
 * @param {{u:object[]}|null} [args.uniques] 고유 아이템 속성 표(uniqueMods) — 있으면 머리에 「비고유 | 고유」 전환이 생긴다
 * @param {(entry:object)=>object[]} [args.corruptionForUnique] 고른 고유의 베이스에 맞는 타락 속성 줄
 * @param {'normal'|'unique'} [args.startMode] 처음 보일 모드 — 지금 검색이 고유 검색이면 부르는 쪽이 'unique' 로 연다
 * @param {(sel:{unique:object, items:Array<{id:string, value:{min?:number,max?:number}|null, role:string, mutated:boolean, corrupted:boolean}>})=>Promise<void>|void} [args.onAddUnique]
 * @param {(entry:object, opts?:{fresh?:boolean})=>Promise<{status:'ok'|'empty'|'rate'|'error', data?:object, at?:number, wait?:number}>} [args.observeUnique]
 *   「매물에서 속성 더 찾기」 — 없으면 단추를 그리지 않는다
 */
export function openAffixPopover({ anchor, title, subtitle, list, classes = [], currentClass = null, listForClass, basesForClass, baseImplicits = null, onAdd, prefs = {}, onPrefs, uniques = null, corruptionForUnique, startMode = 'normal', onAddUnique, observeUnique = null, game = 'poe2' }) {
  // 사용자 설정 — 창을 닫았다 열어도 남는다(부르는 쪽이 저장한다)
  //   baseByClass  유형마다 마지막에 고른 베이스들(주얼 → [루비, 에메랄드] …). 1.2.1 까지는 글자 하나로 저장했다
  const settings = { baseByClass: { ...(prefs.baseByClass ?? {}) }, emphasis: prefs.emphasis !== false }
  const savePrefs = () => { try { onPrefs?.({ baseByClass: { ...settings.baseByClass } }) } catch (_) { /* 저장 실패는 화면에 영향 없음 */ } }
  /** 유형의 기억한 베이스 — 지금 그 유형에 없는 베이스면 잊는다. */
  const rememberedBases = (cls) => {
    const saved = [(cls && settings.baseByClass[cls]) || []].flat()
    if (!saved.length || !basesForClass) return null
    const ids = basesForClass(cls).map((b) => b.id).filter((id) => saved.includes(id))
    return ids.length ? ids : null
  }
  closeAffixPopover()
  const doc = anchor.ownerDocument
  const scrim = el(doc, 'div', 'ba-affix-scrim')
  const pop = el(doc, 'div', AFFIX_POP_CLASS)
  pop.dataset.game = game
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-modal', 'true')
  pop.setAttribute('aria-label', `${title}에 속성 넣기`)
  pop.classList.toggle('is-emphasis', settings.emphasis)

  // ── 머리: 제목 · 탭 · 검색 · 닫기 ──
  const head = el(doc, 'div', 'ba-affix-head')
  const titles = el(doc, 'div', 'ba-affix-titles')
  const subEl = el(doc, 'div', 'ba-affix-sub', subtitle)
  titles.append(el(doc, 'div', 'ba-affix-title', `${title}에 넣기`), subEl)
  const tabs = el(doc, 'div', 'ba-affix-tabs')
  tabs.setAttribute('role', 'tablist')
  const tabBtns = TABS.map((t) => {
    const b = el(doc, 'button', 'ba-affix-tab')
    b.type = 'button'
    b.dataset.tab = t.key
    b.setAttribute('role', 'tab')
    tabs.appendChild(b)
    return { ...t, el: b }
  })
  const searchWrap = el(doc, 'label', 'ba-affix-search')
  searchWrap.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
  const search = el(doc, 'input', 'ba-affix-search-input')
  search.type = 'search'
  search.placeholder = '속성 검색 · 여러 개는 쉼표(,)로'
  search.setAttribute('aria-label', '속성 검색')
  searchWrap.appendChild(search)
  const closeBtn = el(doc, 'button', 'ba-affix-close', '✕')
  closeBtn.type = 'button'
  closeBtn.setAttribute('aria-label', '닫기')
  // 종류 묶음을 한 번에 접고 펴는 단추 — 묶음 머리를 하나씩 누르지 않게(사용자 요청 2026-12-14). 고유 모드·빈 목록에서는 숨긴다.
  const allFoldBtn = el(doc, 'button', 'ba-affix-allfold')
  allFoldBtn.type = 'button'
  allFoldBtn.hidden = true
  // 「비고유 | 고유」 — 고유는 속성이 아이템마다 정해져 있어 목록 짜임이 다르다(시안 B: 이름 목록 + 상세, 사용자 결정 2026-09-23)
  const canUnique = !!uniques && typeof onAddUnique === 'function'
  const MW = mutationWords(game)
  let mode = canUnique && startMode === 'unique' ? 'unique' : 'normal'
  const modeSeg = el(doc, 'div', 'ba-affix-mode')
  modeSeg.setAttribute('role', 'group')
  modeSeg.setAttribute('aria-label', '희귀도')
  const modeBtns = [['normal', '비고유'], ['unique', '고유']].map(([key, label]) => {
    const b = el(doc, 'button', 'ba-affix-mode-btn', label)
    b.type = 'button'
    b.dataset.mode = key
    b.addEventListener('click', () => {
      if (mode === key) return
      mode = key
      search.value = ''
      multiHint.hidden = false
      render()
      refresh()
      search.focus({ preventScroll: true })
    })
    modeSeg.appendChild(b)
    return b
  })
  head.append(titles)
  if (canUnique) head.append(modeSeg)
  head.append(tabs, allFoldBtn, searchWrap, closeBtn)
  pop.appendChild(head)
  // 「여러 개는 , 또는 |」 안내 — 검색칸 바로 아래 오른쪽 줄. 머리(탭·검색·닫기)의 반응형 배치를 건드리지 않게 따로 둔다.
  // 검색하는 동안은 숨긴다(미러 아틀라스와 같다). | 입력법은 우리 툴팁으로.
  const multiHint = el(doc, 'div', 'ba-multi-hint ba-affix-multi-hint')
  multiHint.innerHTML = MULTI_HINT_HTML
  multiHint.dataset.tip = MULTI_TIP
  bindPageTip(multiHint, { placement: 'below' })
  pop.appendChild(multiHint)
  const uniquePane = canUnique ? createUniquePane(doc, {
    table: uniques, onChange: () => refresh(), observe: observeUnique, game,
    corruptionForUnique: game === 'poe2' ? corruptionForUnique : null,
  }) : null

  // ── 유형 선택 — 장비창 모양(시안 A, 사용자 결정 2026-09-16). 유형을 고르면 접혀 목록에 자리를 내준다. ──
  const pickClass = (cls) => {
    if (!listForClass) return
    doll.setOpen(false)
    if (cls === current.cls) return
    const bases = rememberedBases(cls)
    current = { cls, bases, list: listForClass(cls, bases) }
    gear = { ...NO_GEAR } // 장비 조건은 부위마다 뜻이 달라 유형을 바꾸면 비운다
    render()
    refresh()
  }
  const doll = buildTypeDoll(doc, classes, { onPick: pickClass, game })
  // 이미 유형이 정해진 채 열면 접어서 시작한다 — 먼저 보여야 할 것은 속성 목록이다
  doll.setOpen(!currentClass)
  if (classes.length) pop.appendChild(doll.el)

  // ── 베이스 칩 줄 — 한 유형 안에서 베이스마다 붙는 속성이 갈리는 곳(주얼: 루비·에메랄드·사파이어·다이아몬드·오래된 …) ──
  // 유형이 바뀔 때마다 다시 그린다. 베이스가 없는 유형이면 줄을 숨긴다.
  const baseRow = el(doc, 'div', 'ba-affix-bases')
  baseRow.setAttribute('role', 'group')
  baseRow.setAttribute('aria-label', '베이스')
  pop.appendChild(baseRow)

  // ── 원하는 베이스만 — 베이스마다 고정 속성을 보고 고른다(사용자 요청 2026-12-22). 고정 속성이 베이스를 가르는 유형에서만 뜬다 ──
  // 고른 베이스는 그 유형의 것이라 유형을 바꾸면 비운다(장비 조건과 같다). 속성을 고르지 않아도 이것만 넣을 수 있다.
  const NO_BASES = []
  const basePane = createBasePane(doc, { onChange: () => refresh() })
  pop.appendChild(basePane.el)
  const baseListOf = () => (baseImplicits && current.cls ? baseImplicits(current.cls) : NO_BASES)
  // 후보로도 고를 수 있는 고정 속성(PoE1 타락) — 그것만 든 개수 그룹은 베이스 그룹인지 타락 후보 그룹인지 id 로 가를 수 없다
  const candidateIds = (node, out = new Set()) => {
    if (Array.isArray(node)) node.forEach((x) => candidateIds(x, out))
    else if (typeof node === 'string') out.add(node)
    else if (node && typeof node === 'object') Object.values(node).forEach((x) => candidateIds(x, out))
    return out
  }
  const basesPicked = () => (mode === 'unique' ? null : basePane.picked())

  // ── 장비 조건 줄 — 방어구는 방어 유형(장비 필터 방어 수치), 공격 무기는 피해·DPS 최소값(사용자 요청 2026-12-14). 규칙은 lib/gearPresets.js ──
  // 속성을 고르지 않아도 이 조건만 「넣기」로 넣을 수 있다. 거래소의 장비 필터(PoE2)에 들어간다.
  const NO_GEAR = { defence: null, ar: '', ev: '', es: '', damage: '', pdps: '', edps: '' }
  let gear = { ...NO_GEAR }
  const gearRow = el(doc, 'div', 'ba-affix-gear')
  gearRow.setAttribute('role', 'group')
  gearRow.setAttribute('aria-label', '장비 조건')
  pop.appendChild(gearRow)
  const gearPicked = () => (mode === 'unique' ? null : gearFilters(current.cls, gear, game))
  /** 이름 + 테마 숫자칸 하나 — 값을 바꾸면 요약만 다시 그린다(칸은 그대로 두어 포커스가 남는다) */
  const gearNum = (key, label) => {
    const f = numField(doc, { value: gear[key], placeholder: '최소', label: `${label} 최소`, step: 10, className: 'ba-num--gold' })
    f.input.dataset.field = key
    f.input.addEventListener('input', () => { gear = { ...gear, [key]: numText(f.input) }; refresh() })
    const box = el(doc, 'label', 'ba-affix-gear-num')
    box.append(el(doc, 'span', 'ba-affix-gear-name', label), f.el)
    return box
  }
  const renderGear = () => {
    gearRow.innerHTML = ''
    const kind = mode === 'unique' ? null : gearKindOf(current.cls, game)
    gearRow.hidden = !kind
    if (!kind) return
    const label = el(doc, 'span', 'ba-affix-gear-label', kind === 'defence' ? '방어 유형' : '무기 최소')
    label.dataset.tip = kind === 'defence'
      ? '거래소 「장비 필터」의 방어 수치로 베이스를 골라요\n고른 수치는 최소값(비우면 1 이상), 나머지는 0 으로 넣어요\n예) 회피 → 회피 1 이상 · 방어도 0 · 에너지 보호막 0\n수치를 적으면 그 값 이상인 아이템만 찾아요'
      : '거래소 「장비 필터」의 피해·물리 DPS·원소 DPS 최소값으로 넣어요\n비워 둔 칸은 넣지 않아요'
    bindPageTip(label, { placement: 'below' })
    gearRow.appendChild(label)
    if (kind === 'defence') {
      const chips = []
      const nums = el(doc, 'span', 'ba-affix-gear-nums')
      const paintChips = () => {
        for (const { b, key } of chips) {
          const on = (gear.defence ?? null) === key
          b.classList.toggle('is-on', on)
          b.setAttribute('aria-pressed', String(on))
        }
      }
      // 고른 유형의 수치 칸만 — 유형을 바꿀 때만 다시 만든다(칩은 그대로 두어 키보드 포커스가 남는다)
      const paintNums = () => {
        nums.innerHTML = ''
        for (const s of defenceStatsOf(gear.defence)) nums.appendChild(gearNum(s.key, s.label))
        nums.hidden = !nums.childElementCount
      }
      for (const c of [{ key: null, label: '상관없음' }, ...DEFENCE_TYPES]) {
        const b = el(doc, 'button', 'ba-affix-gear-chip', c.label)
        b.type = 'button'
        b.addEventListener('click', () => {
          if ((gear.defence ?? null) === c.key) return
          gear = { ...gear, defence: c.key, ar: '', ev: '', es: '' }
          paintChips()
          paintNums()
          refresh()
        })
        chips.push({ b, key: c.key })
        gearRow.appendChild(b)
      }
      gearRow.appendChild(nums)
      paintChips()
      paintNums()
      return
    }
    for (const f of WEAPON_FIELDS) gearRow.appendChild(gearNum(f.key, f.label))
  }

  const body = el(doc, 'div', 'ba-affix-body')
  pop.appendChild(body)

  // ── 가중 합계 줄 — 「가중 합계」를 켜면 체크한 속성을 거래소 「가중 합계」 그룹 하나에 넣는다(사용자 요청 2026-12-14) ──
  // 속성마다 가중치(비우면 1)를 곱해 더한 합이 「합계 최소」 이상인 아이템을 찾는다. 필수·후보·티어 값은 쓰지 않는다.
  const BETA_TIP = '────────\n베타 기능이에요 — 결과가 이상하면 거래소의 「가중 합계」 그룹을 확인하고 알려 주세요'
  let weightOn = false
  let weightMin = ''
  const weights = new Map() // 선택 키 → 가중치 칸 글자
  const weightViews = new Map() // 선택 키 → { el, input }
  const weightRow = el(doc, 'div', 'ba-affix-wsum')
  weightRow.setAttribute('role', 'group')
  weightRow.setAttribute('aria-label', '가중 합계')
  weightRow.hidden = true
  const weightLabel = el(doc, 'span', 'ba-affix-wsum-label', '가중 합계')
  // 베타 — 실제 거래소에서 가중 합계 그룹이 바르게 채워지는지 아직 충분히 확인하지 못했다(검증 원장 #168, 사용자 결정 2026-12-15)
  weightLabel.appendChild(betaChip(doc))
  weightLabel.dataset.tip = '체크한 속성마다 「수치 × 가중치」를 더해, 그 합이 합계 최소 이상인 아이템을 찾아요\n가중치를 비우면 1 · 음수면 감점이에요\n예) 화염·냉기·번개 저항 각 1, 합계 최소 100 → 세 저항 합이 100 이상\n예) 생명력 1 · 에너지 보호막 0.5 → 생존력을 한 점수로\n' + BETA_TIP
  bindPageTip(weightLabel, { placement: 'below' })
  const weightList = el(doc, 'span', 'ba-affix-wsum-list')
  const weightEmpty = el(doc, 'span', 'ba-affix-wsum-empty', '합칠 속성을 체크하세요')
  const weightMinField = numField(doc, { value: '', placeholder: '없음', label: '가중 합계 최소', step: 1, min: null, className: 'ba-num--weight' })
  weightMinField.input.addEventListener('input', () => { weightMin = numText(weightMinField.input); refresh() })
  const weightMinBox = el(doc, 'label', 'ba-affix-wsum-min')
  weightMinBox.append(el(doc, 'span', 'ba-affix-wsum-min-name', '합계 최소'), weightMinField.el)
  weightRow.append(weightLabel, weightList, weightEmpty, weightMinBox)
  pop.appendChild(weightRow)
  /** 체크한 속성마다 가중치 칸 — 이미 있는 칸은 그대로 둔다(치는 중에 다시 만들면 포커스가 빠진다) */
  const paintWeight = () => {
    weightRow.hidden = !weightOn || mode === 'unique'
    if (weightRow.hidden) return
    const keys = [...selected.keys()]
    for (const [k, v] of weightViews) if (!selected.has(k)) { v.el.remove(); weightViews.delete(k); weights.delete(k) }
    for (const k of keys) {
      let v = weightViews.get(k)
      if (!v) {
        const text = selected.get(k).item.text
        const box = el(doc, 'span', 'ba-affix-wsum-item')
        const name = el(doc, 'span', 'ba-affix-wsum-name', text)
        name.title = text
        const f = numField(doc, { value: weights.get(k) ?? '', placeholder: '1', label: `${text} 가중치`, step: 1, min: null, className: 'ba-num--weight' })
        f.input.addEventListener('input', () => { weights.set(k, numText(f.input)); f.el.classList.toggle('is-bad', parseWeight(weights.get(k)) == null); refresh() })
        box.append(name, el(doc, 'span', 'ba-affix-wsum-x', '×'), f.el)
        v = { el: box, input: f.input }
        weightViews.set(k, v)
        weightList.appendChild(v.el) // 새 칸만 붙인다 — 이미 붙은 칸을 다시 붙이면 떼었다 붙는 사이 포커스가 빠진다(독립 검토)
      }
    }
    weightEmpty.hidden = keys.length > 0
  }

  // ── 발: 안내 · 개수 · 해제 · 넣기 ──
  const foot = el(doc, 'div', 'ba-affix-foot')
  // 안내 — 지금 할 일을 말한다(고르기 전 / 고른 뒤). 강조가 켜져 있으면 칩 모양으로 띄우고, 문구가 바뀔 때만 한 번 반짝인다.
  const hint = el(doc, 'div', 'ba-affix-legend')
  hint.setAttribute('aria-live', 'polite')
  hint.innerHTML = '<svg class="ba-affix-legend-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l1.6 4.1 4.4.3-3.4 2.8 1.1 4.3L8 10.6 4.3 13l1.1-4.3L2 5.9l4.4-.3z" fill="currentColor"/></svg>'
  const hintText = el(doc, 'span', 'ba-affix-legend-text')
  hint.appendChild(hintText)
  const countEl = el(doc, 'span', 'ba-affix-count')
  const clearBtn = el(doc, 'button', 'ba-affix-clear', '선택 해제')
  clearBtn.type = 'button'
  const addBtn = el(doc, 'button', 'ba-affix-add')
  addBtn.type = 'button'
  const weightBtn = el(doc, 'button', 'ba-affix-wsum-toggle', '가중 합계')
  weightBtn.type = 'button'
  weightBtn.setAttribute('aria-pressed', 'false')
  weightBtn.appendChild(betaChip(doc))
  weightBtn.setAttribute('aria-label', '가중 합계 (베타)')
  weightBtn.dataset.tip = '켜면 체크한 속성을 거래소 「가중 합계」 그룹 하나로 넣어요\n속성마다 가중치를 정하고, 합이 최소 이상인 아이템을 찾아요\n' + BETA_TIP
  bindPageTip(weightBtn, { placement: 'above' })
  weightBtn.addEventListener('click', () => {
    weightOn = !weightOn
    weightBtn.classList.toggle('is-on', weightOn)
    weightBtn.setAttribute('aria-pressed', String(weightOn))
    refresh()
  })
  foot.append(hint, countEl, weightBtn, clearBtn, addBtn)
  pop.appendChild(foot)

  // item.key → { index: 고른 값(-1 = 빈칸), role, item } — 유형을 바꿔도 고른 것은 남는다.
  // id 가 아니라 key(풀:id)로 쥔다 — 같은 능력치가 일반과 에센스에 함께 있다.
  const selected = new Map()
  let affixFinder = null // 현재 그린 탭·부위·베이스의 행만
  let rows = [] // {item, row, box, pills, roles}
  let sections = [] // {el, rows, setOpen, startOpen}
  let bands = [] // 공급원 띠 {el, rows, setOpen, startOpen}
  let bulks = [] // 「OR 전체」 단추 {btn, rowsOf}
  let tab = 'all'
  let sectionsOpen = true // 종류 묶음을 펼친 채 그리나 — 「모두 접기/펼치기」가 바꾸고, 탭·유형을 바꿔도 남는다
  // 서판 남은 사용 횟수 최소(0 = 넣지 않음) — 서판 8종 모두 새것은 10회. 서판 유형을 보고 있을 때만 들어간다.
  let tabletUses = 0
  const usesOn = () => current.cls === TABLET_CLASS && tabletUses > 0
  /** 서판 목록 맨 위 — 「남은 사용 횟수 최소 N회」. 값만 바꾸고 요소는 다시 만들지 않는다(포커스가 빠지지 않게). */
  function usesRow() {
    const row = el(doc, 'div', 'ba-affix-uses')
    row.append(el(doc, 'span', 'ba-affix-uses-name', '남은 사용 횟수'), el(doc, 'span', 'ba-affix-uses-min', '최소'))
    const val = el(doc, 'b', 'ba-affix-ormin-val')
    val.setAttribute('aria-live', 'polite')
    const note = el(doc, 'span', 'ba-affix-uses-note')
    const step = (d, text, label) => {
      const b = el(doc, 'button', 'ba-affix-ormin-step', text)
      b.type = 'button'
      b.setAttribute('aria-label', `남은 사용 횟수 최소 ${label}`)
      b.addEventListener('click', (ev) => {
        ev.preventDefault()
        tabletUses = Math.min(Math.max(0, tabletUses + d), TABLET_USES_MAX)
        paint()
        refresh()
      })
      return b
    }
    const dec = step(-1, '−', '줄이기')
    const inc = step(1, '+', '늘리기')
    const paint = () => {
      val.textContent = String(tabletUses)
      dec.disabled = tabletUses <= 0
      inc.disabled = tabletUses >= TABLET_USES_MAX
      row.classList.toggle('is-on', tabletUses > 0)
      note.textContent = tabletUses > 0 ? `회 이상인 서판만 찾아요` : `회 · 0 이면 넣지 않아요 (새 서판은 ${TABLET_USES_MAX}회)`
    }
    row.append(dec, val, inc, note)
    paint()
    return row
  }
  let current = { cls: currentClass, bases: null, list }
  {
    // 이미 유형이 정해진 채 열었으면 그 유형에서 마지막에 고른 베이스로 시작한다
    const bases = rememberedBases(currentClass)
    if (bases && listForClass) current = { cls: currentClass, bases, list: listForClass(currentClass, bases) }
  }

  const renderBases = () => {
    baseRow.innerHTML = ''
    const bases = basesForClass && current.cls ? basesForClass(current.cls) : []
    baseRow.hidden = !bases.length
    if (!bases.length) return
    // 여러 개 고를 수 있다(사용자 요청 2026-12-23). 낱개 칩은 누를 때마다 더하고 빼며, 묶음 칩은 그 묶음으로 맞춘다.
    // 고른 칩은 묶음으로 골랐어도 켜 둔다 — 다음에 누르면 더해질지 빠질지 보여야 한다(독립 검토). 다 빼면 「모든 베이스」다.
    const same = (a, b) => (a === null || b === null ? a === b : a.length === b.length && a.every((id) => b.includes(id)))
    const wholes = [{ label: '모든 베이스', ids: null }, ...baseGroupsOf(bases)]
    const choose = (ids, index) => {
      const next = ids?.length ? bases.filter((b) => ids.includes(b.id)).map((b) => b.id) : null
      if (same(next, current.bases) || !listForClass) return
      current = { cls: current.cls, bases: next, list: listForClass(current.cls, next) }
      if (next) settings.baseByClass[current.cls] = next
      else delete settings.baseByClass[current.cls]
      savePrefs()
      render()
      baseRow.querySelectorAll('.ba-affix-base')[index]?.focus({ preventScroll: true }) // 칩을 새로 그려 초점이 사라진다
    }
    const chip = (label, on, index, idsOnClick, cls = '') => {
      const b = el(doc, 'button', 'ba-affix-base' + cls, label)
      b.type = 'button'
      b.classList.toggle('is-on', on)
      b.setAttribute('aria-pressed', String(on))
      b.addEventListener('click', () => choose(idsOnClick(), index))
      baseRow.appendChild(b)
    }
    wholes.forEach((w, i) => chip(w.label, same(w.ids, current.bases), i, () => w.ids, ' is-whole'))
    bases.forEach((c, i) => {
      const picked = current.bases ?? []
      const on = picked.includes(c.id)
      chip(c.label, on, wholes.length + i, () => (on ? picked.filter((id) => id !== c.id) : [...picked, c.id]))
    })
    baseRow.appendChild(el(doc, 'span', 'ba-affix-base-hint', '여러 개 고를 수 있어요'))
  }

  // ── OR 최소 개수 ──
  /**
   * 고른 것이 들어갈 OR 그룹 — 접두어·접미어는 각자 개수 그룹이다(타락처럼 접두·접미가 없는 것은 따로 한 그룹).
   * 「모두 한 그룹」 방식은 두지 않는다 — 요청이 오면 그때 설정으로 연다(사용자 결정 2026-09-16).
   */
  // 스킬 부여도 따로 한 그룹이다 — 타락 후보와 한 개수 그룹에 섞이면 「둘 중 하나」가 돼 뜻이 바뀐다(독립 검토 2026-09-17).
  // 수치 없는 속성(flag)·값 직접 입력(manual) 띠도 각자 그룹이다 — 스킬 군 주얼 특출 패시브는 한 아이템에 여럿 붙는다(독립 검토 2026-11-16)
  const OWN_OR_SOURCES = new Set(['prefix', 'suffix', 'skill', 'flag', 'manual'])
  const orGroupOf = (p) => {
    const src = p.side ?? p.item.source
    return p.role === 'or' && OWN_OR_SOURCES.has(src) ? `or:${src}` : p.role
  }
  const orMinPicked = new Map() // 그룹 키 → 사용자가 고른 최소 개수(없으면 1)
  // 접두·접미가 없는 OR(타락)은 따로 한 그룹이다 — 이름은 그 그룹이 전부 타락일 때만 붙인다
  const OR_GROUP_LABEL = { 'or:prefix': '접두어', 'or:suffix': '접미어', 'or:skill': '스킬 부여', 'or:flag': '수치 없는 속성', 'or:manual': '값 직접 입력' }
  const orLabel = (g) => OR_GROUP_LABEL[g]
    ?? ([...selected.values()].filter((p) => orGroupOf(p) === 'or').every((p) => p.item.source === 'corrupted') ? '타락' : '')
  /**
   * 그룹마다 고를 수 있는 최대 — 고른 개수와 한 아이템에 붙을 수 있는 개수 중 작은 쪽.
   * 접두·접미 그룹은 유형 한도(장비 3 · 주얼 2 · 플라스크·호신부 1), 타락처럼 접두·접미가 없는 속성은 한 아이템에 하나다.
   */
  const orGroups = () => {
    const out = new Map()
    for (const p of selected.values()) {
      const g = orGroupOf(p)
      if (!g.startsWith('or')) continue
      const e = out.get(g) ?? { count: 0, limit: 1 }
      e.count++
      // 타락·스킬 부여는 한 아이템에 하나. 수치 없는·값 직접 입력 띠는 접두·접미에 걸쳐 있어 접두+접미 한도까지
      if (g === 'or:prefix' || g === 'or:suffix') e.limit = Math.max(e.limit, affixLimitOf(p.cls))
      if (g === 'or:flag' || g === 'or:manual') e.limit = Math.max(e.limit, affixLimitOf(p.cls) * 2)
      out.set(g, e)
    }
    for (const e of out.values()) e.max = Math.max(1, Math.min(e.count, e.limit))
    return out
  }
  const orMinOf = (g, max) => Math.min(Math.max(1, orMinPicked.get(g) ?? 1), max)
  // 스테퍼는 그 그룹이 보이는 자리마다 둔다 — 접두어·접미어 열 머리(띠마다), 한쪽 탭의 맨 위, 타락 띠 맨 위(사용자 요청 2026-09-16).
  // 그룹은 띠를 가리지 않고 하나라 모든 자리가 같은 값을 보인다. 값만 바꾸고 요소는 다시 만들지 않는다 —
  // 누를 때마다 다시 만들면 포커스가 빠지고 떠 있던 툴팁이 남는다. 목록을 다시 그릴 때(render) 자리를 새로 모은다.
  let orMinViews = []
  const orMinView = (g) => {
    const box = el(doc, 'span', 'ba-affix-ormin-item')
    box.dataset.group = g
    box.hidden = true
    // 툴팁은 이름에만 — 상자 전체에 걸면 옆 단추를 덮는다. 이름 글자는 그릴 때마다 정한다(타락만 고른 그룹인지가 바뀐다).
    const name = el(doc, 'span', 'ba-affix-ormin-name')
    bindPageTip(name, { placement: 'below' })
    const step = (d, text) => {
      const btn = el(doc, 'button', 'ba-affix-ormin-step', text)
      btn.type = 'button'
      btn.dataset.step = String(d)
      btn.dataset.dir = d > 0 ? '늘리기' : '줄이기'
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        const e = orGroups().get(g)
        if (!e) return
        orMinPicked.set(g, Math.min(Math.max(1, orMinOf(g, e.max) + d), e.max))
        paintOrMin()
      })
      return btn
    }
    const view = { g, box, name, val: el(doc, 'b', 'ba-affix-ormin-val'), of: el(doc, 'span', 'ba-affix-ormin-of'), dec: step(-1, '−'), inc: step(1, '+') }
    view.val.setAttribute('aria-live', 'polite')
    box.append(name, view.dec, view.val, view.inc, view.of)
    orMinViews.push(view)
    return box
  }
  const paintOrMin = () => {
    const groups = orGroups()
    for (const v of orMinViews) {
      const e = groups.get(v.g)
      v.box.hidden = !e
      if (!e) continue
      const n = orMinOf(v.g, e.max)
      const label = orLabel(v.g) ? `${orLabel(v.g)} ${OR_WORD}` : OR_WORD
      v.name.textContent = `${label} 중 최소`
      for (const b of [v.dec, v.inc]) b.setAttribute('aria-label', `${label} 최소 개수 ${b.dataset.dir}`)
      v.val.textContent = String(n)
      v.of.textContent = `/ ${e.count}`
      v.dec.disabled = n <= 1
      v.inc.disabled = n >= e.max
      v.name.dataset.tip = `${label} ${e.count}개 중 ${n}개 이상인 아이템을 찾아요\n한 아이템에 붙을 수 있는 수(${e.limit})보다 크게 할 수 없어요\n띠(기본·에센스 …)를 가리지 않고 한 그룹으로 들어가요\n\n${OR_EXAMPLE}`
    }
  }

  const refresh = () => {
    if (mode === 'unique') { refreshUnique(); return }
    const picks = [...selected.values()]
    const gp = gearPicked()
    const bp = basesPicked()
    const weightable = weightOn ? [...selected.keys()].filter((k) => parseWeight(weights.get(k) ?? '') != null).length : picks.length
    const n = weightable + (usesOn() ? 1 : 0) + (gp ? 1 : 0) + (bp?.count ?? 0)
    const parts = [] // { kind, text } — 칩 하나씩
    if (bp) parts.push({ kind: 'base', text: `베이스 ${bp.count}`, tip: `${bp.names.join(', ')}\n이 베이스들만 찾아요${bp.together ? ` · 고정 속성이 같은 ${bp.together}종도 같이 나와요` : ''}` })
    if (gp) for (const t of gp.labels) parts.push({ kind: 'value', text: t, tip: `${t} — 거래소 「${gp.req ? '요구사항' : '장비 필터'}」에 넣어요` })
    if (usesOn()) parts.push({ kind: 'value', text: `남은 횟수 ${tabletUses}+`, tip: `남은 사용 횟수가 ${tabletUses}회 이상인 서판을 찾아요` })
    paintWeight()
    if (weightOn && picks.length) {
      const wmin = parseWeightMin(weightMin)
      const bad = [...selected.keys()].filter((k) => parseWeight(weights.get(k) ?? '') == null).length
      parts.push({ kind: 'weight', text: wmin != null ? `가중 합계 ≥ ${wmin}` : '가중 합계',
        tip: `${picks.length}개의 「수치 × 가중치」 합이 ${wmin != null ? `${wmin} 이상인` : '있는'} 아이템을 찾아요${bad ? `\n가중치가 0이거나 숫자가 아닌 ${bad}개는 넣지 않아요` : ''}` })
    }
    const valued = weightOn ? 0 : picks.filter((p) => p.index >= 0).length
    const must = weightOn ? 0 : picks.filter((p) => p.role === 'and').length
    if (valued) parts.push({ kind: 'value', text: `값 ${valued}`, tip: `${valued}개는 고른 티어 값까지 채워 넣어요\n나머지는 값 칸을 비워 둬요` })
    if (must) parts.push({ kind: 'and', text: `필수 ${must}`, tip: `필수 ${must}개가 모두 붙은 아이템을 찾아요` })
    // OR 은 들어갈 그룹(접두·접미·타락)대로 센다
    const by = { 'or:prefix': 0, 'or:suffix': 0, 'or:skill': 0, or: 0 }
    if (!weightOn) for (const p of picks) { const g = orGroupOf(p); if (g in by) by[g]++ }
    for (const g of ['or:prefix', 'or:suffix', 'or:skill', 'or']) {
      if (!by[g]) continue
      const e = orGroups().get(g)
      const name = `${orLabel(g) ? orLabel(g) + ' ' : ''}${OR_WORD}`
      parts.push({ kind: orLabel(g) === '타락' ? 'or-corrupted' : 'or', text: `${name} ${by[g]}`,
        tip: `${name} ${by[g]}개 중 ${e ? orMinOf(g, e.max) : 1}개 이상인 아이템을 찾아요` })
    }
    paintBulks()
    paintOrMin()
    paintSummary(n, parts)
    paintHint(n)
    addBtn.textContent = n ? `${n}개 넣기` : '넣기'
    addBtn.disabled = n === 0
    clearBtn.hidden = n === 0
  }
  // ── 하단: 선택 요약 칩 · 안내 ──
  const reduceMotion = () => { try { return doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches } catch (_) { return false } }
  const moving = () => settings.emphasis && !reduceMotion()
  const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
  const chipOf = new Map() // 칩 종류+글머리 → 요소 (새로 생긴 칩만 등장 효과를 준다)
  let lastCount = 0
  /** 선택 요약 — 숫자 배지 + 역할 색 칩. 문장은 화면 읽기용으로 따로 둔다. */
  const paintSummary = (n, parts) => {
    const sentence = n ? `${n}개 선택${parts.length ? ' · ' + parts.map((x) => x.text).join(' · ') : ''}` : '넣을 속성을 체크하세요'
    countEl.dataset.summary = sentence
    countEl.innerHTML = ''
    const sr = el(doc, 'span', 'ba-affix-sr', sentence)
    if (!n) {
      countEl.append(sr)
      countEl.appendChild(el(doc, 'span', 'ba-affix-count-empty', '아직 고른 속성이 없어요')).setAttribute('aria-hidden', 'true')
      chipOf.clear()
      lastCount = 0
      return
    }
    const total = el(doc, 'span', 'ba-affix-count-total')
    total.setAttribute('aria-hidden', 'true')
    const num = el(doc, 'b', 'ba-affix-count-n', String(n))
    total.append(num, '개 선택')
    countEl.append(sr, total)
    const seen = new Map()
    for (const x of parts) {
      const key = `${x.kind}|${x.text.replace(/\s*\d+$/, '')}`
      const chip = el(doc, 'span', 'ba-affix-sum-chip', x.text)
      chip.dataset.kind = x.kind
      chip.setAttribute('aria-hidden', 'true')
      if (x.tip) { chip.dataset.tip = x.tip; bindPageTip(chip, { placement: 'below' }) }
      countEl.appendChild(chip)
      if (moving() && !chipOf.has(key) && typeof chip.animate === 'function') {
        chip.animate([{ opacity: 0, transform: 'scale(0.92)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 180, easing: EASE_OUT })
      }
      seen.set(key, chip)
    }
    chipOf.clear()
    for (const [k, v] of seen) chipOf.set(k, v)
    // 개수가 바뀌면 배지가 한 번 톡 — 체크가 받아들여졌다는 대답이다
    if (n !== lastCount && moving() && typeof num.animate === 'function') {
      num.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 160, easing: EASE_OUT })
    }
    lastCount = n
  }
  /** 고유 모드의 발 — 고른 고유 이름 · 필수/후보/함양 개수. */
  function refreshUnique() {
    const sel = uniquePane?.picks()
    const items = sel?.items ?? []
    // 조건이 둘로 갈리는 줄은 조건 둘을 넣지만 사용자에게는 한 줄이다 — 개수는 줄로 센다
    const lines = (pred) => new Set(items.filter(pred).map((p) => p.line ?? p.id)).size
    const must = lines((p) => p.role === 'and' || p.role.startsWith('or:alt'))
    const or = lines((p) => p.role === 'or')
    const n = must + or
    const parts = []
    const mut = lines((p) => p.mutated)
    const requiresMutation = uniqueMiscFilters(items)?.mutated === 'true'
    // 줄을 고르지 않았어도 보고 있는 고유 하나는 이름만 넣을 수 있다
    const only = sel ? null : uniquePane?.current() ?? null
    const unique = sel?.unique ?? only
    if (unique) parts.push({ kind: 'unique', text: unique.n, tip: `${unique.n} · ${unique.b}\n넣으면 아이템 검색칸·유형·희귀도(고유)도 이 아이템에 맞춰요` })
    if (must) parts.push({ kind: 'and', text: `필수 ${must}`, tip: `필수 ${must}개가 모두 붙은 매물을 찾아요` })
    if (or) parts.push({ kind: 'or', text: `후보 ${or}`, tip: `후보 ${or}개 중 하나 이상 붙은 매물을 찾아요` })
    if (mut) parts.push({ kind: 'mutated', text: `${MW.short} ${mut}`, tip: requiresMutation ? `기타 필터 「${MW.filter}: 예」도 함께 켜요` : `${MW.short} 속성을 후보에 포함해요` })
    paintSummary(n, parts)
    paintHint(n, requiresMutation)
    addBtn.textContent = n ? `${n}개 넣기` : only ? '이 고유만 넣기' : '넣기'
    addBtn.disabled = n === 0 && !only
    clearBtn.hidden = n === 0
  }
  let hintState = null
  /** 안내 — 고르기 전에는 고르는 법, 고른 뒤에는 넣는 법. 상태가 바뀔 때만 반짝인다. */
  const paintHint = (n, mutated = false) => {
    const state = `${mode}|${n ? 'picked' : 'empty'}|${mutated}|${weightOn}`
    if (state === hintState) return
    hintState = state
    hintText.textContent = mode === 'unique'
      ? (n ? '넣으면 유형·희귀도(고유)도 맞춰요' + (mutated ? ` · 「${MW.filter}」도 켜요` : '')
        : '이름으로 찾아 고르고 값을 넣으세요')
      : weightOn
        ? '체크한 속성이 「가중 합계」 그룹 하나로 들어가요 · 가중치와 합계 최소는 바로 위 줄에서 정해요'
      : n
        ? '「넣기」를 누르면 거래소 그룹에 들어가요 · 후보 중 최소 몇 개인지는 접두어·접미어 제목 줄에서 정해요'
        : '속성을 체크하면 후보로 들어가요 · 반드시 있어야 하면 행에서 「필수」를 누르세요'
    hint.dataset.state = n ? 'picked' : 'empty'
    if (!moving()) return
    hint.classList.remove('is-shine')
    void hint.offsetWidth // 같은 효과를 다시 틀기 위해 한 번 흘린다
    hint.classList.add('is-shine')
  }
  hint.addEventListener('animationend', () => hint.classList.remove('is-shine'))

  /** 목록 안 위치 — 넣는 순서를 체크한 순서가 아니라 목록 순서(일반 접두 → 접미 → 타락 → 에센스 …)로 맞추는 데 쓴다. */
  const posOf = (item) => {
    const i = allAffixItems(current.list).indexOf(item)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  const classOrder = new Map() // 유형 → 처음 고른 차례
  /**
   * 개수 그룹을 정하는 출처(접두·접미 …) — 같은 조건이 띠마다 접두·접미가 다르면(PoE1 일반 풀 ↔ 영향력·에센스 띠 36건)
   * 목록에서 처음 나오는 줄(기본 띠가 먼저다)의 것으로 고정한다. 마지막에 누른 줄을 따르면 누른 순서로 그룹이 바뀐다.
   */
  const sideOf = (item) => item.dualSide ? item.source : (allAffixItems(current.list).find((it) => it.id === item.id && it.source) ?? item).source
  const setRow = (r, pick) => {
    if (pick === undefined) selected.delete(keyOf(r.item))
    else {
      const prev = selected.get(keyOf(r.item))
      const clsKey = current.cls ?? ''
      if (!classOrder.has(clsKey)) classOrder.set(clsKey, classOrder.size)
      selected.set(keyOf(r.item), { ...pick, item: r.item, side: sideOf(r.item), pos: prev?.pos ?? posOf(r.item), batch: prev?.batch ?? classOrder.get(clsKey), cls: prev?.cls ?? current.cls })
    }
    for (const t of rows) if (t.item.id === r.item.id) paintRow(t)
    refresh()
  }
  const paintRow = (r) => {
    const pick = selected.get(keyOf(r.item))
    const mine = pick?.item === r.item // 값(티어)은 마지막에 고른 줄의 것이다
    r.box.checked = !!pick
    r.row.classList.toggle('is-on', !!pick)
    r.row.classList.toggle('is-linked', !!pick && !mine)
    if (r.linked) {
      // 칩 글자는 짧게 고정한다(칸 폭을 넘으면 정렬이 깨진다) — 어느 띠의 값인지는 툴팁에 적는다
      const linked = pick && !mine
      r.linked.textContent = linked ? '다른 줄 값' : r.linked.dataset.base
      r.linked.dataset.tip = linked ? `《${poolLabel(pick.item)}》 줄에서 고른 값으로 넣어요\n이 줄에서 값을 고르면 이 줄 값으로 바뀌어요` : r.linked.dataset.baseTip
    }
    r.pills.forEach((p, i) => {
      const on = mine && pick.index === i
      p.classList.toggle('is-on', on)
      p.setAttribute('aria-pressed', String(on))
    })
    r.roles.forEach((b) => {
      const on = pick?.role === b.dataset.role
      b.classList.toggle('is-on', on)
      b.setAttribute('aria-pressed', String(on))
    })
  }
  // 하이브리드는 필수로만 — 「개수」 그룹에 넣으면 한 모드가 조건 둘로 두 번 세어진다(affixPicksOf)
  const defaultPick = (item) => ({ index: item.single && item.choices.length ? 0 : -1, role: item.hybrid ? 'and' : DEFAULT_ROLE })
  /** 줄이 속한 띠 이름 — 「같은 조건」 안내에 쓴다. */
  const poolLabel = (item) => {
    if (item.dualSide) return SOURCE_LABEL[item.source]
    if (!item.pool || item.pool === 'normal') return '기본'
    return SPECIAL_POOLS.find((p) => p.pool === item.pool)?.label
      ?? (current.list?.mechanics ?? []).find((m) => m.pool === item.pool)?.label ?? item.pool
  }
  let twinPools = new Map() // id → 그 조건이 보이는 띠 이름들(렌더마다 다시 센다)

  // ── OR 일괄 — OR 은 수십 개를 하나씩 누르기 번거롭다(사용자 요청 2026-09-16). 필수는 많아야 6개라 행마다 고른다. ──
  // 대상은 지금 보이는(검색에 걸린) 행 중 이미 그룹에 있는 것을 뺀 것이다.
  const bulkTargets = (list) => list.filter((r) => !r.item.have && !r.row.hidden && !r.item.hybrid)
  const bulkIsOn = (list) => {
    const targets = bulkTargets(list)
    return targets.length > 0 && targets.every((r) => {
      const pick = selected.get(keyOf(r.item))
      return pick?.role === 'or' && (!r.item.dualSide || pick.item.source === r.item.source)
    })
  }
  const toggleBulk = (list) => {
    const targets = bulkTargets(list)
    if (!targets.length) return
    const on = bulkIsOn(list)
    const clsKey = current.cls ?? ''
    if (!classOrder.has(clsKey)) classOrder.set(clsKey, classOrder.size)
    for (const r of targets) {
      const key = keyOf(r.item)
      const prev = selected.get(key)
      if (on) { if (prev?.role === 'or') selected.delete(key) } else if (prev && (!r.item.dualSide || prev.item.source === r.item.source)) {
        selected.set(key, { ...prev, role: 'or' }) // 같은 조건을 다른 줄에서 이미 골랐으면 그 값을 그대로 둔다
      } else {
        selected.set(key, { index: defaultPick(r.item).index, role: 'or', item: r.item, side: sideOf(r.item), pos: posOf(r.item), batch: classOrder.get(clsKey), cls: current.cls })
      }
    }
    rows.forEach(paintRow) // 같은 조건 줄이 다른 묶음에도 있다
    refresh()
  }
  const makeBulk = (className, label, rowsOf) => {
    const btn = el(doc, 'button', className, label)
    btn.type = 'button'
    btn.dataset.tip = '보이는 속성을 모두 후보로 표시해요\n다시 누르면 후보 표시를 모두 풀어요'
    bindPageTip(btn, { placement: 'below' })
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); toggleBulk(rowsOf()) })
    bulks.push({ btn, rowsOf })
    return btn
  }
  function paintBulks() {
    for (const b of bulks) {
      const list = b.rowsOf()
      const on = bulkIsOn(list)
      b.btn.classList.toggle('is-on', on)
      b.btn.setAttribute('aria-pressed', String(on))
      b.btn.disabled = bulkTargets(list).length === 0
    }
  }

  /** 지금 유형·탭으로 본문을 다시 그린다. 고른 것(selected)은 그대로 둔다. */
  const render = () => {
    affixFinder?.clear()
    affixFinder = null
    const l = current.list
    doll.setCurrent(current.cls)
    for (const b of modeBtns) {
      const on = b.dataset.mode === mode
      b.classList.toggle('is-on', on)
      b.setAttribute('aria-pressed', String(on))
    }
    pop.dataset.mode = mode
    if (mode === 'unique') {
      // 고유 — 탭·베이스 칩은 쓰지 않는다. 검색어가 있으면 모든 유형에서 이름·속성으로 찾는다.
      hidePageTip()
      baseRow.hidden = true
      basePane.el.hidden = true
      gearRow.hidden = true
      weightRow.hidden = true
      weightBtn.hidden = true // 고유 모드는 줄마다 필수·후보로 넣는다 — 가중 합계는 비고유만
      tabs.hidden = true
      search.disabled = false
      search.placeholder = '이름·속성 검색 · 여러 개는 쉼표(,)로'
      search.setAttribute('aria-label', '고유 아이템 검색')
      body.innerHTML = ''
      rows = []; sections = []; bands = []; bulks = []; orMinViews = []
      allFoldBtn.hidden = true
      body.appendChild(uniquePane.el)
      uniquePane.setQuery(search.value.trim(), current.cls)
      return
    }
    search.placeholder = '속성 검색 · 여러 개는 쉼표(,)로'
    search.setAttribute('aria-label', '속성 검색')
    renderBases()
    basePane.setList(baseListOf())
    renderGear()
    weightBtn.hidden = false
    hidePageTip() // 다시 그리면 툴팁을 띄운 행이 사라진다
    body.innerHTML = ''
    rows = []
    sections = []
    allFoldBtn.hidden = true
    bands = []
    bulks = []
    orMinViews = []
    twinPools = new Map()
    for (const it of allAffixItems(l)) {
      const names = twinPools.get(it.id) ?? []
      const name = poolLabel(it)
      if (!names.includes(name)) names.push(name)
      twinPools.set(it.id, names)
    }
    const sideCount = (side) => (l[side]?.length ?? 0)
      + BAND_POOLS.reduce((n, p) => n + (l[p.pool]?.[side]?.length ?? 0), 0)
      + (l.mechanics ?? []).reduce((n, m) => n + (m[side]?.length ?? 0), 0)
    const counts = {
      all: allAffixItems(l).length,
      prefix: sideCount('prefix'), suffix: sideCount('suffix'), corrupted: l.corrupted?.length ?? 0,
    }
    tabBtns.forEach((t) => {
      t.el.textContent = ''
      t.el.append(t.label, el(doc, 'em', null, String(counts[t.key])))
      t.el.classList.toggle('is-on', t.key === tab)
      t.el.setAttribute('aria-selected', String(t.key === tab))
      t.el.hidden = t.key === 'corrupted' && !counts.corrupted
    })
    tabs.hidden = l.status !== 'ok'
    search.disabled = l.status !== 'ok'
    if (l.status !== 'ok') {
      body.appendChild(el(doc, 'p', 'ba-affix-empty', classes.length
        ? '위에서 아이템 유형을 고르면 그 유형에 붙는 속성을 보여 드려요.'
        : '아이템 유형을 먼저 고르면, 그 유형에 붙는 속성을 보여 드려요.'))
      return
    }
    if (current.cls === TABLET_CLASS) body.appendChild(usesRow())
    if (!counts[tab]) {
      body.appendChild(el(doc, 'div', 'ba-affix-none', '이 유형에는 없어요'))
      return
    }
    // 짜임(사용자 요청 2026-09-16):
    //   ① 타락 — 맨 위에 붉은 한 줄로 고정한다. 접지 않는다.
    //   ② 기본 · 에센스 · 훼손된 · 합금 — 같은 모양의 접이식 띠. 기본만 펼친 채 시작한다.
    //   ③ 띠 안은 **왼쪽 접두어 | 오른쪽 접미어** 로 자리를 못 박는다. 한쪽이 비어도 자리는 남긴다 —
    //      훼손된처럼 접미어만 있는 풀이 왼쪽에 그려져 접두어로 읽혔다.
    // 접두어·접미어 탭은 한쪽만 보므로 두 열로 가르지 않고 폭이 되는 만큼 흘린다.
    if (tab !== 'prefix' && tab !== 'suffix' && l.corrupted?.length) renderCorrupted(l.corrupted, tab === 'corrupted')
    if (tab !== 'corrupted') {
      renderBand({ pool: 'normal', label: '기본' }, l, tab, true)
      for (const p of BAND_POOLS) renderBand(p, l[p.pool], tab, true)
      // 기원의 나무처럼 메커니즘이 열어 주는 풀 — 이름은 게임 데이터가 준다
      for (const m of l.mechanics ?? []) {
        // 접두·접미가 없는 풀(스킬 부여)은 타락처럼 한 흐름으로 — 전체 탭에서만 보인다
        if (m.flow) { if (tab === 'all') renderFlowBand({ pool: m.pool, label: m.label, desc: m.desc, mechanic: true }, m.items) } else renderBand({ pool: m.pool, label: m.label, desc: m.desc, mechanic: true }, m, tab, true)
      }
    }
    applySearch()
    paintOrMin()
  }

  /** 타락 — 맨 위 붉은 띠. 게임에서 타락은 붉게 보이고, 일반 속성과 섞여 읽히면 안 된다(사용자 요청 2026-09-16).
   *  전체 탭에서는 접은 채 시작한다 — 처음 보이는 것은 기본 속성이어야 한다(사용자 요청 2026-09-16).
   *  타락 탭은 타락만 보려고 고른 것이라 펼친 채 연다. */
  const renderCorrupted = (list, open) => {
    makeBand({ pool: 'corrupted', label: '타락', meta: `${list.length}개`, defaultOpen: open }, (inner) => {
      inner.appendChild(flowHead('or'))
      const flow = el(doc, 'div', 'ba-affix-flow')
      renderSections(flow, list, true, false)
      inner.appendChild(flow)
    })
  }

  /** 접두·접미 구분이 없는 띠(스킬 부여) — 타락과 같은 한 흐름. 접은 채 시작한다.
   *  종류가 하나뿐이라 묶음 머리를 숨기고(띠 이름과 같은 글자가 두 번 보인다) 묶음이 열 사이에서 쪼개지게 둔다 —
   *  안 그러면 131줄이 첫 열에 몰린다(독립 검토 2026-09-17). */
  const renderFlowBand = (p, items) => {
    if (!items?.length) return
    makeBand({ pool: p.pool, label: p.label, desc: p.desc, mechanic: p.mechanic, meta: `${items.length}개`, defaultOpen: false }, (inner) => {
      inner.appendChild(flowHead(`or:${p.pool}`))
      const flow = el(doc, 'div', 'ba-affix-flow')
      renderSections(flow, items, true, false, { flat: true })
      inner.appendChild(flow)
    })
  }

  /** 한쪽만 보이는 자리(접두어·접미어 탭, 타락 띠)의 맨 위 줄 — 그 그룹의 OR 최소 개수를 둔다. */
  const flowHead = (g) => {
    const row = el(doc, 'div', 'ba-affix-flowhead')
    row.appendChild(orMinView(g))
    return row
  }

  const sideColumn = (label, list, startOpen) => {
    const col = el(doc, 'div', 'ba-affix-srccol')
    // 접두어·접미어는 띠 이름보다 한 단 아래 — 들여 쓴 칩으로 띠 이름과 구분한다(사용자 요청 2026-09-16).
    const h = el(doc, 'div', 'ba-affix-srccol-title')
    h.dataset.side = label === '접두어' ? 'prefix' : 'suffix'
    h.append(el(doc, 'span', 'ba-affix-side-chip', label), el(doc, 'em', null, String(list.length)))
    col.appendChild(h)
    if (list.length) {
      const before = rows.length
      renderSections(col, list, startOpen, false)
      const colRows = rows.slice(before)
      h.append(makeBulk('ba-affix-bulk ba-affix-bulk--col', `${label} 전체 ${OR_WORD}`, () => colRows), orMinView(`or:${h.dataset.side}`))
    } else {
      col.classList.add('is-empty')
      col.appendChild(el(doc, 'p', 'ba-affix-side-none', `${label}는 붙지 않아요`))
    }
    return col
  }

  // 띠를 펼치고 접은 상태 — 탭·유형을 바꿔도 사용자가 둔 대로 남긴다.
  const bandOpen = new Map()

  /** 공급원 띠 — 기본·에센스·훼손된·합금. 머리를 누르면 펼친다. */
  const renderBand = (p, v, side, sectionsOpen) => {
    const pre = side === 'suffix' ? [] : (v?.prefix ?? [])
    const suf = side === 'prefix' ? [] : (v?.suffix ?? [])
    if (!pre.length && !suf.length) return
    const meta = side === 'all' ? `접두어 ${pre.length} · 접미어 ${suf.length}` : `${side === 'prefix' ? '접두어' : '접미어'} ${pre.length + suf.length}`
    makeBand({ pool: p.pool, label: p.label, desc: p.desc, mechanic: p.mechanic, meta, defaultOpen: p.pool === 'normal' }, (inner) => {
      if (side === 'all') {
        const grid = el(doc, 'div', 'ba-affix-sidegrid')
        grid.append(sideColumn('접두어', pre, sectionsOpen), sideColumn('접미어', suf, sectionsOpen))
        inner.appendChild(grid)
      } else {
        inner.appendChild(flowHead(`or:${side}`))
        const flow = el(doc, 'div', 'ba-affix-flow')
        renderSections(flow, side === 'prefix' ? pre : suf, sectionsOpen, false)
        inner.appendChild(flow)
      }
    })
  }

  /** 접이식 띠 하나 — 머리(이름 · 개수 · 펼침 표시)와 본문. fill 이 본문에 행을 그린다. */
  const makeBand = ({ pool, label, desc, mechanic, meta, defaultOpen }, fill) => {
    const band = createAffixBand(doc, {
      pool, label, desc, meta, startOpen: bandOpen.get(`${pool}|${tab}`) ?? bandOpen.get(pool) ?? defaultOpen,
      onToggle: (open) => bandOpen.set(pool, open),
    })
    if (mechanic) band.el.classList.add('is-mechanic')
    const before = rows.length
    fill(band.body)
    band.rows = rows.slice(before)
    body.appendChild(band.el)
    bands.push(band)
  }

  /** 종류별 묶음을 host 에 그린다. */
  const renderSections = (host, items, startOpen, showSource, { flat = false } = {}) => {
    host.style.setProperty('--ba-tier-w', `${tierWidthOf(items)}px`)
    host.classList.toggle('has-twins', items.some((it) => (twinPools.get(it.id) ?? []).length > 1))
    for (const group of groupByCategory(items, (it) => it.category, game)) {
      const sec = el(doc, 'section', 'ba-affix-sec')
      if (flat) sec.classList.add('is-flat')
      sec.dataset.category = group.key // 종류마다 다른 색을 입힌다(CSS)
      const toggle = el(doc, 'button', 'ba-affix-sec-head')
      toggle.type = 'button'
      toggle.append(el(doc, 'span', 'ba-affix-sec-name', group.label), el(doc, 'span', 'ba-affix-sec-count', String(group.items.length)), el(doc, 'span', 'ba-affix-sec-line'))
      const secBody = el(doc, 'div', 'ba-affix-sec-body')
      // 머리를 숨긴 묶음(flat)은 접을 수단이 없으므로 늘 펼친다. 나머지는 「모두 접기/펼치기」 상태를 따른다.
      const s = { el: sec, rows: [], startOpen: flat || (startOpen && sectionsOpen), flat }
      if (!flat) { allFoldBtn.hidden = false; paintAllFold() }
      // 머리 줄 — 이름 | 이 묶음만 OR 로 표시하는 단추 | 접기 화살표. 단추 안에 단추를 둘 수 없어 화살표를 따로 둔다
      // (화살표는 같은 펼침 단추의 일부라 보조기기에는 숨기고 탭 순서에서도 뺀다).
      const headRow = el(doc, 'div', 'ba-affix-sec-headrow')
      const chev = el(doc, 'button', 'ba-affix-sec-chevbtn')
      chev.type = 'button'
      chev.tabIndex = -1
      chev.setAttribute('aria-hidden', 'true')
      chev.appendChild(el(doc, 'span', 'ba-affix-sec-chev'))
      headRow.append(toggle, makeBulk('ba-affix-bulk', OR_WORD, () => s.rows), chev)
      s.setOpen = (open) => {
        sec.classList.toggle('is-open', open)
        toggle.setAttribute('aria-expanded', String(open))
        secBody.hidden = !open
      }
      toggle.addEventListener('click', () => s.setOpen(secBody.hidden))
      chev.addEventListener('click', () => s.setOpen(secBody.hidden))
      for (const item of group.items) {
        const r = buildRow(doc, item, { setRow, defaultPick, selected, showSource, twins: (twinPools.get(item.id) ?? []).filter((n) => n !== poolLabel(item)) })
        paintRow(r)
        secBody.appendChild(r.row)
        rows.push(r)
        s.rows.push(r)
      }
      sec.append(headRow, secBody)
      host.appendChild(sec)
      s.setOpen(s.startOpen)
      sections.push(s)
    }
  }

  const applySearch = () => {
    const term = search.value.trim()
    affixFinder ??= createPreparedAffixFilter(rows.map((r) => r.item))
    const found = affixFinder.find(term)
    const rank = new Map(found.map((it, i) => [it, i]))
    for (const r of rows) r.row.hidden = !rank.has(r.item)
    // 검색 중에는 묶음 안에서 맞은 정도가 높은 줄을 위로, 검색을 지우면 원래 순서로 되돌린다.
    for (const s of sections) {
      const order = term ? [...s.rows].sort((a, b) => (rank.get(a.item) ?? Infinity) - (rank.get(b.item) ?? Infinity)) : s.rows
      const parent = order[0]?.row.parentElement
      // 지금 놓인 순서와 같으면 옮기지 않는다 — 매 입력마다 모든 줄을 옮기면 떠 있던 툴팁이 남는다
      if (parent && order.some((r, i) => parent.children[i] !== r.row)) for (const r of order) parent.appendChild(r.row)
    }
    for (const s of sections) {
      const hits = s.rows.filter((r) => !r.row.hidden).length
      // 검색 중에는 맞는 묶음만 펼쳐 보이고, 검색을 지우면 처음 상태로 돌린다.
      s.el.hidden = !!term && hits === 0
      s.setOpen(term ? hits > 0 : s.startOpen)
    }
    for (const b of bands) {
      const hits = b.rows.filter((r) => !r.row.hidden).length
      b.el.hidden = !!term && hits === 0
      b.setOpen(term ? hits > 0 : b.startOpen)
    }
    paintBulks() // 검색으로 대상이 바뀌면 일괄 단추 상태도 바뀐다
  }

  function paintAllFold() {
    allFoldBtn.textContent = sectionsOpen ? '모두 접기' : '모두 펼치기'
    allFoldBtn.setAttribute('aria-pressed', String(!sectionsOpen))
    allFoldBtn.dataset.tip = sectionsOpen ? '종류 묶음을 모두 접어요 — 묶음 이름만 남아요' : '접힌 종류 묶음을 모두 펼쳐요'
  }
  allFoldBtn.addEventListener('click', () => {
    sectionsOpen = !sectionsOpen
    const term = search.value.trim()
    for (const s of sections) {
      if (s.flat) continue
      s.startOpen = sectionsOpen
      // 검색 중이면 맞는 줄이 있는 묶음만 펼친다 — 검색 결과를 숨기지 않게
      s.setOpen(sectionsOpen && (!term || s.rows.some((r) => !r.row.hidden)))
    }
    paintAllFold()
  })
  tabBtns.forEach((t) => t.el.addEventListener('click', () => { tab = t.key; render() }))
  search.addEventListener('input', () => {
    multiHint.hidden = !!search.value.trim()
    if (mode === 'unique') uniquePane.setQuery(search.value.trim(), current.cls)
    else applySearch()
  })
  clearBtn.addEventListener('click', () => {
    if (mode === 'unique') { uniquePane.clear(); refresh(); return }
    selected.clear()
    weights.clear()
    for (const v of weightViews.values()) v.el.remove()
    weightViews.clear()
    gear = { ...NO_GEAR }
    renderGear()
    basePane.clear()
    rows.forEach(paintRow)
    refresh()
  })
  addBtn.addEventListener('click', async () => {
    if (mode === 'unique') {
      const cur = uniquePane.current()
      const sel = uniquePane.picks() ?? (cur ? { unique: cur, items: [] } : null)
      if (!sel) return
      addBtn.disabled = true
      addBtn.textContent = '넣는 중…'
      try { await onAddUnique(sel) } finally { close() }
      return
    }
    const gp = gearPicked()
    const bp = basesPicked()
    if (!selected.size && !usesOn() && !gp && !bp) return
    // 고른 순서가 아니라 목록 순서(접두 → 접미 → 타락)로 넣는다 — 체크한 순서는 사용자도 기억하지 못한다.
    // 다른 유형에서 고른 것이 섞이면 유형을 처음 고른 차례대로, 그 안에서는 목록 순서다.
    const chosen = [...selected.values()].sort((a, b) => a.batch - b.batch || a.pos - b.pos)
    // 하이브리드는 조건 둘로 펼쳐진다(각 문장의 티어 값)
    // 가중 합계 — 모두 한 그룹에, 값은 가중치만(하이브리드는 두 조건 모두 같은 가중치). 가중치가 잘못된 줄은 넣지 않는다
    const weightOf = (p) => parseWeight(weights.get(keyOf(p.item)) ?? '')
    const picks = weightOn
      ? uniquePicks(chosen.flatMap((p) => { const w = weightOf(p); return w == null ? [] : affixPicksOf(p.item, -1, 'weight').map((x) => ({ id: x.id, value: { weight: w }, role: 'weight' })) }))
      : uniquePicks(chosen.flatMap((p) => affixPicksOf(p.item, p.index, orGroupOf(p))))
    // 서판 남은 사용 횟수 — 서판 종류와 상관없이 걸리는 유사 조건 하나(필수)
    if (usesOn()) picks.push({ id: TABLET_USES_ID, value: { min: tabletUses }, role: 'and' })
    // 원하는 베이스 — 맨 앞에 넣는다. 한 번에 넣는 개수를 넘으면 뒤가 잘리는데, 베이스가 잘리면 고른 베이스가 조용히 빠진다
    if (bp) picks.unshift(...bp.ids.map((id) => ({ id, value: null, role: 'or:base' })))
    const orMin = {}
    for (const [g, e] of orGroups()) orMin[g] = orMinOf(g, e.max)
    // 고른 속성이 온 유형들 — 하나뿐이면 부르는 쪽이 거래소 아이템 유형을 그 유형으로 맞출 수 있다
    // 장비 조건은 지금 보고 있는 유형의 것이다 — 그 유형도 거래소 아이템 유형을 맞출 근거에 넣는다
    // 베이스를 골랐으면 그 유형 하나다 — 다른 유형의 속성이 섞였다고 유형을 비워 두면 같은 고정 속성을 가진 다른 부위까지 나온다
    const classesPicked = bp ? [current.cls] : [...new Set([...chosen.map((p) => p.cls), ...(usesOn() ? [TABLET_CLASS] : []), ...(gp ? [current.cls] : [])])]
    addBtn.disabled = true
    addBtn.textContent = '넣는 중…'
    const wmin = weightOn ? parseWeightMin(weightMin) : null
    // 베이스를 고르지 않아도 보낸다 — 누른 그룹이 베이스 그룹인지 알아야 다른 후보를 거기에 섞지 않는다
    const baseIds = baseImplicitIds(baseListOf())
    const candidates = baseIds.length ? candidateIds(current.list) : null
    const baseInfo = candidates ? { baseIds, baseShared: baseIds.filter((id) => candidates.has(id)), baseClass: current.cls } : {}
    try { await onAdd(picks, { classes: classesPicked, orMin, ...baseInfo, ...(bp ? { bases: bp.names } : {}), ...(gp ? { gear: gp } : {}), ...(weightOn ? { weightMin: wmin } : {}) }) } finally { close() }
  })
  closeBtn.addEventListener('click', () => close())
  scrim.addEventListener('mousedown', () => close())

  const onKey = (e) => {
    // 다른 입력칸(고유 풀 안에서 찾는 칸·값 칸)에서 친 `/` 는 그 칸의 글자다 — 위 검색칸으로 빼앗지 않는다
    const typing = /^(INPUT|TEXTAREA)$/.test(e.composedPath?.()[0]?.tagName ?? '')
    if (e.key === 'Escape') { e.stopPropagation(); close() } else if (e.key === '/' && !typing && doc.activeElement !== search && !search.disabled) {
      e.preventDefault()
      search.focus()
    }
  }
  let closed = false
  function close() {
    if (closed) return
    closed = true
    affixFinder?.clear()
    affixFinder = null
    uniquePane?.clearSearchIndexes()
    doc.removeEventListener('keydown', onKey, true)
    hidePageTip() // 행 위에 떠 있던 툴팁 — 행이 사라지면 mouseleave 가 오지 않는다
    pop.remove()
    scrim.remove()
    if (openPop === handle) openPop = null
    if (doc.contains(anchor)) anchor.focus({ preventScroll: true })
  }
  doc.addEventListener('keydown', onKey, true)

  render()
  refresh()
  doc.body.append(scrim, pop)
  place(pop, doc.defaultView)
  if (!search.disabled) search.focus({ preventScroll: true })
  const handle = { el: pop, close }
  openPop = handle
  return handle
}

/**
 * 티어 칩 줄의 폭(px) 어림 — 같은 열의 줄들이 필수·OR 을 같은 세로선에 두도록 열마다 가장 긴 줄에 맞춘다.
 * 글자 폭은 칩 글꼴(11px 굵게) 기준 어림이다. 조금 모자라도 칩이 칸을 넘칠 뿐 줄이 꺾이지는 않는다.
 */
export function tierWidthOf(items) {
  let max = 0
  for (const item of items) {
    if (item.have) continue
    const byRange = item.single || (item.pool && item.pool !== 'normal')
    let w = 4
    for (const c of item.choices ?? []) {
      const label = byRange ? String(c.range).replace(/ 평균$/, '') : `T${c.t}`
      w += Math.max(26, label.length * 6.6 + 12) + 1
    }
    if (!(item.choices ?? []).length) w = item.open ? 84 : 56 // 「레벨 직접 입력」(openLabel) · 「레벨 부족」
    max = Math.max(max, w)
  }
  return Math.ceil(max)
}

/** 한 행 — 체크 · 이름 · (호버 시) 필수/OR · 넣을 값. */
function buildRow(doc, item, { setRow, defaultPick, selected, showSource, twins = [] }) {
  const row = el(doc, 'label', 'ba-affix-row')
  if (item.have) row.classList.add('is-have')
  if (!item.tiers) row.classList.add('is-out')
  const box = el(doc, 'input', 'ba-affix-check')
  box.type = 'checkbox'
  box.disabled = item.have
  const name = el(doc, 'span', 'ba-affix-name', item.text)
  if (item.hybrid) {
    // 조건 둘이 한 속성으로 붙는다는 표시 — 같은 종류 묶음 안에서 단일 속성 줄과 나란히 선다
    row.classList.add('is-hybrid')
    const tag = el(doc, 'span', 'ba-affix-hybrid', '하이브리드')
    tag.dataset.tip = '한 속성에 조건 둘이 함께 붙어요\n넣으면 두 조건을 고른 티어 값으로 함께 넣어요(필수)'
    bindPageTip(tag, { placement: 'below' })
    name.append(' ', tag)
  }
  // 툴팁은 전부 우리 것(page-tip.js) — 네이티브 title 을 쓰지 않는다(사용자 결정 2026-09-16)
  name.dataset.tip = item.open ? `${item.text}\n${openTip(item)}` : item.single ? `${item.text}\n값 범위 하나` : `${item.text}\n티어 ${item.tiers}개 · 최고 티어 필요 아이템 레벨 ${item.topLevel}`
  bindPageTip(name, { placement: 'below' })
  const r = { item, row, box, pills: [], roles: [] }
  const current = () => {
    const pick = selected.get(keyOf(item))
    if (!pick) return defaultPick(item)
    // 같은 조건을 다른 줄에서 골랐으면 역할만 이어받고 값은 이 줄 기준으로 다시 고른다
    return pick.item === item ? pick : { role: pick.role, index: defaultPick(item).index }
  }
  const tail = el(doc, 'span', 'ba-affix-tail')

  // 뒤쪽 칸은 줄마다 같은 폭이다 — 칩이 있고 없음에 따라 필수·OR·티어가 들쭉날쭉하지 않게(사용자 피드백 2026-09-16)
  const twinSlot = el(doc, 'span', 'ba-affix-twinslot')
  tail.appendChild(twinSlot)
  if (twins.length) {
    // 같은 거래소 조건이 다른 띠에도 있다 — 한 곳만 고르면 된다. 다른 줄에서 값을 골랐으면 칩이 그 줄 이름으로 바뀐다.
    const twin = el(doc, 'span', 'ba-affix-twin', `같은 조건 ${twins.length + 1}곳`)
    twin.dataset.base = twin.textContent
    twin.dataset.tip = `${twins.join(' · ')} 띠에도 있는 같은 거래소 조건이에요\n한 줄을 고르면 모두 함께 체크되고, 거래소에는 한 번만 들어가요\n값(티어)은 마지막에 값을 고른 줄의 것이 들어가요${item.dualSide ? '\n후보 그룹은 마지막에 고른 접두 또는 접미를 따라요' : item.source === 'prefix' || item.source === 'suffix' ? '\n후보의 접두어·접미어 그룹은 목록에서 먼저 나오는 줄을 따라요' : ''}`
    twin.dataset.baseTip = twin.dataset.tip
    bindPageTip(twin, { placement: 'below' })
    twinSlot.appendChild(twin)
    r.linked = twin
  }
  if (showSource && SOURCE_LABEL[item.source]) {
    const src = el(doc, 'span', 'ba-affix-src', SOURCE_LABEL[item.source])
    if (item.source === 'corrupted') src.classList.add('is-corrupted')
    tail.appendChild(src)
  }
  if (item.have) {
    tail.appendChild(el(doc, 'span', 'ba-affix-have', '추가됨'))
  } else {
    // 평소에는 숨기고 호버·포커스·선택 시에만 보인다(CSS) — 목록이 조용해야 이름이 읽힌다.
    const controls = el(doc, 'span', 'ba-affix-controls')
    for (const role of ROLES) {
      const b = el(doc, 'button', 'ba-affix-role', role.label)
      b.type = 'button'
      b.dataset.role = role.key
      b.dataset.tip = role.tip
      // 하이브리드는 필수로만 넣는다 — 후보 단추는 자리만 지키고 숨긴다(줄마다 칸이 같은 세로선에 서게)
      if (item.hybrid && role.key !== 'and') { b.disabled = true; b.classList.add('is-void'); b.setAttribute('aria-hidden', 'true'); b.tabIndex = -1 }
      bindPageTip(b, { placement: 'below' })
      b.setAttribute('aria-pressed', 'false')
      b.addEventListener('click', (e) => {
        e.preventDefault() // label 안 버튼 — 체크박스 토글과 섞이지 않게 직접 정한다
        setRow(r, { index: current().index, role: role.key })
      })
      r.roles.push(b)
      controls.appendChild(b)
    }
    const tierBox = el(doc, 'span', 'ba-affix-tierbox')
    controls.appendChild(tierBox)
    if (!item.choices.length) tierBox.appendChild(el(doc, 'span', 'ba-affix-have', item.open ? openLabel(item) : '레벨 부족'))
    else {
      const seg = el(doc, 'span', 'ba-affix-tiers')
      item.choices.forEach((c, i) => {
        // 티어가 하나뿐이면 고를 게 없으니 범위를 그대로 보여 준다 — 최소·최대가 함께 들어간다.
        // 에센스·훼손된·합금은 티어 이름이 없고 공급원마다 범위가 달라 범위로 고른다.
        const byRange = item.single || (item.pool && item.pool !== 'normal')
        const pill = el(doc, 'button', 'ba-affix-pill', byRange ? c.range.replace(/ 평균$/, '') : `T${c.t}`)
        pill.type = 'button'
        pill.setAttribute('aria-pressed', 'false')
        pill.dataset.tip = item.hybrid
          ? `${c.range}\n두 조건에 이 티어 값을 함께 넣어요 · 아이템 레벨 ${c.l} 이상`
          : item.single
            ? `최소 ${c.min} · 최대 ${c.max} 를 함께 넣어요`
            : `${c.range} → ${item.fill === 'max' ? '최대' : '최소'} ${c[item.fill]} · 아이템 레벨 ${c.l} 이상`
        bindPageTip(pill, { placement: 'below' })
        pill.addEventListener('click', (e) => {
          e.preventDefault()
          const now = current()
          setRow(r, { role: now.role, index: selected.get(keyOf(item))?.item === item && now.index === i ? -1 : i })
        })
        r.pills.push(pill)
        seg.appendChild(pill)
      })
      tierBox.appendChild(seg)
    }
    tail.appendChild(controls)
  }
  box.addEventListener('change', () => setRow(r, box.checked ? defaultPick(item) : undefined))
  row.append(box, name, tail)
  return r
}

/** 화면 가운데 시트 — 목록을 스크롤 없이 펼치려면 그룹 옆 좁은 자리로는 모자라다(사용자 결정 2026-09-15). */
function place(pop, win) {
  const vw = win.innerWidth || 1280
  // 1180 에서는 반경 주얼 문구(「반경 내 주요 패시브 스킬이 … 부여」)가 두 줄로 꺾였다(2026-09-16 피드백) — 넓은 화면에서는 더 편다
  const width = Math.min(1480, vw - 48)
  pop.style.width = width + 'px'
  pop.style.left = Math.round((vw - width) / 2) + 'px'
  pop.style.top = '40px'
}

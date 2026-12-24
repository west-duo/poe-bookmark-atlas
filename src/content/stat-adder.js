// stat-adder.js (MAIN world)
// 속성 목록에서 고른 능력치를 거래소 능력치 그룹에 넣는다 — 새로고침·검색 없이.
//
// 왜 MAIN world + Vue 인스턴스인가 (stat-shortcut.js 와 같은 이유):
//   콘텐츠 스크립트(ISOLATED)는 Vue 인스턴스를 볼 수 없다. **거래소 화면이 스스로 부르는 메서드만** 부른다 —
//   그래서 거래소가 직접 고른 것과 결과가 같다(행이 생기고 주소가 바뀌고 검색은 안 돈다). 2026-09-15 번들·라이브 확인:
//     그룹 컴포넌트   selectFilter({id})            드롭다운에서 능력치 고르기
//                     updateFilter(index,{min,max}) 행 입력칸에 숫자 치기
//                     updateFloat('min','1')         그룹 헤더의 최소칸에 숫자 치기(개수 그룹의 N)
//     그룹 추가 목록  selectStatGroup({type})        「+ 능력치 그룹 추가」 에서 방식 고르기
//     유형 필터 그룹  updateFilter(index,{option})   아이템 유형·희귀도 드롭다운에서 고르기 (2026-09-16 라이브 확인:
//                     필터 컴포넌트의 updateOption 이 그대로 이 메서드를 부른다. index 는 group.filters 안 순번)
//
// ⚠ 이 파일은 import 를 쓰면 안 된다. MAIN world 에는 chrome.runtime 이 없어 번들러의 import 로더가 깨진다.
//
// 요청: { __baSource:'ba-content', kind:'add-stat-filters', reqId, token, items:[{id, value, role}], typeFilters?, orMin? }
//   role — 'here'(누른 그룹) · 'and'(필수: 모두 만족 그룹) · 'or'(하나 이상: 개수 그룹, 최소 1)
//          'or:prefix' · 'or:suffix' — OR 을 접두어·접미어로 나눠 넣을 때. 각자 따로 개수 그룹을 쓴다(사용자 요청 2026-09-16)
//   orMin — { [OR 역할]: 최소 개수 } 개수 그룹의 「최소」 칸. 없으면 1. 1~12 정수만 받는다(사용자 요청 2026-09-16).
//   typeFilters — { category?, rarity?, forceRarity? } 거래소 옵션 id. category 는 다르면 바꾸고, rarity 는 「모두」일 때만 채운다
//                 (사용자가 직접 고른 희귀도를 덮지 않는다). forceRarity 면 바꾼다 — 고유 모드는 희귀도가 「고유」가 아니면
//                 결과가 비어 버린다.
//   misc — mutated는 함양 줄, corrupted: 'true'는 필수 타락 줄. relaxCorrupted: true는 타락 후보를 위해 기존 'false'만 푼다.
//          유형 필터와 같은 길(그룹 컴포넌트의 updateFilter(index,{option}))을 쓴다(2026-09-23 라이브 확인: state.filters.mutated
//          = {option:'true'}, 검색 요청 0).
//   gear — { equip?: {ar|ev|es|damage|pdps|edps: {min?,max?}} } 속성 목록 창의 장비 조건(2026-12-14, PoE2).
//          장비 필터(equipment_filters) 그룹 컴포넌트의 updateFilter(index,{min,max}) — 유형 필터와 같은 길.
//          라이브 미확인: 이 그룹이 유형·기타 필터와 같은 컴포넌트라는 것은 추정이다. 못 찾으면 geared 가 비고 화면은 그대로다.
//   weight — { min: number|null } 가중 합계 그룹의 「최소」. role 'weight' 인 조건은 새 「가중 합계」 그룹(누른 그룹이 가중 합계면 그 그룹)에
//          들어가고 값은 updateFilter(index,{weight}) 로 넣는다(조건 값 형식 { weight } 는 conditionSet 이 보존하는 형식). 라이브 미확인.
//   item — { name, type } 고유 모드의 아이템 검색칸. 앱 루트의 setCurrentItem(entry) = commit("setItem",{name,type,disc,term})
//          + save(!0) — 검색칸에서 고를 때 거래소가 부르는 것과 같다(2026-09-23 라이브 확인: 검색칸에 「탐욕의 포옹 바알 흉갑」,
//          주소만 바뀌고 검색 요청 0). 검색칸 선택지에 **이름·베이스가 똑같은 항목**이 있을 때만 넣는다(「(유산)」 판보다 일반 판).
//   baseIds — 지금 유형의 베이스 고정 속성 id 전부(role 'or:base' 와 함께, 2026-12-22). 「원하는 베이스만」은 늘 자기 개수 그룹을 쓴다:
//          다른 후보와 섞이면 「베이스 또는 그 후보」가 되고, 나중에 베이스를 더 고를 때 그룹이 하나 더 생기면 둘 다 만족해야 해서
//          결과가 비어 버린다. 그래서 이 id 들로만 된 「최소 1」 개수 그룹이 이미 있으면 거기에 더한다(baseJoined).
//   baseShared — 그중 후보로도 넣을 수 있는 id(PoE1 타락 속성은 베이스와 같은 implicit id 를 쓴다). 이것만 든 그룹은 여기서 만든 것일 때만
//          베이스 그룹으로 본다. baseClass — 고른 유형. 다른 유형에서 만든 베이스 그룹이 남아 있으면 baseStale 로 알린다(독립 검토 2026-12-23).
//          북마크로 다시 연 검색은 누가 만든 그룹인지 모르므로, 고정 속성만 든 「최소 1」 그룹이 따로 있으면 그때도 알린다.
// 응답: { __baSource:'ba-bridge', kind:'stat-filters-added', reqId, added, valued, skipped, created, typed, misced, named, baseJoined, baseStale, error? }
//   token — 콘텐츠 스크립트가 그룹 요소에 달아 둔 data-ba-group-token. 두 world 가 공유하는 건 DOM 뿐이다.
(() => {
  const ORIGIN = location.origin
  const TOKEN_RE = /^[a-z0-9]{6,40}$/
  // explicit.stat_1573130764 · pseudo.pseudo_total_life · 선택형 조건 explicit.stat_264262054|8(거래소 목록이 옵션마다 따로 준 id)
  const ID_RE = /^[a-z]+\.[a-z0-9_]+(?:\|\d+){0,2}$/
  const MAX_ITEMS = 40
  // or:skill — 스킬 부여 후보(따로 개수 그룹). or:flag·or:manual — 수치 없는 속성·값 직접 입력 띠(affix-picker OWN_OR_SOURCES 와 같이 바꾼다)
  // weight — 가중 합계 그룹(값은 { weight }). 한 요청의 weight 는 모두 한 그룹으로 간다(2026-12-14)
  const ROLES = new Set(['here', 'and', 'or', 'or:prefix', 'or:suffix', 'or:skill', 'or:flag', 'or:manual', 'or:base', 'weight'])
  // or:alt<n> — 고유 모드에서 문구가 같은 조건 둘을 「둘 중 하나」로 넣는 줄마다의 개수 그룹(최소 1)
  const isRole = (r) => typeof r === 'string' && (ROLES.has(r) || /^or:alt\d{1,2}$/.test(r))

  /** {min,max} 중 유한한 숫자만 남긴다. 남는 게 없으면 null. */
  const cleanValue = (v) => {
    if (!v || typeof v !== 'object') return null
    const out = {}
    for (const k of ['min', 'max']) if (typeof v[k] === 'number' && Number.isFinite(v[k])) out[k] = v[k]
    return Object.keys(out).length ? out : null
  }

  /**
   * 화면의 Vue 인스턴스 전부. 거래소는 Vue 3 라(2026-11-01 라이브 3.5.34) 요소에 __vue__ 가 없고, 운영 빌드라
   * app._instance 도 없다 — 앱 컨테이너의 _vnode 에서 컴포넌트 트리를 내려간다. 메서드·계산값은 프록시에 그대로 있다.
   * 같은 페이지의 카카오 상단 바는 아직 Vue 2 라 __vue__ 도 함께 모은다. stat-shortcut.js 에 같은 사본이 있다(import 불가).
   */
  function allVms() {
    const out = new Set()
    const visit = (node) => {
      if (!node || typeof node !== 'object') return
      if (node.component && !out.has(node.component.proxy)) {
        if (node.component.proxy) out.add(node.component.proxy)
        visit(node.component.subTree)
      }
      if (node.suspense) visit(node.suspense.activeBranch)
      if (Array.isArray(node.children)) node.children.forEach(visit)
    }
    for (const e of document.querySelectorAll('*')) {
      if (e.__vue__) out.add(e.__vue__)
      if (e.__vue_app__) visit(e._vnode)
    }
    return [...out]
  }
  const groupVmAt = (index) => allVms().find((v) => typeof v.selectFilter === 'function' && v.group && v.group.id === index) || null
  const statsOf = (vm) => (vm && vm.$store && vm.$store.state && vm.$store.state.persistent && vm.$store.state.persistent.stats) || []
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))

  /** 새 그룹을 만들고 그 그룹 컴포넌트가 화면에 생길 때까지 기다린다. 못 만들면 null. */
  async function createGroup(anyVm, type) {
    const adder = allVms().find((v) => typeof v.selectStatGroup === 'function')
    if (!adder) return null
    const index = statsOf(anyVm).length
    adder.selectStatGroup({ type })
    for (let i = 0; i < 20; i++) { // 최대 1초 — Vue 가 다음 틱에 그룹을 그린다
      const vm = groupVmAt(index)
      if (vm) return vm
      await wait(50)
    }
    return null
  }

  /**
   * 유형 필터(아이템 유형·희귀도)를 거래소 화면이 스스로 고르는 길로 바꾼다. 바꾼 것의 id 목록을 돌려준다.
   * 거래소가 모르는 옵션 id 는 넣지 않는다 — 드롭다운 목록에 있는 것만.
   */
  function applyTypeFilters(wanted) {
    const typed = []
    if (!wanted || typeof wanted !== 'object') return typed
    const group = filterGroupVm('type_filters')
    if (!group || !Array.isArray(group.filters)) return typed
    const current = (id) => group.state && group.state.filters && group.state.filters[id] && group.state.filters[id].option
    const choose = (id, option, onlyWhenEmpty) => {
      if (typeof option !== 'string' && !(id === 'category' && option === null)) return
      const index = group.filters.findIndex((f) => f && f.id === id)
      const filter = group.filters[index]
      const options = filter && filter.option && Array.isArray(filter.option.options) ? filter.option.options : []
      if (index < 0 || !options.some((o) => o && o.id === option)) return
      const now = current(id)
      if ((now ?? null) === option || (onlyWhenEmpty && now != null)) return
      group.updateFilter(index, { option })
      typed.push(id)
    }
    choose('category', wanted.category, false)
    choose('rarity', wanted.rarity, wanted.forceRarity !== true)
    return typed
  }

  /**
   * 아이템 검색칸에 고유 또는 베이스를 넣는다. 넣었으면 true.
   * 선택지는 검색칸(multiselect.search-select)의 목록에서 찾는다 — 목록에 없는 이름을 스토어에 넣으면 거래소가 모르는 검색이 된다.
   */
  function applyItem(wanted) {
    if (!wanted || typeof wanted.name !== 'string' || typeof wanted.type !== 'string') return false
    const all = allVms()
    const root = all.find((v) => typeof v.setCurrentItem === 'function' && v.$store)
    const select = all.find((v) => v.$el && v.$el.classList && v.$el.classList.contains('search-select') && Array.isArray(v.options))
    if (!root || !select) return false
    const entries = select.options.flatMap((g) => (g && Array.isArray(g.entries) ? g.entries : []))
    const same = entries.filter((e) => e && (e.name ?? '') === wanted.name && e.type === wanted.type)
    const entry = same.find((e) => !e.disc) || same[0]
    if (!entry) return false
    const now = root.$store.state && root.$store.state.persistent
    if (!(now && now.name === entry.name && now.type === entry.type && (now.disc || null) === (entry.disc || null))) {
      root.setCurrentItem({ name: entry.name, type: entry.type, disc: entry.disc || null })
    }
    return true
  }

  /** 필터 그룹(유형·기타 …)의 컴포넌트 — 그룹 id 로 찾는다. */
  function filterGroupVm(id) {
    return allVms().find((v) => v.group && v.group.id === id && typeof v.updateFilter === 'function') || null
  }

  /**
   * 기타 필터(misc_filters)에서 요청한 상태를 확인한 id를 돌려준다.
   * 타락 후보는 다른 후보로도 검색이 성립하므로 「아니요」만 거래소 중립 옵션(null, 「모두」)으로 되돌린다.
   */
  async function applyMiscFilters(wanted) {
    const done = []
    if (!wanted || typeof wanted !== 'object') return done
    const group = filterGroupVm('misc_filters')
    if (!group || !Array.isArray(group.filters)) return done
    const choose = async (id, option) => {
      const index = group.filters.findIndex((f) => f && f.id === id)
      const filter = group.filters[index]
      if (!filter) return
      // 꺼진 기타 그룹의 값은 검색에 적용되지 않는다. 다른 조건까지 함께 켜지 않는다.
      if (group.state?.disabled) {
        if (option === null) done.push(id)
        return
      }
      const options = filter.option?.options
      if (!Array.isArray(options) || !options.some((o) => o && o.id === option)) return
      const current = () => group.state?.filters?.[id]?.option
      const matches = (value) => option === null ? value == null || value === 'true' : value === option
      const now = current()
      if (!matches(now)) {
        if (option === null && now !== 'false') return
        try {
          group.updateFilter(index, { option })
          await Promise.resolve() // Vue가 갱신한 상태에서 확인한다.
        } catch (_) { return }
      }
      if (matches(current())) done.push(id)
    }
    if (typeof wanted.mutated === 'string') await choose('mutated', wanted.mutated)
    else if (wanted.relaxMutated === true) await choose('mutated', null)
    if (wanted.corrupted === 'true') await choose('corrupted', 'true')
    else if (wanted.relaxCorrupted === true) await choose('corrupted', null)
    return done
  }

  /**
   * 「즉시 구입 가격」 화폐 칸을 바꾼다 — 거래 필터 그룹(trade_filters)의 price 행. 유형 필터와 같은 길이다.
   * 지금 값이 `from`(우리가 앞서 넣은 값, 없으면 거래소 기본 null)이고 최소·최대가 비어 있을 때만 바꾼다 —
   * 사용자가 고르거나 되돌리거나 친 값은 덮지 않는다. option null 은 거래소 기본으로 되돌리는 것이다.
   * 돌려주는 상태: set(바꿈) · kept(이미 값이 있어 둠) · no-group(그룹이 아직 안 그려짐) · no-option(목록에 없는 옵션)
   */
  function applyPriceOption(option, from) {
    if (typeof option !== 'string' && option !== null) return 'no-option'
    const group = filterGroupVm('trade_filters')
    if (!group || !Array.isArray(group.filters)) return 'no-group'
    const index = group.filters.findIndex((f) => f && f.id === 'price')
    const filter = group.filters[index]
    const options = filter && filter.option && Array.isArray(filter.option.options) ? filter.option.options : []
    if (index < 0 || !options.some((o) => o && (o.id ?? null) === option)) return 'no-option'
    const now = (group.state && group.state.filters && group.state.filters.price) || {}
    if ((now.option ?? null) !== (from ?? null) || now.min != null || now.max != null) return 'kept'
    group.updateFilter(index, { ...now, option })
    return 'set'
  }

  const GEAR_GROUPS = { equip: { group: 'equipment_filters', ids: new Set(['ar', 'ev', 'es', 'damage', 'pdps', 'edps']) } }
  const gearNum = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 100000
  /**
   * 장비 조건을 요구사항·장비 필터에 넣는다. 넣은 필터 id 와 꺼진 묶음이 있었는지를 돌려준다.
   * 「최대 0」을 넣는 칸은 최소를 지운다 — 남아 있으면 두 값이 엇갈린 빈 검색이 된다.
   */
  function applyGear(wanted) {
    const geared = []
    let off = false
    if (!wanted || typeof wanted !== 'object') return { geared, off }
    for (const [key, spec] of Object.entries(GEAR_GROUPS)) {
      const values = wanted[key]
      if (!values || typeof values !== 'object') continue
      const group = filterGroupVm(spec.group)
      if (!group || !Array.isArray(group.filters)) continue
      if (group.state && group.state.disabled) off = true
      for (const [id, v] of Object.entries(values)) {
        if (!spec.ids.has(id) || !v || typeof v !== 'object') continue
        const index = group.filters.findIndex((f) => f && f.id === id)
        if (index < 0) continue
        const now = (group.state && group.state.filters && group.state.filters[id]) || {}
        const next = { ...now }
        if (gearNum(v.min)) next.min = v.min
        if (gearNum(v.max)) { next.max = v.max; next.min = undefined }
        else if (gearNum(v.min)) next.max = undefined
        group.updateFilter(index, next)
        geared.push(id)
      }
    }
    return { geared, off }
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== ORIGIN) return
    const d = e.data
    if (!d || d.__baSource !== 'ba-content') return
    if (d.kind === 'set-price-option') {
      let status = 'error'
      try { status = applyPriceOption(d.option, d.from) } catch (_) {}
      try { window.postMessage({ __baSource: 'ba-bridge', kind: 'price-option-set', reqId: d.reqId, status }, ORIGIN) } catch (_) {}
      return
    }
    if (d.kind !== 'add-stat-filters') return
    handle(d)
  })

  // 이 페이지에서 만든 「원하는 베이스만」 그룹 — 조건 id 를 이은 글 → 유형. 거래소 그룹에는 표시를 남길 자리가 없다(주소로 옮겨질 때 사라진다)
  const madeBases = new Map()
  const signOf = (g) => g.filters.map((f) => f && f.id).join(',')

  async function handle(d) {
    const added = []
    const valued = []
    const skipped = []
    const created = []
    let typed = []
    let misced = []
    let named = false
    let geared = []
    let gearOff = false
    let baseJoined = false
    let baseStale = false
    const reply = (error) => {
      try {
        window.postMessage({ __baSource: 'ba-bridge', kind: 'stat-filters-added', reqId: d.reqId, added, valued, skipped, created, typed, misced, named, geared, gearOff, baseJoined, baseStale, ...(error ? { error } : {}) }, ORIGIN)
      } catch (_) {}
    }
    try {
      if (typeof d.token !== 'string' || !TOKEN_RE.test(d.token) || !Array.isArray(d.items)) return reply('bad-request')
      const el = document.querySelector('.filter-group[data-ba-group-token="' + d.token + '"]')
      const home = el && allVms().find((v) => (v === el.__vue__ || v.$el === el) && typeof v.selectFilter === 'function')
      if (!home) return reply('no-group')
      // 유형을 먼저 정한다 — 능력치 행이 생길 때 티어 칩이 새 유형 기준으로 뜬다
      try { named = applyItem(d.item) } catch (_) { named = false }
      // 베이스 선택에 성공했을 때만 이전 장비 유형을 '모두'로 돌린다.
      try { typed = applyTypeFilters(named && d.item?.name === '' ? { ...d.typeFilters, category: null } : d.typeFilters) } catch (_) { typed = [] }
      try { ({ geared, off: gearOff } = applyGear(d.gear)) } catch (_) { geared = [] }

      // 역할별 대상 그룹 — 필요할 때 한 번만 정한다(같은 요청에서 「필수」 여럿이 새 그룹 하나로 모이게).
      const targets = new Map()
      let homeClaimedByOr = false
      const orMinFor = (role) => {
        const n = d.orMin && typeof d.orMin === 'object' ? d.orMin[role] : null
        return Number.isInteger(n) && n >= 1 && n <= 12 ? n : 1
      }
      // 개수 칸 — 사용자가 창에서 고른 값이다. 누른 개수 그룹을 쓸 때도 그 값으로 맞춘다(창에서 본 숫자와 결과가 같아야 한다).
      const setCount = (vm, role) => { if (typeof vm.updateFloat === 'function') vm.updateFloat('min', String(orMinFor(role))) }
      const baseIds = new Set(Array.isArray(d.baseIds) ? d.baseIds : [])
      const baseShared = new Set(Array.isArray(d.baseShared) ? d.baseShared : [])
      // 지운 그룹의 기억은 버린다 — 같은 id 의 타락 후보 그룹을 나중에 베이스 그룹으로 잘못 본다
      const alive = new Set(statsOf(home).filter((g) => g && Array.isArray(g.filters)).map(signOf))
      for (const sign of madeBases.keys()) if (!alive.has(sign)) madeBases.delete(sign)
      const isAnyOne = (g) => !!g && g.type === 'count' && !g.disabled && Array.isArray(g.filters) && g.filters.length > 0
        && !!g.value && Number(g.value.min) === 1 && g.value.max == null
      const isOtherBase = (g) => isAnyOne(g) && madeBases.has(signOf(g)) && madeBases.get(signOf(g)) !== d.baseClass
      const isBaseGroup = (g) => isAnyOne(g) && !isOtherBase(g) && g.filters.every((f) => f && baseIds.has(f.id))
        && (madeBases.has(signOf(g)) || g.filters.some((f) => !baseShared.has(f.id)))
      const targetFor = async (role) => {
        if (targets.has(role)) return targets.get(role)
        const homeType = statsOf(home)[home.group.id] && statsOf(home)[home.group.id].type
        let vm = null
        if (role === 'here') vm = home
        else if (role === 'and') {
          // 필수는 AND 끼리 합쳐도 뜻이 같으므로 이미 있는 AND 그룹을 쓴다. 없으면 만든다.
          if (homeType === 'and') vm = home
          else {
            const idx = statsOf(home).findIndex((g) => g && g.type === 'and')
            vm = idx >= 0 ? groupVmAt(idx) : null
            if (!vm) { vm = await createGroup(home, 'and'); if (vm) created.push('and') }
          }
        } else if (role === 'weight') {
          // 가중 합계는 다른 그룹에 섞으면 뜻이 바뀐다 — 누른 그룹이 가중 합계일 때만 그 그룹, 아니면 새로 만든다
          vm = homeType === 'weight' ? home : await createGroup(home, 'weight')
          if (vm && vm !== home) created.push('weight')
          const min = d.weight && typeof d.weight === 'object' ? d.weight.min : null
          if (vm && typeof vm.updateFloat === 'function' && typeof min === 'number' && Number.isFinite(min)) vm.updateFloat('min', String(min))
        } else if (role === 'or:base') {
          const isImplicitOnly = (g) => isAnyOne(g) && g.filters.every((f) => String(f && f.id).startsWith('implicit.'))
          const idx = statsOf(home).findIndex(isBaseGroup)
          vm = idx >= 0 ? groupVmAt(idx) : null
          if (vm) baseJoined = true
          else {
            vm = await createGroup(home, 'count')
            if (vm) { created.push('base'); setCount(vm, role) }
          }
          if (vm) baseStale = statsOf(home).some((g, i) => i !== vm.group.id && (isOtherBase(g) || isImplicitOnly(g)))
        } else if (role === 'or' || role.startsWith('or:')) {
          // OR 은 다른 개수 그룹에 섞으면 그 그룹의 N 이 달라진다 — 누른 그룹이 개수 그룹이 아니면 새로 만든다.
          // 나눠 넣을 때는 누른 개수 그룹을 먼저 온 쪽 하나만 쓰고, 다른 쪽은 새 그룹을 만든다(한 그룹에 섞이면 나눈 뜻이 없다).
          // 「둘 중 하나」 줄(or:alt)은 필수라 늘 자기 그룹을 만든다 — 누른 개수 그룹에 섞이면 필수가 「아무거나 하나」가 되고
          // 사용자가 정해 둔 최소도 1로 바뀐다(독립 검토 2026-09-24)
          const alt = role.startsWith('or:alt')
          // 누른 그룹이 「원하는 베이스만」 그룹이면 후보를 섞지 않는다 — 베이스 조건이 풀려 버린다
          if (!alt && homeType === 'count' && !homeClaimedByOr && !isBaseGroup(statsOf(home)[home.group.id]) && !isOtherBase(statsOf(home)[home.group.id])) { vm = home; homeClaimedByOr = true; setCount(vm, role) }
          else {
            vm = await createGroup(home, 'count')
            if (vm) {
              created.push(alt ? 'alt' : 'or')
              setCount(vm, role)
            }
          }
        }
        targets.set(role, vm)
        return vm
      }

      const options = home.availableOptionsFlat || {}
      // 한 번에 넣는 개수 상한 — 넘는 것은 조용히 버리지 않고 알린다(알림에 「넣지 못한 N개」로 나온다)
      for (const item of d.items.slice(MAX_ITEMS)) skipped.push({ id: String(item && item.id), reason: 'limit' })
      for (const item of d.items.slice(0, MAX_ITEMS)) {
        const id = item && item.id
        if (typeof id !== 'string' || !ID_RE.test(id)) { skipped.push({ id: String(id), reason: 'bad-id' }); continue }
        // 거래소가 모르는 id 를 넣으면 selectFilter 가 조용히 무시한다 — 무시당한 걸 알리려고 먼저 본다.
        if (!options[id]) { skipped.push({ id, reason: 'unknown' }); continue }
        const role = isRole(item.role) ? item.role : 'here'
        const vm = await targetFor(role)
        if (!vm) { skipped.push({ id, reason: 'no-target' }); continue }
        const filtersNow = () => {
          const g = statsOf(vm)[vm.group.id]
          return g && Array.isArray(g.filters) ? g.filters : []
        }
        // 선택지 번호가 둘인 조건도 있다(소아사의 진주 `…|1|66` — 부위 | 보조 젬)
        const [statId, ...rest] = id.split('|')
        const option = rest.length ? rest.join('|') : undefined
        const matches = (f) => f && (f.id === id || (option !== undefined && f.id === statId && String(f.value?.option) === option))
        if (filtersNow().some(matches)) { skipped.push({ id, reason: 'have' }); continue }
        vm.selectFilter({ id })
        await Promise.resolve()
        const index = filtersNow().findIndex(matches)
        if (index < 0) { skipped.push({ id, reason: 'rejected' }); continue }
        added.push(id)
        if (role === 'weight') {
          const w = item.value && Number(item.value.weight)
          if (Number.isFinite(w) && w !== 0 && typeof vm.updateFilter === 'function') { vm.updateFilter(index, { ...filtersNow()[index].value, weight: w }); valued.push(id) }
          continue
        }
        const value = cleanValue(item.value)
        if (!value || typeof vm.updateFilter !== 'function') continue
        vm.updateFilter(index, { ...filtersNow()[index].value, ...value })
        valued.push(id)
      }
      const baseVm = targets.get('or:base')
      const baseGroup = baseVm && statsOf(baseVm)[baseVm.group.id]
      if (baseGroup && Array.isArray(baseGroup.filters) && baseGroup.filters.length) madeBases.set(signOf(baseGroup), d.baseClass)
      // 요청한 속성을 넣지 못했으면 기존 검색의 타락·함양 설정을 보존한다.
      if (!skipped.some((item) => item.reason !== 'have')) {
        try { misced = await applyMiscFilters(d.misc) } catch (_) { misced = [] }
      }
      reply()
    } catch (_) {
      reply('exception')
    }
  }
})()

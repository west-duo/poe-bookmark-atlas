export function el(doc, tag, className, text) {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}

/** 고유·비고유 속성 목록이 공유하는 접이식 카드. 검색 중 임시로 연 상태와 사용자가 직접 고른 상태를 구분한다. */
export function createAffixBand(doc, { pool, label, desc, meta, startOpen, onToggle }) {
  const root = el(doc, 'section', 'ba-affix-band')
  root.dataset.pool = pool
  const head = el(doc, 'button', 'ba-affix-band-head')
  head.type = 'button'
  head.append(el(doc, 'span', 'ba-affix-band-name', label))
  if (desc) head.append(el(doc, 'span', 'ba-affix-band-desc', desc))
  const toggle = el(doc, 'span', 'ba-affix-band-toggle')
  const toggleLabel = el(doc, 'span', 'ba-affix-band-toggle-label')
  toggle.append(toggleLabel, el(doc, 'span', 'ba-affix-sec-chev'))
  head.append(el(doc, 'span', 'ba-affix-band-meta', meta), toggle)
  const body = el(doc, 'div', 'ba-affix-band-body')
  root.append(head, body)

  function setOpen(open) {
    root.classList.toggle('is-open', open)
    head.setAttribute('aria-expanded', String(open))
    toggleLabel.textContent = open ? '접기' : '펼치기'
    body.hidden = !open
  }
  const band = { el: root, body, setOpen, startOpen }
  setOpen(startOpen)
  head.addEventListener('click', () => {
    band.startOpen = body.hidden
    setOpen(band.startOpen)
    onToggle(band.startOpen)
  })
  return band
}

/**
 * 테마에 맞춘 숫자칸 — 브라우저 기본 증감 화살표를 숨기고 ▲▼ 단추를 붙인다(사용자 요청 2026-12-14).
 * 방향키 ↑↓(Shift = 10배)와, 칸에 포커스가 있을 때의 마우스 휠로도 바꾼다. 값이 바뀌면 칸에 input 이벤트를 낸다.
 * 단추는 Tab 순서에서 뺀다 — 키보드는 칸의 방향키로 같은 일을 한다.
 * @param {{value?:string, placeholder?:string, step?:number, min?:number|null, max?:number|null, label:string, className?:string}} o
 */
export function numField(doc, { value = '', placeholder = '', step = 1, min = 0, max = null, label, className = '' }) {
  const wrap = el(doc, 'span', `ba-num ${className}`.trim())
  const input = el(doc, 'input', 'ba-num-input')
  input.type = 'number'
  input.step = 'any'
  input.inputMode = 'decimal'
  if (min != null) input.min = String(min)
  if (max != null) input.max = String(max)
  input.placeholder = placeholder
  input.value = value
  input.setAttribute('aria-label', label)
  const round = (n) => Math.round(n * 1000) / 1000 // 0.1 을 여러 번 더할 때 생기는 꼬리를 자른다
  const bump = (dir, big) => {
    const now = Number(input.value)
    const base = input.value.trim() !== '' && Number.isFinite(now) ? now : Number(placeholder) || 0
    let next = round(base + dir * step * (big ? 10 : 1))
    if (min != null) next = Math.max(min, next)
    if (max != null) next = Math.min(max, next)
    input.value = String(next)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const steps = el(doc, 'span', 'ba-num-steps')
  for (const [dir, word, path] of [[1, '늘리기', 'M2 6.5L5 3.5L8 6.5'], [-1, '줄이기', 'M2 3.5L5 6.5L8 3.5']]) {
    const b = el(doc, 'button', 'ba-num-step')
    b.type = 'button'
    b.tabIndex = -1
    b.dataset.dir = dir > 0 ? 'up' : 'down'
    b.setAttribute('aria-label', `${label} ${word}`)
    b.innerHTML = `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`
    // mousedown 에서 막아야 칸의 포커스가 단추로 넘어가지 않는다
    b.addEventListener('mousedown', (e) => e.preventDefault())
    b.addEventListener('click', (e) => { e.preventDefault(); bump(dir, e.shiftKey); input.focus({ preventScroll: true }) })
    steps.appendChild(b)
  }
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    bump(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey)
  })
  // 휠은 칸에 포커스가 있을 때만 — 목록을 굴리다 지나가는 칸의 값이 바뀌면 안 된다
  input.addEventListener('wheel', (e) => {
    if (doc.activeElement !== input && input.getRootNode?.()?.activeElement !== input) return
    e.preventDefault()
    bump(e.deltaY < 0 ? 1 : -1, e.shiftKey)
  }, { passive: false })
  input.addEventListener('input', () => wrap.classList.toggle('is-bad', input.validity.badInput))
  wrap.append(input, steps)
  return { el: wrap, input }
}

/** 숫자칸 글자 — 형식이 틀리면 브라우저가 value 를 '' 로 주므로 '?' 로 돌려 「비움(기본값)」과 가른다 */
/** 베타 칩 — 실제 거래소에서 충분히 확인하지 못한 기능에 붙인다. 스크린 리더는 이름 뒤에 「베타」로 읽는다 */
export function betaChip(doc) {
  return el(doc, 'span', 'ba-beta-chip', '베타')
}

export const numText = (input) => (input.validity?.badInput ? '?' : input.value)

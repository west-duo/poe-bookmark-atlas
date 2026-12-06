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

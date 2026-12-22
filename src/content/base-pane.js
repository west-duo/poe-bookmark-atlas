// src/content/base-pane.js
// 속성 목록 창의 「원하는 베이스만」 — 베이스마다 고정 속성을 보여 주고, 누른 베이스만 찾게 한다(사용자 요청 2026-12-22).
// 고른 베이스를 조건으로 바꾸는 규칙은 lib/basePicks.js. 접은 채 시작한다 — 창에서 먼저 보여야 할 것은 속성 목록이다.
import { basePicksOf } from '../lib/basePicks.js'
import { el } from './affix-picker-dom.js'

/**
 * @param {Document} doc
 * @param {{onChange:()=>void}} args 고른 것이 바뀌면 부른다
 * @returns {{el:HTMLElement, setList:(list:object[])=>void, clear:()=>void, picked:()=>{names:string[], count:number, ids:string[], together:number}|null}}
 */
export function createBasePane(doc, { onChange }) {
  let list = []
  let open = false
  const chosen = new Set() // 칸 순번
  let cells = [] // { index, btn, tag }

  const root = el(doc, 'div', 'ba-bp')
  root.setAttribute('role', 'group')
  root.setAttribute('aria-label', '원하는 베이스만')
  root.hidden = true
  const head = el(doc, 'div', 'ba-bp-head')
  const status = el(doc, 'span', 'ba-bp-status')
  const toggle = el(doc, 'button', 'ba-bp-toggle')
  toggle.type = 'button'
  head.append(el(doc, 'span', 'ba-bp-label', '원하는 베이스만'), status, toggle)
  const panel = el(doc, 'div', 'ba-bp-panel')
  const grid = el(doc, 'div', 'ba-bp-grid')
  const note = el(doc, 'p', 'ba-bp-note')
  panel.append(grid, note)
  root.append(head, panel)

  const namesOf = () => [...new Set([...chosen].sort((a, b) => a - b).map((i) => list[i].n))]

  const paint = () => {
    const { together } = basePicksOf(list, chosen)
    for (const c of cells) {
      const on = chosen.has(c.index)
      c.btn.setAttribute('aria-pressed', String(on))
      c.btn.classList.toggle('is-on', on)
      c.btn.classList.toggle('is-together', together.has(c.index))
      c.tag.hidden = !together.has(c.index)
    }
    panel.hidden = !open
    toggle.textContent = open ? '접기' : '베이스 고르기'
    toggle.setAttribute('aria-expanded', String(open))
    const names = namesOf()
    status.classList.toggle('is-picked', names.length > 0)
    status.textContent = open || !names.length ? '누른 베이스만 나와요 · 안 고르면 모두 나와요' : names.join(', ')
  }

  toggle.addEventListener('click', () => { open = !open; paint() })

  const build = () => {
    grid.textContent = ''
    cells = []
    list.forEach((b, index) => {
      if (!b.l.length) return
      const btn = el(doc, 'button', 'ba-bp-cell')
      btn.type = 'button'
      btn.appendChild(el(doc, 'b', 'ba-bp-name', b.n))
      for (const t of b.t) btn.appendChild(el(doc, 'span', 'ba-bp-stat', t))
      const tag = el(doc, 'em', 'ba-bp-tag', '같이 나옴')
      btn.appendChild(tag)
      btn.addEventListener('click', () => {
        if (chosen.has(index)) chosen.delete(index)
        else chosen.add(index)
        paint()
        onChange()
      })
      grid.appendChild(btn)
      cells.push({ index, btn, tag })
    })
    const off = list.length - cells.length
    note.textContent = '고정 속성이 같은 베이스는 나눌 수 없어 같이 나와요.' + (off ? ` 고정 속성으로 찾을 수 없는 베이스 ${off}종은 뺐어요.` : '')
  }

  return {
    el: root,
    /** 유형이 바뀌면 그 유형의 베이스로 갈아 끼운다. 같은 목록이면 고른 것을 그대로 둔다. */
    setList(next) {
      if (next !== list) {
        list = next
        chosen.clear()
        build()
      }
      root.hidden = !list.length
      paint()
    },
    clear() { chosen.clear(); paint() },
    picked() {
      if (!chosen.size) return null
      const { ids, together } = basePicksOf(list, chosen)
      return { names: namesOf(), count: chosen.size, ids, together: together.size }
    },
  }
}

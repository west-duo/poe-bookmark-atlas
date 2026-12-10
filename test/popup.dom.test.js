// @vitest-environment jsdom
// 팝업 — 지금까지 자동 검증이 전혀 없던 표면이다. 그 공백에서 회귀가 하나 나왔다:
// '영문 거래소 접근 다시 켜기' 를 hidden 으로 숨겼는데 `.pop-btn { display: flex }` 가 이겨
// **빈 pill 이 남았다**(제보 2026-08-18). 제보로만 드러났고 커밋 전에는 아무도 몰랐다.
//
// popup.js 는 import 시점에 DOM 을 조립하므로, 시나리오마다 resetModules + 동적 import 로 다시 태운다.
import { describe, it, expect, beforeEach, vi } from 'vitest'

function mockChrome({ granted = true, tradeTab = true, commandKeys = { 'toggle-panel': 'Alt+N', 'save-search': 'Alt+S' }, shortcutError = false, browser = { family: 'chrome', windows: true }, settingsError = false } = {}) {
  const calls = { create: [], reload: [], sendMessage: [], request: 0, set: [], closed: 0 }
  // 팝업 버튼은 대부분 마지막에 window.close() 를 부른다. jsdom 에서 이건 **진짜로 창을 닫아**
  // 다음 테스트의 document 를 무효로 만든다 → 스텁으로 덮고, 닫았는지도 함께 확인한다.
  window.close = () => { calls.closed++ }
  globalThis.chrome = {
    runtime: {
      getManifest: () => ({ version: '0.9.2' }),
      sendMessage: async (m) => {
        calls.sendMessage.push(m)
        if (m.type === 'ba-shortcuts') {
          if (shortcutError) throw new Error('worker unavailable')
          return { ok: true, keys: commandKeys, browser }
        }
        if (m.type === 'ba-open-shortcuts') return { ok: !settingsError }
        return { ok: true }
      },
    },
    tabs: {
      query: async () => [{ id: 7, url: tradeTab ? 'https://poe.kakaogames.com/trade/search/Standard' : 'https://example.com/' }],
      create: async (o) => { calls.create.push(o) },
      reload: async (id) => { calls.reload.push(id) },
      sendMessage: async (_id, m) => { calls.sendMessage.push(m); return tradeTab ? { ok: true } : undefined },
    },
    storage: { local: { async get() { return {} }, async set(o) { calls.set.push(o) } } },
    permissions: {
      contains: async () => granted,
      request: async () => { calls.request++; return true },
    },
  }
  return calls
}

async function mountPopup(opts) {
  document.body.innerHTML = '<div id="app"></div>'
  const calls = mockChrome(opts)
  vi.resetModules()
  await import('../src/popup/popup.js')
  await new Promise((r) => setTimeout(r, 0)) // renderGlobalBtn 등 비동기 마무리
  return calls
}

beforeEach(() => { document.body.innerHTML = '' })

describe('팝업 렌더', () => {
  it('실제 배정된 패널 단축키만 보여 준다 (웨일 Alt+B 충돌 및 사용자 지정)', async () => {
    await mountPopup({ commandKeys: { 'toggle-panel': '', 'save-search': 'Ctrl+Shift+S' }, browser: { family: 'whale', windows: true } })
    expect(document.querySelector('.pop-sc-keys[data-cmd="toggle-panel"]').textContent).toBe('지정 안 됨')
    expect([...document.querySelectorAll('.pop-sc-keys[data-cmd="save-search"] kbd')].map(e => e.textContent)).toEqual(['Ctrl', 'Shift', 'S'])
    const notice = document.getElementById('pop-shortcut-warning')
    expect(notice.hidden).toBe(false)
    expect(document.getElementById('pop-shortcut-limit').hidden).toBe(true)
    expect(notice.textContent).toContain('Alt+M 시도')
    expect(notice.textContent).toContain('모두 확인할 수 없어요')
    expect(document.getElementById('pop-shortcuts-label').textContent).toContain('웨일')
  })

  it('실제 배정을 확인할 수 없을 때 제안 키를 배정된 것처럼 표시하지 않는다', async () => {
    await mountPopup({ shortcutError: true })
    expect([...document.querySelectorAll('.pop-sc-keys[data-cmd]')].map(e => e.textContent)).toEqual(['확인 실패', '확인 실패'])
    expect(document.querySelectorAll('.pop-sc-keys[data-cmd] kbd')).toHaveLength(0)
    expect(document.getElementById('pop-shortcut-warning').hidden).toBe(true)
  })

  it('정상 기본 키와 검색 단축키는 기존대로 표시한다', async () => {
    await mountPopup()
    expect([...document.querySelectorAll('.pop-sc-keys[data-cmd="toggle-panel"] kbd')].map(e => e.textContent)).toEqual(['Alt', 'N'])
    expect([...document.querySelectorAll('.pop-sc-keys[data-cmd="save-search"] kbd')].map(e => e.textContent)).toEqual(['Alt', 'S'])
    expect([...document.querySelectorAll('.pop-sc-keys:not([data-cmd]) kbd')].map(e => e.textContent)).toEqual(['Alt', 'K', 'Alt', 'F', 'Alt', 'A', 'Alt', 'G'])
    expect(document.getElementById('pop-shortcut-warning').hidden).toBe(true)
    expect(document.getElementById('pop-shortcut-limit').textContent).toContain('동작하지 않을 수 있어요')
  })

  it('핵심 버튼이 모두 있고 버전이 표시된다', async () => {
    await mountPopup()
    expect(document.getElementById('pop-toggle')).toBeTruthy()
    expect(document.getElementById('pop-tour')).toBeTruthy()
    expect(document.getElementById('pop-notes')).toBeTruthy()
    expect(document.querySelector('.pop-title small').textContent).toContain('0.9.2')
  })

  // 이번 회귀를 고정한다 — '보이는데 내용이 빈' 요소는 거의 항상 버그다.
  // hidden 을 썼다가 display 규칙에 지는 유형을 표면 전체에서 잡는다.
  it('내용이 빈 버튼·링크가 화면에 남지 않는다 (빈 pill 회귀)', async () => {
    await mountPopup({ granted: true })
    const empties = [...document.querySelectorAll('.pop button, .pop a')].filter((el) => {
      if (el.hidden && getComputedStyle(el).display === 'none') return false // 진짜로 숨겨진 것은 제외
      return !el.textContent.trim() && !el.querySelector('img, svg')
    })
    expect(empties.map((e) => e.id || e.className)).toEqual([])
  })

  it('권한이 있으면 영문 거래소 버튼은 DOM 에서 사라진다', async () => {
    await mountPopup({ granted: true })
    expect(document.getElementById('pop-global')).toBeNull()
  })

  it('권한이 없으면 그 버튼이 문구를 갖고 나타난다', async () => {
    await mountPopup({ granted: false })
    const btn = document.getElementById('pop-global')
    expect(btn).toBeTruthy()
    expect(btn.textContent.trim()).not.toBe('')
    expect(btn.disabled).toBe(false)
  })
})

describe('팝업 액션', () => {
  it('업데이트 노트 버튼은 전체 이력 요청을 보낸다', async () => {
    const calls = await mountPopup()
    document.getElementById('pop-notes').click()
    await new Promise((r) => setTimeout(r, 0))
    expect(calls.sendMessage).toContainEqual({ type: 'ba-open-update', all: true })
    expect(calls.closed).toBe(1) // 노트를 새 탭으로 보냈으면 팝업은 닫힌다
  })

  it('권한 버튼은 permissions.request 를 부르고, 허용되면 영문 거래소 탭을 새로고침한다', async () => {
    const calls = await mountPopup({ granted: false, tradeTab: true })
    globalThis.chrome.tabs.query = async () => [{ id: 7, url: 'https://www.pathofexile.com/trade/search/Standard' }]
    document.getElementById('pop-global').click()
    await new Promise((r) => setTimeout(r, 0))
    expect(calls.request).toBe(1)
    expect(calls.reload).toContain(7)
  })
})

it('단축키 설정은 사용자가 클릭해야 열며, 실패하면 팝업을 유지한다', async () => {
  const calls = await mountPopup({ commandKeys: { 'toggle-panel': '', 'save-search': 'Alt+V' }, settingsError: true })
  expect(document.getElementById('pop-shortcut-warning').textContent).toContain('Alt+M 시도')
  expect(calls.sendMessage).not.toContainEqual({ type: 'ba-open-shortcuts' })
  document.getElementById('pop-shortcuts').click()
  await new Promise(r => setTimeout(r, 0))
  expect(calls.sendMessage).toContainEqual({ type: 'ba-open-shortcuts' })
  expect(calls.closed).toBe(0)
  expect(document.getElementById('pop-shortcuts-label').textContent).toContain('열지 못했어요')
})


it('사용자가 직접 유지한 Alt+B는 새 기본값으로 덮어쓰지 않는다', async () => {
  const calls = await mountPopup({ commandKeys: {'toggle-panel': 'Alt+B', 'save-search': 'Alt+S'} })
  expect(document.querySelector('.pop-sc-keys[data-cmd="toggle-panel"]').textContent).toBe('AltB')
  expect(document.getElementById('pop-shortcut-warning').hidden).toBe(true)
  expect(calls.sendMessage).toEqual([{type: 'ba-shortcuts'}])
  document.getElementById('pop-shortcuts').click()
  await new Promise(r => setTimeout(r, 0))
  expect(calls.sendMessage).toContainEqual({ type: 'ba-open-shortcuts' })
  expect(calls.closed).toBe(1)
})

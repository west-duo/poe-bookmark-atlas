import { describe, it, expect, vi } from 'vitest'
import { shortcutAdvice, shortcutBrowser } from '../src/lib/commandKeys.js'
import { commandShortcuts, openCommandSettings } from '../src/lib/commandShortcutApi.js'
import manifest from '../manifest.json'

describe('실제 배정 조회와 브라우저별 복구', () => {
  it('새 기본값과 macOS 예외, 저장 키 및 권한을 유지한다', () => {
    expect(manifest.commands['toggle-panel'].suggested_key).toEqual({default: 'Alt+N', mac: 'Alt+B'})
    expect(manifest.commands['save-search'].suggested_key).toEqual({default: 'Alt+S'})
    expect(manifest.permissions).toEqual(['storage', 'tabs'])
  })
  it('배정 있음·없음·조회 실패를 구분하고 사용자의 키를 바꾸지 않는다', async () => {
    const update = vi.fn()
    const env = { navigator: { userAgent: 'Mozilla Windows Chrome/159 Whale/5' }, chrome: { commands: { getAll: async () => [{ name: 'toggle-panel', shortcut: '' }, { name: 'save-search', shortcut: 'Ctrl+Shift+S' }, { name: '_execute_action', shortcut: 'Alt+N' }], update } } }
    expect(await commandShortcuts(env)).toEqual({ keys: { 'toggle-panel': '', 'save-search': 'Ctrl+Shift+S' }, browser: { family: 'whale', windows: true }, occupied: ['Alt+N'] })
    env.chrome.commands.getAll = async () => [{ name: 'toggle-panel', shortcut: 'Alt+N' }]
    expect((await commandShortcuts(env)).keys).toEqual({ 'toggle-panel': 'Alt+N', 'save-search': null })
    expect(update).not.toHaveBeenCalled()
  })

  it('후보는 Windows에서 확인한 브라우저 범위로 제한하고 이미 배정된 키는 제외한다', () => {
    const a = shortcutAdvice({ 'toggle-panel': '', 'save-search': '' }, { family: 'whale', windows: true })
    expect(a.map(x => x.candidate)).toEqual(['Alt+M', 'Alt+V'])
    expect(a[0].retry).toBe('Alt+N')
    expect(shortcutAdvice({ 'toggle-panel': 'Alt+V', 'save-search': '' }, { family: 'edge', windows: true })[0].candidate).toBe('Alt+N')
    expect(shortcutAdvice({ 'toggle-panel': '', 'save-search': 'Alt+S' }, { family: 'chrome', windows: false })[0].candidate).toBe(null)
    expect(shortcutAdvice({ 'toggle-panel': null, 'save-search': undefined }, { family: 'chrome', windows: true })).toEqual([])
    expect(shortcutBrowser({ ua: 'Windows Chrome/158 Edg/158' }).family).toBe('edge')
    expect(shortcutAdvice({ 'toggle-panel': '', 'save-search': 'Alt+S' }, { family: 'firefox', windows: true })[0]).toMatchObject({ candidate: 'Alt+M', alternatives: [], retry: 'Alt+N' })
    expect(shortcutAdvice({ 'toggle-panel': '', 'save-search': 'Alt+N' }, { family: 'edge', windows: true })[0]).toMatchObject({ candidate: 'Alt+M', alternatives: ['Alt+V'], retry: null })
    expect(shortcutAdvice({ 'toggle-panel': '', 'save-search': 'Alt+N' }, { family: 'edge', windows: true }, ['Alt+M'])[0]).toMatchObject({ candidate: 'Alt+V', alternatives: [], retry: null })
    expect(shortcutAdvice({ 'toggle-panel': '', 'save-search': 'Alt+S' }, { family: 'chrome', windows: true }, ['Alt+N'])[0]).toMatchObject({ candidate: 'Alt+M', retry: null })
  })

  it('Chrome/Edge/Whale 설정 페이지와 Firefox 호환 API를 사용하며 자동 변경하지 않는다', async () => {
    for (const [ua, url] of [['Windows Chrome/159','chrome://extensions/shortcuts'], ['Windows Chrome/158 Edg/158','edge://extensions/shortcuts'], ['Windows Whale/5 Chrome/156','chrome://extensions/shortcuts']]) {
      const create = vi.fn()
      const env = { navigator: { userAgent: ua }, chrome: { tabs: { create } } }
      expect(await openCommandSettings(env)).toEqual({ ok: true })
      expect(create).toHaveBeenCalledWith({ url })
    }
    const openShortcutSettings = vi.fn(), update = vi.fn(), create = vi.fn()
    const env = { browser: { commands: { openShortcutSettings, update } }, chrome: { tabs: { create } }, navigator: { userAgent: 'Windows Firefox/158' } }
    expect(await openCommandSettings(env)).toEqual({ ok: true })
    expect(openShortcutSettings).toHaveBeenCalledOnce()
    expect(update).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(await openCommandSettings({ navigator: { userAgent: 'Firefox/158' } })).toEqual({ ok: false, reason: 'unsupported' })
  })
})

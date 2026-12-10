// src/lib/commandKeys.js
// 패널 단축키(manifest commands — 패널 열기/접기·현재 검색 저장)의 **실제 배정**을 화면 표시용으로 바꾼다. DOM·chrome API 없음.
//
// 왜: 크롬은 다른 확장이 이미 쥔 키를 새 확장에 배정하지 않고 비워 둔다. 그러면 팝오버의 「Alt+S」 는 눌러도 안 되는 키가 된다.
// 실측(2026-11-16 제보 「북마크 저장 단축키가 안 된다」): 한 프로필에 스토어판(꺼 둠)과 개발 빌드(켬)가 함께 있었고,
// Alt+B·Alt+S 는 꺼진 스토어판이 쥐고 있어 개발 빌드에는 배정이 없었다 — 키를 누르면 꺼진 쪽으로 가서 아무 일도 없었다.
// 그래서 배정이 비었으면 「지정 안 됨」 이라고 보여 준다(바꾸는 곳은 팝업의 「패널 단축키 변경하기」).

export const PANEL_COMMANDS = ['toggle-panel', 'save-search']

/** `Alt+S` → ['Alt','S'], 맥의 `⌥⇧S` 는 한 조각. 빈 값이면 빈 배열(지정 안 됨). */
export function shortcutKeys(text) {
  if (typeof text !== 'string' || !text.trim()) return []
  return text.includes('+') ? text.split('+').map((p) => p.trim()).filter(Boolean) : [text.trim()]
}

// Known browser families are detected by capability first and UA only for
// choosing the settings route/common candidate wording, never for assigning keys.
export function shortcutBrowser({ ua = '', whale = false, firefoxSettings = false } = {}) {
  const family = firefoxSettings || /Firefox\//i.test(ua) ? 'firefox'
    : whale || /Whale\//i.test(ua) ? 'whale'
    : /Edg\//i.test(ua) ? 'edge'
    : /Chrom(?:e|ium)\//i.test(ua) ? 'chrome' : 'other'
  return { family, windows: /Windows/i.test(ua) }
}

const BROWSER_LABELS = { chrome: 'Chrome', whale: '웨일', edge: 'Edge', firefox: 'Firefox', other: '브라우저' }
export function shortcutSettingsLabel(info) {
  return (BROWSER_LABELS[info?.family] ?? '브라우저') + ' 확장 단축키 설정'
}

export const SHORTCUT_ASSIGNED_LIMIT = '배정된 키도 브라우저·다른 확장·운영체제 충돌로 동작하지 않을 수 있어요.'
export const SHORTCUT_LIMIT = '직접 해제했다면 그대로 두세요. 브라우저·다른 확장·운영체제 충돌은 모두 확인할 수 없어요. 필요하면 직접 지정 후 거래소에서 확인하세요.'

// Windows fresh-profile candidates only. Never claim that they are available
// in this user's profile or infer the cause of an unassigned shortcut.
export function shortcutAdvice(keys, info, occupied = []) {
  const missing = PANEL_COMMANDS.filter((name) => typeof keys?.[name] === 'string' && !shortcutKeys(keys[name]).length)
  if (!missing.length) return []
  const byBrowser = {
    chrome: ['Alt+N', 'Alt+M', 'Alt+V'],
    edge: ['Alt+N', 'Alt+M', 'Alt+V'],
    whale: ['Alt+N', 'Alt+M', 'Alt+V'],
    firefox: ['Alt+N', 'Alt+M'],
  }
  const available = info?.windows ? byBrowser[info.family] ?? [] : []
  const assigned = new Set([...PANEL_COMMANDS.map((name) => keys?.[name]), ...occupied].map(key => String(key ?? '').replace(/\s/g, '').toLowerCase()))
  const picked = new Set()
  const poolFor = (name) => available.filter((key) => {
    // Alt+N은 패널의 이제 기본값이다. 미할당 시 대안에서 제외하고 재시도만 별도로 안내.
    if (name === 'toggle-panel' && key === 'Alt+N') return false
    if (name === 'save-search' && missing.includes('toggle-panel') && key === 'Alt+N') return false
    return !assigned.has(key.toLowerCase())
  })
  const advice = missing.map((name) => {
    const candidate = poolFor(name).find((key) => !picked.has(key))
    if (candidate) picked.add(candidate)
    const retry = name === 'toggle-panel' && available.includes('Alt+N') && !assigned.has('alt+n') ? 'Alt+N' : null
    return { name, label: name === 'toggle-panel' ? '패널 열기 / 접기' : '현재 검색 저장', candidate: candidate ?? null, retry }
  })
  return advice.map((item) => ({ ...item, alternatives: missing.length === 1 ? poolFor(item.name).filter(key => key !== item.candidate) : [] }))
}

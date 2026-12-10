import { PANEL_COMMANDS, shortcutBrowser } from './commandKeys.js'

const commandApi = (env) => typeof env.browser?.commands?.getAll === 'function' ? env.browser.commands : env.chrome?.commands
const firefoxSettingsApi = (env) => typeof env.browser?.commands?.openShortcutSettings === 'function'
  ? env.browser.commands : typeof env.chrome?.commands?.openShortcutSettings === 'function' ? env.chrome.commands : null

export function commandBrowser(env = globalThis) {
  return shortcutBrowser({
    ua: env.navigator?.userAgent ?? '',
    whale: !!env.whale,
    firefoxSettings: !!firefoxSettingsApi(env),
  })
}

// null = unable to confirm a command; empty string = actually unassigned.
export async function commandShortcuts(env = globalThis) {
  const api = commandApi(env)
  if (!api?.getAll) throw Error('commands API unavailable')
  const out = Object.fromEntries(PANEL_COMMANDS.map(name => [name, null]))
  const occupied = [] // _execute_action 등 이 확장의 다른 명령도 후보에서 제외
  for (const c of await api.getAll()) {
    if (typeof c.shortcut !== 'string') continue
    if (Object.hasOwn(out, c.name)) out[c.name] = c.shortcut
    else if (c.shortcut) occupied.push(c.shortcut)
  }
  return { keys: out, browser: commandBrowser(env), occupied }
}

export async function openCommandSettings(env = globalThis) {
  const settingsApi = firefoxSettingsApi(env)
  if (settingsApi) {
    await settingsApi.openShortcutSettings()
    return { ok: true }
  }
  const { family } = commandBrowser(env)
  const url = { chrome: 'chrome://extensions/shortcuts', edge: 'edge://extensions/shortcuts', whale: 'chrome://extensions/shortcuts', other: 'chrome://extensions/shortcuts' }[family]
  if (!url || !env.chrome?.tabs?.create) return { ok: false, reason: 'unsupported' }
  await env.chrome.tabs.create({ url })
  return { ok: true }
}

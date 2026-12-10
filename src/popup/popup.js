// POE 북마크 아틀라스 — 확장 팝업 (확장 팝업.dc.html 재현)
import './popup.css'
import { icon } from '../lib/icons.js'
import { shortcutKeys, shortcutAdvice, shortcutSettingsLabel, SHORTCUT_LIMIT, SHORTCUT_ASSIGNED_LIMIT } from '../lib/commandKeys.js'
import icon128 from '../icons/icon128.png'
import cafeImg from '../icons/naver_cafe_logo.webp'
import ytImg from '../icons/yt_icon_rgb.png'
import discordImg from '../icons/icon_clyde_white_RGB.png'

const SHORTCUTS_PANEL = [
  { label: '패널 열기 / 접기', command: 'toggle-panel' },
  { label: '현재 검색 저장', command: 'save-search' },
  { label: '북마크·히스토리 검색', keys: ['Alt', 'K'] },
]
const SHORTCUTS_STAT = [
  { label: '아이템 검색 포커스', keys: ['Alt', 'F'] },
  { label: '능력치 필터 추가', keys: ['Alt', 'A'] },
  { label: '능력치 그룹 추가', keys: ['Alt', 'G'] },
]
const TRADE_HOME = 'https://poe.kakaogames.com/trade2/search/poe2'

const version = chrome.runtime.getManifest().version
const scRow = (s) => `<div class="pop-sc-row"><span>${s.label}</span><span class="pop-sc-keys"${s.command ? ` data-cmd="${s.command}"` : ''}>${s.command ? '<span class="pop-sc-state">확인 중</span>' : s.keys.map((k) => `<kbd>${k}</kbd>`).join('')}</span></div>`

document.getElementById('app').innerHTML = `
  <div class="pop">
    <div class="pop-head">
      <img src="${icon128}" alt="" />
      <span class="pop-title"><b>POE 북마크 아틀라스</b><small>POE TRADE MANAGER · v${version}</small></span>
    </div>
    <div class="pop-intro"><p>거래소 검색을 <b>자동으로 기록</b>하고, 복잡한 조건은 <span class="hl">북마크</span>로 영구 보관해요. 다시 짤 필요 없이 한 번에 다시 엽니다.</p></div>
    <div class="pop-sc">
      <div class="pop-sc-label">패널 단축키</div>
      <div class="pop-sc-list">${SHORTCUTS_PANEL.map(scRow).join('')}</div>
      <div id="pop-shortcut-warning" class="pop-shortcut-warning" role="status" hidden></div>
      <button class="pop-sc-edit" id="pop-shortcuts">
        <span class="ic-box">${icon('pencil', 14)}</span>
        <span class="tx"><b>패널 단축키 변경하기</b><small id="pop-shortcuts-label">브라우저 확장 단축키 설정</small></span>
        <span class="ext">${icon('external', 14)}</span>
      </button>
      <p class="pop-shortcut-limit" id="pop-shortcut-limit">${SHORTCUT_ASSIGNED_LIMIT}</p>
      <div class="pop-sc-label">검색 단축키</div>
      <div class="pop-sc-list">${SHORTCUTS_STAT.map(scRow).join('')}</div>
    </div>
    <div class="pop-cta">
      <button class="pop-btn pop-btn--primary" id="pop-toggle">${icon('bookmark', 15)}패널 열기 / 접기</button>
      <button class="pop-btn pop-btn--ghost" id="pop-tour">${icon('sparkle', 14)}사용법 가이드 다시 보기</button>
      <button class="pop-btn pop-btn--ghost" id="pop-notes">${icon('external', 14)}업데이트 노트 보기</button>
      <button class="pop-btn pop-btn--ghost" id="pop-global" hidden></button>
    </div>
    <div class="pop-foot">
      <span class="pop-foot-tx"><b>피드백 · 문의</b><small>버그 제보·건의는 커뮤니티로</small></span>
      <a class="pop-soc pop-soc--cafe" href="https://cafe.naver.com/seominugi" target="_blank" rel="noopener" title="네이버 카페에서 문의하기"><img src="${cafeImg}" alt="네이버 카페" style="width:18px;height:18px" /></a>
      <a class="pop-soc pop-soc--yt" href="https://www.youtube.com/@seominugi" target="_blank" rel="noopener" title="유튜브 채널"><img src="${ytImg}" alt="유튜브" style="width:20px;height:14px" /></a>
      <a class="pop-soc pop-soc--dc" href="https://discord.gg/kEm2G2qcZQ" target="_blank" rel="noopener" title="디스코드 서버 참여"><img src="${discordImg}" alt="디스코드" style="width:17px;height:17px" /></a>
    </div>
  </div>`

// ── 핸들러 ──
const $ = (id) => document.getElementById(id)
// Manifest의 제안 키와 실제 배정은 다를 수 있다(웨일의 Alt+B 등 브라우저 키 충돌).
// 패널과 같은 서비스 워커 응답을 써서 배정되지 않은 키를 동작한다고 안내하지 않는다.
async function renderCommandKeys() {
  let keys, browser, occupied
  try {
    const result = await chrome.runtime.sendMessage({ type: 'ba-shortcuts' })
    if (result?.ok) { keys = result.keys; browser = result.browser; occupied = result.occupied }
  } catch (_) {}
  for (const el of document.querySelectorAll('.pop-sc-keys[data-cmd]')) {
    const value = keys?.[el.dataset.cmd]
    const parts = shortcutKeys(value)
    el.replaceChildren()
    if (!parts.length) {
      const state = document.createElement('span')
      state.className = 'pop-sc-state' + (typeof value === 'string' ? ' is-unassigned' : '')
      state.textContent = typeof value === 'string' ? '지정 안 됨' : '확인 실패'
      state.title = '패널 단축키 변경하기에서 실제 배정된 단축키를 확인하세요.'
      el.appendChild(state)
      continue
    }
    for (const part of parts) {
      const kbd = document.createElement('kbd')
      kbd.textContent = part
      el.appendChild(kbd)
    }
  }
  const notice = $('pop-shortcut-warning')
  const advice = shortcutAdvice(keys, browser, occupied)
  notice.hidden = !advice.length
  $('pop-shortcut-limit').hidden = advice.length > 0
  if (advice.length) {
    const title = document.createElement('b'); title.textContent = '단축키가 지정되지 않았어요'
    const details = document.createElement('p'); details.textContent = advice.map(a => a.label + ': ' + (a.candidate ? a.candidate + ' 시도' + (a.alternatives.length ? ' (대안: ' + a.alternatives.join(', ') + ')' : '') : '다른 키 직접 지정 (미검증)') + (a.retry ? ' · 기본 ' + a.retry + ' 재시도 가능' : '')).join(' / ')
    const limit = document.createElement('small'); limit.textContent = SHORTCUT_LIMIT
    notice.replaceChildren(title, details, limit)
  }
  $('pop-shortcuts-label').textContent = shortcutSettingsLabel(browser)
}
renderCommandKeys()

const isTrade = (url) => /(poe\.kakaogames\.com|www\.pathofexile\.com)\/trade2?\//i.test(url || '')
async function activeTab() { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return t }

// content script에 명령 전달. 거래소 탭이 아니면 false.
async function sendCmd(cmd) {
  const t = await activeTab()
  if (t && isTrade(t.url)) { try { await chrome.tabs.sendMessage(t.id, { type: 'ba-command', cmd }) } catch (_) {} return true }
  return false
}

// 거래소가 아닐 때 열어 줄 주소. **카카오로 고정하면 안 된다** — GGG 계정 사용자가
// 영문 거래소를 보고 있는데 팝업 버튼이 카카오로 끌고 가면 로그인이 안 돼 아무것도 못 한다
// (제보 2026-08-16: "확장 프로그램 추가하고 거래소 들어가면 강제로 카카오사이트로 이동").
// 지금 탭이 이미 pathofexile 이면 그쪽 거래소를 연다.
async function tradeHome() {
  const t = await activeTab()
  try {
    if (t && new URL(t.url).hostname === 'www.pathofexile.com') return 'https://www.pathofexile.com/trade2/search/poe2'
  } catch (_) {}
  return TRADE_HOME
}

$('pop-toggle').onclick = async () => {
  const ok = await sendCmd('toggle')
  if (!ok) chrome.tabs.create({ url: await tradeHome() }) // 거래소가 아니면 거래소 열기
  window.close()
}
$('pop-tour').onclick = async () => {
  const ok = await sendCmd('tour')
  if (!ok) { try { await chrome.storage.local.set({ baTourRestart: true }) } catch (_) {} chrome.tabs.create({ url: await tradeHome() }) }
  window.close()
}

// ── 영문(글로벌) 거래소 접근이 꺼졌을 때의 복구 문 ──
// 2026-08-18: pathofexile 을 manifest **기본 권한**(host_permissions)으로 올렸다 — 설치만 하면
// 영문 거래소에도 패널이 뜨고 PoB 복사가 영문 원본으로 나간다. 그래서 평소엔 이 버튼을 숨긴다.
// 그래도 지우지 않는 이유: 크롬은 사용자가 확장의 사이트 접근을 직접 내릴 수 있게 한다('클릭할 때만' 등).
// 그렇게 내려간 상태에서는 PoB 가 **조용히** 번역본으로 폴백하므로(제보 2026-08-18) 되돌릴 문이 필요하다.
// chrome.permissions.request 는 **사용자 제스처** 안에서만 통하므로 클릭 핸들러에서 직접 부른다.
const GLOBAL_ORIGINS = { origins: ['https://www.pathofexile.com/*'] }
const globalBtn = $('pop-global')
async function renderGlobalBtn() {
  // 판정에 실패하면 버튼을 띄우지 않는다 — 기본 권한이라 대개 켜져 있고, 멀쩡한데 뜨는 경고가 더 나쁘다.
  let granted = true
  try { granted = await chrome.permissions.contains(GLOBAL_ORIGINS) } catch (_) {}
  // hidden 속성이 아니라 **제거**한다 — `.pop-btn { display: flex }` 가 hidden 을 이겨
  // 빈 버튼이 그대로 남는다(제보 2026-08-18). 되살릴 일이 없는 버튼이라 제거가 맞다.
  if (granted) { globalBtn.remove(); return }
  globalBtn.innerHTML = `${icon('external', 14)}영문 거래소(pathofexile) 접근 다시 켜기`
  globalBtn.title = '이 확장의 www.pathofexile.com 접근이 꺼져 있어요. 켜면 영문 거래소에도 패널이 뜨고 PoB 복사가 영문 원본 그대로 나갑니다.'
  globalBtn.disabled = false
}
globalBtn.onclick = async () => {
  try {
    const ok = await chrome.permissions.request(GLOBAL_ORIGINS)
    await renderGlobalBtn()
    // 권한을 방금 켰으면 이미 열려 있는 영문 거래소 탭은 새로고침해야 스크립트가 주입된다.
    if (ok) {
      const t = await activeTab()
      try { if (t && new URL(t.url).hostname === 'www.pathofexile.com') chrome.tabs.reload(t.id) } catch (_) {}
    }
  } catch (_) {}
}
renderGlobalBtn()
// 전체 이력을 연다(?all=1) — 토스트를 놓쳤거나 예전 것을 다시 보고 싶을 때의 문.
$('pop-notes').onclick = async () => {
  try { await chrome.runtime.sendMessage({ type: 'ba-open-update', all: true }) } catch (_) {}
  window.close()
}
$('pop-shortcuts').onclick = async () => {
  try {
    const result = await chrome.runtime.sendMessage({ type: 'ba-open-shortcuts' })
    if (result?.ok) { window.close(); return }
  } catch (_) {}
  $('pop-shortcuts-label').textContent = '열지 못했어요 · 브라우저 확장 관리에서 직접 변경'
}

// page-bridge.js (MAIN world)
// 페이지의 fetch/XHR를 후킹해 거래 검색(/search)·결과(/fetch) 요청을 가로채
// ISOLATED content script로 window.postMessage 전달한다.
(() => {
  console.log('[BA] page-bridge loaded (MAIN world)')
  const RE = /\/api\/trade2?\/(search|fetch)\//
  const ORIGIN = location.origin
  const kindOf = (url) => (/\/search\//.test(url) ? 'search' : 'fetch')
  // 주소로 열면 거래소가 뜨자마자 검색한다. content-main 은 문서가 다 뜬 뒤에야 실리므로 그 전에 끝난 검색은 받을 곳이
  // 없어 환산 칩·히스토리·PoB 버튼이 빠졌다(2026-12-25 실측). 준비됐다는 말이 올 때까지 **마지막 검색과 그 결과만**
  // 들고 있다가 넘긴다 — 여러 검색을 한꺼번에 넘기면 히스토리 저장끼리 겹쳐 서로 지운다.
  const QUEUE_MAX = 20 // content-main 이 끝내 안 실려도 응답이 쌓이지 않게. 넘치면 뒤의 결과(스크롤)를 버린다
  let queue = []
  window.addEventListener('message', (e) => {
    if (!queue || e.source !== window || e.origin !== ORIGIN) return
    if (!e.data || e.data.__baSource !== 'ba-content' || e.data.kind !== 'bridge-ready') return
    const waiting = queue
    queue = null
    waiting.forEach(post)
  })
  const post = (msg) => {
    if (queue) {
      if (msg.kind === 'search') queue = []
      if (queue.length < QUEUE_MAX) queue.push(msg)
      // 넘기기 전에 리그·조건을 바꾸면 주소가 달라진다 — 응답이 온 때의 주소를 함께 넘긴다.
      // 한 박자 늦게 읽는 것은 바로 넘길 때(postMessage 뒤 처리)와 같은 때의 주소를 얻기 위해서다.
      setTimeout(() => { msg.pageUrl = location.href })
      return
    }
    try {
      window.postMessage({ __baSource: 'ba-bridge', ...msg }, ORIGIN)
      console.log('[BA-bridge] captured', msg.kind, msg.url)
    } catch (_) {}
  }
  const parseMaybe = (b) => {
    if (typeof b === 'string') { try { return JSON.parse(b) } catch (_) { return b } }
    return b
  }

  // 후킹을 네이티브와 구분되지 않게 위장한다.
  // 왜: Cloudflare 등 봇 탐지가 `String(window.fetch)`가 "[native code]"인지 본다. 우리 후킹은
  // 관찰 전용이라 동작엔 영향이 없는데도 봇 점수를 올려, pathofexile.com에서 챌린지가 반복되며
  // 화면이 깜박이는 증상이 있었다(확장을 끄면 사라짐 — 사용자 A/B, 2026-08-05).
  // toString 자신도 네이티브로 보이게 한 겹 더 덮는다(얕은 탐지는 여기까지 본다).
  const fnToString = Function.prototype.toString
  const mask = (patched, orig, name) => {
    try {
      Object.defineProperty(patched, 'name', { value: name, configurable: true })
      Object.defineProperty(patched, 'length', { value: orig.length, configurable: true })
      patched.toString = function () { return fnToString.call(orig) }
      patched.toString.toString = function () { return fnToString.call(fnToString) }
    } catch (_) {}
    return patched
  }

  // --- fetch hook ---
  const origFetch = window.fetch
  window.fetch = mask(function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url
    const p = origFetch.apply(this, arguments)
    if (url && RE.test(url)) {
      const kind = kindOf(url)
      const query = kind === 'search' ? parseMaybe(init && init.body) : undefined
      p.then((r) => r.clone().json().catch(() => null))
        .then((data) => post({ kind, url, query, data }))
        .catch(() => {})
    }
    return p
  }, origFetch, 'fetch')

  // --- XHR hook ---
  const origOpen = XMLHttpRequest.prototype.open
  const origSend = XMLHttpRequest.prototype.send
  XMLHttpRequest.prototype.open = mask(function (method, url) {
    this.__ba = { method: String(method || 'GET').toUpperCase(), url: String(url || '') }
    return origOpen.apply(this, arguments)
  }, origOpen, 'open')
  XMLHttpRequest.prototype.send = mask(function (body) {
    const meta = this.__ba
    if (meta && RE.test(meta.url)) {
      const kind = kindOf(meta.url)
      const query = kind === 'search' ? parseMaybe(body) : undefined
      this.addEventListener('load', () => {
        let data = null
        try { data = JSON.parse(this.responseText) } catch (_) {}
        post({ kind, url: meta.url, query, data })
      })
    }
    return origSend.apply(this, arguments)
  }, origSend, 'send')
})()

// multiHint.js — 「여러 개는 , 또는 | 로 나눠요」 안내 줄 (패널 북마크 검색 · 속성 목록 검색이 같이 쓴다)
//
// `|` 를 칠 줄 모르거나 영문 소문자 l·대문자 I 로 읽는 사용자가 많아(사용자 지적 2026-12-08) 쉼표를 먼저 안내하고,
// `|` 입력법은 우리 툴팁(data-tip)으로 알린다 — 브라우저 기본 title 툴팁은 쓰지 않는다.
// 미러 아틀라스 StashAffixPalette.vue 의 multi-hint 와 같은 문구다.

/** 툴팁 — 패널(.ba-tip)과 페이지(bindPageTip) 모두 data-tip 의 줄바꿈을 살린다. */
export const MULTI_TIP = '| 는 Enter 바로 위 ₩ 키(영문 자판은 역슬래시 키)를 Shift 와 함께 누르면 나옵니다.\n영문 소문자 l·대문자 I 가 아닙니다.'

/** 안내 줄 안쪽 HTML — 키는 기존 키캡(<kbd>) 모양을 쓴다(panel.css · content-main.js 의 .ba-multi-hint kbd). */
export const MULTI_HINT_HTML = '여러 개는 <kbd>,</kbd> 또는 <kbd>|</kbd> 로 나눠요 · <kbd>|</kbd> = <kbd>Shift</kbd>+<kbd>₩</kbd>'

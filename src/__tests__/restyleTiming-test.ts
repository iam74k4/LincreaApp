// 中身が変わったあと、いつ整え直すか（src/webview/page/ezcraftSkin.ts の DARK_JS の update）。
// ふつうは描き直しが 0.06 秒止むまで待つ。人が打っているあいだは 0.25 秒待つ。
// アプリが欄に書き込んだあと（月の ‹ ›）だけは、描き直しが続いていても、最初の変化から 0.3 秒で一度整える。
// ページを開いた・タブを替えたときにそれをすると、描きかけで整えてしまうので、しない（2026-12-09）。
// 整え直しそのものは動かさず、setTimeout に渡した待ち時間だけを見る。
import { JSDOM } from 'jsdom';

import { DARK_JS } from '../webview/page/ezcraftSkin';

type Pass = { update: () => void; typed: (e: { isTrusted: boolean }) => void };

let dom: JSDOM;
let root: HTMLElement;
let pass: Pass;
let delays: number[];
let clock: number;

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>');
  const win = dom.window;
  root = win.document.documentElement;
  (win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener: () => {} });
  delays = [];
  clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  pass = new Function(
    'window',
    'document',
    'root',
    'getComputedStyle',
    'MutationObserver',
    'innerHeight',
    'innerWidth',
    'setTimeout',
    'clearTimeout',
    `${DARK_JS}; return { update: update, typed: typed };`,
  )(
    win,
    win.document,
    root,
    () => ({ getPropertyValue: () => '' }),
    function () {
      return { observe: () => {} };
    },
    800,
    400,
    (_fn: () => void, ms: number) => {
      delays.push(ms);
      return 0;
    },
    () => {},
  );
  delays = [];
});
afterEach(() => {
  jest.restoreAllMocks();
  dom.window.close();
});

/** 0.05 秒ごとに描き直しが続くとき、毎回の待ち時間 */
function streamFor(ms: number): number[] {
  delays = [];
  for (let t = 0; t <= ms; t += 50) {
    pass.update();
    clock += 50;
  }
  return delays;
}

test('ふつうは、描き直しが続くあいだ、0.06 秒ずつ待ち直す（描き終わるまで整えない）', () => {
  expect(streamFor(600).every((ms) => ms === 60)).toBe(true);
});

test('人が打っているあいだは、0.25 秒待つ', () => {
  pass.typed({ isTrusted: true });
  expect(delays.at(-1)).toBe(250);
});

test('アプリが欄に書き込んだあとは、描き直しが続いていても、最初の変化から 0.3 秒で一度整える', () => {
  pass.typed({ isTrusted: false });
  const waits = streamFor(400);
  // 0.25 秒たったところで残りは 0.05 秒、0.3 秒を過ぎたら待たない
  expect(waits[0]).toBe(60);
  expect(waits[5]).toBe(50);
  expect(waits[6]).toBe(0);
});

test('アプリが書き込んでから 3 秒たったら、ふつうに戻る', () => {
  pass.typed({ isTrusted: false });
  clock += 3000;
  expect(streamFor(600).every((ms) => ms === 60)).toBe(true);
});

test('ページを見せる前（myapp-booting）は、アプリが書き込んだあとでも描き終わるのを待つ', () => {
  root.classList.add('myapp-booting');
  pass.typed({ isTrusted: false });
  expect(streamFor(600).every((ms) => ms === 60)).toBe(true);
});

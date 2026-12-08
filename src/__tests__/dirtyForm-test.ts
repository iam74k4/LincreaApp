// 入力したか（src/webview/page/ezcraftSkin.ts の DIRTY_JS）。保存する画面の欄を使う人が変えたら、アプリに dirty を知らせる。
// アプリは、保存しないまま戻ろうとしたときに、入力を捨ててよいか聞く（EzcraftWebView.tsx）。
// 開いたときにページやこのアプリが入れる値は数えない。触ってすぐ、このアプリの部品（ダイヤル・候補）が書いた値は数える
import { JSDOM } from 'jsdom';

import { DIRTY_JS } from '../webview/page/ezcraftSkin';

let dom: JSDOM;
let sent: { type: string; on: boolean }[];
let clock: number;

// 受け手を控えて、使う人の操作（isTrusted: true）とスクリプトの書き込み（false）を作って渡す
// （jsdom の出来事は isTrusted を書き換えられない）
let handlers: Record<string, ((e: { type: string; isTrusted: boolean; target: unknown }) => void)[]>;

let tick: (() => void) | null;

function run(bottomBars: Record<string, string[]>) {
  handlers = {};
  tick = null;
  const on = (type: string, fn: (e: { type: string; isTrusted: boolean; target: unknown }) => void) => {
    (handlers[type] ??= []).push(fn);
  };
  const win = { ReactNativeWebView: { postMessage: (text: string) => sent.push(JSON.parse(text)) }, addEventListener: on };
  const setInterval = (fn: () => void) => {
    tick = fn;
    return 1;
  };
  const clearInterval = () => {
    tick = null;
  };
  new Function('window', 'document', 'CONFIG', 'setInterval', 'clearInterval', DIRTY_JS)(win, { addEventListener: on }, { bottomBars }, setInterval, clearInterval);
}

function fire(el: unknown, type: string, trusted: boolean) {
  (handlers[type] ?? []).forEach((fn) => fn({ type, isTrusted: trusted, target: el }));
}

beforeEach(() => {
  dom = new JSDOM(
    '<!doctype html><html><body>' +
      '<div id="frmAttendanceDtl"><input id="tm_from"><select id="kbn"><option>a</option></select><input type="hidden" id="h"></div>' +
      '<div id="frmAttendance"><input id="month"></div>' +
      '</body></html>',
  );
  sent = [];
  clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  run({ frmAttendanceDtl: ['frmAttendanceDtl_btnIns'] });
});
afterEach(() => {
  jest.restoreAllMocks();
  dom.window.close();
});

const $ = (id: string) => dom.window.document.getElementById(id)!;

test('保存する画面の欄に打ったら、入力したと知らせる（1回だけ）', () => {
  fire($('tm_from'), 'input', true);
  fire($('tm_from'), 'change', true);
  expect(sent).toEqual([{ type: 'dirty', on: true }]);
});

test('選ぶ欄（select）を変えたのも、入力に数える', () => {
  fire($('kbn'), 'change', true);
  expect(sent).toEqual([{ type: 'dirty', on: true }]);
});

test('保存しない画面（検索の月など）の欄は数えない', () => {
  fire($('month'), 'change', true);
  expect(sent).toEqual([]);
});

test('開いたときにページやアプリが入れた値（だれも触っていない）は数えない', () => {
  fire($('tm_from'), 'input', false);
  fire($('tm_from'), 'change', false);
  expect(sent).toEqual([]);
});

test('触ってすぐ、このアプリの部品（ダイヤル・候補）が書いた値は数える', () => {
  fire(dom.window.document.body, 'touchend', true);
  clock += 800;
  fire($('tm_from'), 'change', false);
  expect(sent).toEqual([{ type: 'dirty', on: true }]);
});

test('触ってからしばらくたって、ページが自分で書いた値は数えない', () => {
  fire(dom.window.document.body, 'touchend', true);
  clock += 3000;
  fire($('tm_from'), 'change', false);
  expect(sent).toEqual([]);
});

test('見えない欄（hidden）は数えない', () => {
  fire($('h'), 'change', true);
  expect(sent).toEqual([]);
});

test('保存できたら、入力していない状態に戻す', () => {
  fire($('tm_from'), 'input', true);
  fire(null, 'myapp-saved', false);
  expect(sent).toEqual([
    { type: 'dirty', on: true },
    { type: 'dirty', on: false },
  ]);
});

test('保存する画面のないアプリでは、何もしない', () => {
  dom.window.close();
  dom = new JSDOM('<!doctype html><html><body><input id="x"></body></html>');
  sent = [];
  run({});
  fire($('x'), 'input', true);
  expect(sent).toEqual([]);
});

test('変えた欄がどれも見えなくなったら（保存しないで閉じたシート）、入力していない状態に戻す', () => {
  // jsdom は描かないので、見えているか（getClientRects）は、ここで決める
  let shown = true;
  Object.defineProperty($('tm_from'), 'getClientRects', { value: () => (shown ? [{}] : []) });
  fire($('tm_from'), 'input', true);
  tick?.();
  expect(sent).toEqual([{ type: 'dirty', on: true }]);
  shown = false;
  tick?.();
  expect(sent).toEqual([
    { type: 'dirty', on: true },
    { type: 'dirty', on: false },
  ]);
  expect(tick).toBeNull();
});

test('欄が画面から外されても、入力していない状態に戻す', () => {
  Object.defineProperty($('tm_from'), 'getClientRects', { value: () => [{}] });
  fire($('tm_from'), 'input', true);
  $('frmAttendanceDtl').remove();
  tick?.();
  expect(sent.at(-1)).toEqual({ type: 'dirty', on: false });
});

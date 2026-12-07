// 「データを書き込んだ」というアプリへの知らせ（src/webview/page/bridgeJs.ts の 5。type: 'write'）。
// アプリは、重ねて開いた画面から戻ったとき、その間にこの知らせがあったときだけ元の画面を読み直す（src/webview/writes.ts）。
// EZCraft は、画面を開く・タブや月を替えるだけでも書き込みの通信を送る（勤務表は、開くたびに作業用の表を書き直す）。
// それも数えていたので、勤務表を見ただけで戻ったメニューが、毎回丸ごと読み直された（2026-12-07）。
// 数えるのは、ボタンを押したあとの通信と、トランザクションの中の通信だけ。ページの中の BRIDGE_JS を、そのまま jsdom で動かす。
import { JSDOM } from 'jsdom';

import { BRIDGE_JS } from '../webview/page/bridgeJs';

/** 偽の通信（open で URL を受けるだけ。返事は finish() で返す） */
function makeFakeXHR() {
  return class FakeXHR {
    status = 0;
    responseText = '';
    private listeners: Record<string, (() => void)[]> = {};
    open(_method: string, _url: string) {}
    send() {}
    addEventListener(type: string, fn: () => void) {
      (this.listeners[type] ??= []).push(fn);
    }
    finish() {
      this.status = 200;
      this.responseText = '{"status":"success","meta":{},"data":[]}';
      (this.listeners.load ?? []).forEach((fn) => fn.call(this));
    }
  };
}

let dom: JSDOM;
let closeDom: () => void;
let XHR: ReturnType<typeof makeFakeXHR>;
/** アプリに届いた「書き込んだ」の知らせ（ボタンの名前。通信からの知らせは ''） */
let writes: string[];
/** ページの中の時計（ミリ秒）。テストが進める */
let now: number;

function request(cmd: string) {
  const xhr = new XHR();
  xhr.open('POST', `/procedure/BigData/${cmd}/`);
  xhr.send();
  xhr.finish();
}
const press = (id: string) => (dom.window.document.getElementById(id) as HTMLElement).click();

beforeEach(() => {
  writes = [];
  now = 1_000_000;
  XHR = makeFakeXHR();
  dom = new JSDOM(
    `<!doctype html><html><body>
      <div class="tcc-btn"><a id="save">登 録</a></div>
      <div class="tcc-btn"><a id="search">検索</a></div>
      <div class="tcc-btn"><a id="month">月を替える</a></div>
      <div class="tcc-btn"><i id="icon" class="fa fa-chevron-right"></i></div>
      <div class="tcc-msg-bar-btn" id="yes">はい</div>
      <div class="tcc-msg-bar-btn" id="no">いいえ</div>
      <div class="tcc-msg-box-btn" id="ok">OK</div>
      <div id="plain">ただの文字</div>
    </body></html>`,
    { runScripts: 'outside-only' },
  );
  const w = dom.window as unknown as {
    ReactNativeWebView: unknown;
    XMLHttpRequest: unknown;
    Date: { now: () => number };
    eval: (js: string) => unknown;
  };
  w.ReactNativeWebView = {
    postMessage: (json: string) => {
      const message = JSON.parse(json) as { type: string; label?: string };
      if (message.type === 'write') writes.push(message.label ?? '');
    },
  };
  w.XMLHttpRequest = XHR;
  w.Date.now = () => now;
  closeDom = dom.window.close.bind(dom.window);
  w.eval(BRIDGE_JS);
});
afterEach(() => closeDom());

describe('書き込んだことをアプリに知らせる（BRIDGE_JS の 5）', () => {
  test('開くだけ・見るだけのあいだに EZCraft が送る書き込みは、数えない', () => {
    request('delete');
    request('insert');
    request('update');
    request('upsert');
    expect(writes).toEqual([]);
  });

  test('「登録」を押したら、ボタンの名前で知らせ、そのあと 10 秒以内の書き込みも数える', () => {
    press('save');
    expect(writes).toEqual(['登録']);
    now += 9000;
    request('insert');
    expect(writes).toEqual(['登録', '']);
    now += 2000; // 押してから 11 秒
    request('update');
    expect(writes).toEqual(['登録', '']);
  });

  test('確認の「はい」「OK」のあとの書き込みを数える（ボタンの名前では知らせない）', () => {
    press('yes');
    expect(writes).toEqual([]);
    request('update');
    expect(writes).toEqual(['']);
    now += 60000;
    press('ok');
    request('delete');
    expect(writes).toEqual(['', '']);
  });

  test('書き込みと決まっていないボタン（月を替える など）のあとの書き込みも、念のため数える', () => {
    press('month');
    expect(writes).toEqual([]);
    request('update');
    expect(writes).toEqual(['']);
  });

  test('「検索」「いいえ」・字のないボタン・ボタンでない所を押しても、そのあとの書き込みは数えない', () => {
    ['search', 'no', 'icon', 'plain'].forEach((id) => {
      press(id);
      request('update');
    });
    expect(writes).toEqual([]);
  });

  test('トランザクションの中の書き込みは、ボタンを押していなくても数える（beginTrans から 2 分）', () => {
    request('beginTrans');
    expect(writes).toEqual([]);
    now += 100000;
    request('upsert');
    expect(writes).toEqual(['']);
    now += 30000; // beginTrans から 130 秒
    request('upsert');
    expect(writes).toEqual(['']);
  });

  test('読むだけの通信は、ボタンのあとでも数えない', () => {
    press('save');
    request('getData');
    request('commit');
    expect(writes).toEqual(['登録']);
  });
});

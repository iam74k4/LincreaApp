// 下に固定するボタンの帯（src/webview/page/ezcraftSkin.ts の bottomBars）。
// EZCraft は、ボタンを出す・隠すのを style（visibility）だけで切り替える。整え直しは部品の出入りでしか走らないので、
// 読み込みのあとで出たボタンが、隠れた帯の中に残らないこと（健診の予約登録で、下のボタンが出ていないことがあった。2026-12-06）。
// 見た目の直しを、そのまま jsdom で動かす。
import { JSDOM, VirtualConsole } from 'jsdom';

import { buildSkinScript } from '../webview/page/ezcraftSkin';

let dom: JSDOM;
let doc: Document;

beforeEach(() => {
  dom = new JSDOM(
    `<!doctype html><html><head></head><body>
      <div class="tcc-modal"><div class="tcc-modal-content">
        <div id="MC_reserv_Input" class="tcc-form form-content">
          <div id="MC_reserv_Input_btnSave" class="tcc-component btn" style="top: 17px; visibility: hidden;"><button class="tcc-btn">予約登録</button></div>
          <div id="MC_reserv_Input_btnUpdate" class="tcc-component btn" style="top: 17px; visibility: hidden;"><button class="tcc-btn">予約更新</button></div>
          <div id="MC_reserv_Input_btnCancel" class="tcc-component btn" style="top: 17px; visibility: hidden;"><button class="tcc-btn">予約取消</button></div>
        </div>
      </div></div>
    </body></html>`,
    { runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() },
  );
  doc = dom.window.document;
  const w = dom.window as unknown as Record<string, unknown> & { eval: (js: string) => unknown };
  w.ReactNativeWebView = { postMessage: () => {} };
  w.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  w.eval(buildSkinScript('L_HealthCare'));
  (dom.window as unknown as { __myappRestyleNow: () => void }).__myappRestyleNow();
});
afterEach(() => dom.window.close());

const bar = () => doc.querySelector('.myapp-bottom-bar[data-form="MC_reserv_Input"]')!;
const button = (name: string) => doc.getElementById(`MC_reserv_Input_${name}`)!;
/** 見張り（MutationObserver）の知らせが届くのを待つ */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('ボタンが全部隠れているあいだは、帯も出さない', () => {
  expect(button('btnSave').parentElement).toBe(bar());
  expect(bar().classList.contains('myapp-empty-bar')).toBe(true);
});

test('EZCraft があとから style だけでボタンを出したら、帯を出して、主なボタンにする（整え直しを待たない）', async () => {
  button('btnSave').style.visibility = '';
  await settle();
  expect(bar().classList.contains('myapp-empty-bar')).toBe(false);
  expect(button('btnSave').classList.contains('myapp-bar-primary')).toBe(true);
});

test('出るボタンが変わったら、主なボタンも決め直す。全部隠れたら、帯もまた隠す', async () => {
  button('btnSave').style.visibility = '';
  await settle();
  // 予約がある人: 「予約登録」が隠れて、「予約取消」「予約更新」が出る（帯の並びは 取消・更新・登録。見えているうちの最後が主なボタン）
  button('btnSave').style.visibility = 'hidden';
  button('btnUpdate').style.visibility = '';
  button('btnCancel').style.visibility = '';
  await settle();
  expect(bar().classList.contains('myapp-empty-bar')).toBe(false);
  expect(button('btnSave').classList.contains('myapp-bar-primary')).toBe(false);
  expect(button('btnUpdate').classList.contains('myapp-bar-primary')).toBe(true);
  expect(button('btnCancel').classList.contains('myapp-bar-primary')).toBe(false);
  button('btnUpdate').style.visibility = 'hidden';
  button('btnCancel').style.visibility = 'hidden';
  await settle();
  expect(bar().classList.contains('myapp-empty-bar')).toBe(true);
});

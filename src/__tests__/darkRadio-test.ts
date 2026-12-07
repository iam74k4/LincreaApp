// ダークモードで、使えない選択肢の組（.tcc-component.radio）を塗る色（src/webview/page/ezcraftSkin.ts の DARK_JS の darkFace）。
// 使えない組には、EZCraft が組と中のラベルに明るい灰色を直に書く。それを地の色で塗ると、シートの地と同じ色になって組の面が消えた
// （健診の受診登録。予約登録の同じ組には面がある。2026-12-07）。
// ページは jsdom で作る。getComputedStyle は「インラインの色があればそれ、なければ透明」を返す代わりのものにする（darkPass-test.ts と同じ）。
import { JSDOM } from 'jsdom';

import { DARK_JS } from '../webview/page/ezcraftSkin';

const SURFACE = 'rgb(28, 28, 30)';
const FACE = 'rgb(44, 44, 46)';
const GRAY = 'rgb(246, 246, 246)';

let dom: JSDOM;
let darken: () => void;
let lighten: () => void;

beforeEach(() => {
  const group = (id: string) =>
    `<div id="${id}" class="tcc-component radio" style="background-color: ${GRAY};"><label id="${id}_label" style="background-color: ${GRAY};">東中野</label></div>`;
  dom = new JSDOM(
    `<!doctype html><html><body>
      <div class="tcc-modal">${group('inSheet')}<div id="plain" style="background-color: ${GRAY};"></div></div>
      <div class="myapp-card">${group('inCard')}</div>
      ${group('onPage')}
    </body></html>`,
  );
  const win = dom.window;
  const getComputedStyle = (el: Element) => ({
    backgroundColor: (el as HTMLElement).style?.getPropertyValue('background-color') || 'rgba(0, 0, 0, 0)',
    backgroundImage: 'none',
    color: 'rgb(0, 0, 0)',
    getPropertyValue: () => '0px',
  });
  (win as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: true, addEventListener: () => {} });
  const pass = new Function(
    'window',
    'document',
    'root',
    'getComputedStyle',
    'MutationObserver',
    'innerHeight',
    'innerWidth',
    'setTimeout',
    'clearTimeout',
    `${DARK_JS}; return { darken: darken, lighten: lighten };`,
  )(win, win.document, win.document.documentElement, getComputedStyle, win.MutationObserver, 800, 400, () => 0, () => {}) as {
    darken: () => void;
    lighten: () => void;
  };
  darken = pass.darken;
  lighten = pass.lighten;
});
afterEach(() => dom.window.close());

const bg = (id: string) => dom.window.document.getElementById(id)!.style.getPropertyValue('background-color');

test('シート・カードの中の組は、組の面の色に塗る（地の色にしない）。中のラベルは透明にする', () => {
  darken();
  expect(bg('inSheet')).toBe(FACE);
  expect(bg('inSheet_label')).toBe('transparent');
  expect(bg('inCard')).toBe(FACE);
  expect(bg('inCard_label')).toBe('transparent');
});

test('画面の地にじかに置いた組は、ほかの入力欄と同じ地の色。組でない部品は、これまでどおり地の色', () => {
  darken();
  expect(bg('onPage')).toBe(SURFACE);
  expect(bg('onPage_label')).toBe('transparent');
  expect(bg('plain')).toBe(SURFACE);
});

test('ライトに戻したら、もとの色に戻る', () => {
  darken();
  lighten();
  expect(bg('inSheet')).toBe(GRAY);
  expect(bg('inSheet_label')).toBe(GRAY);
});

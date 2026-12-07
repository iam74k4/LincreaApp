// 資格取得者の検索: 「検索」のあとも、上の条件の欄を動かさない（src/webview/page/appStyles.ts の ITEE_STAY_JS）。
// EZCraft が結果の一覧にフォーカスを移すと、ブラウザが一覧を入れている部品を動かし、取得年度の行が切れた（2026-12-06）。
// ページの中で動く JavaScript を、jsdom のページでそのまま動かす。
import { JSDOM } from 'jsdom';

import { ITEE_STAY_JS } from '../webview/page/appStyles';

const opened: JSDOM[] = [];
afterEach(() => {
  opened.splice(0).forEach((d) => d.window.close());
  jest.restoreAllMocks();
});

/** ページを作り、ITEE_STAY_JS を入れる。excel は、Excel 出力のボタンの style（null ならボタンなし） */
function page(excel: string | null = 'visibility: hidden;') {
  const button = excel === null ? '' : `<div id="LIT_main_btn_Execel" style="${excel}"></div>`;
  const dom = new JSDOM(
    `<!doctype html><html><body>
      <div id="LIT_main">
        ${button}
        <div id="LIT_main_lit_tab">
          <div id="LIT_main_grd_exa_list" tabindex="0"><div id="rows" class="TccGridBodyScroll"></div></div>
        </div>
      </div>
      <div id="other"></div>
    </body></html>`,
  );
  opened.push(dom);
  const { document } = dom.window;
  const iteeStay = new Function('document', 'HTMLElement', `${ITEE_STAY_JS}\nreturn iteeStay;`)(document, dom.window.HTMLElement) as (
    grid: HTMLElement,
  ) => void;
  const byId = (id: string) => document.getElementById(id)!;
  /** el が動いた（scrollTop が top になって、scroll の出来事が起きた）ことにする */
  const scrolled = (el: HTMLElement, top: number) => {
    el.scrollTop = top;
    el.dispatchEvent(new dom.window.Event('scroll'));
    return el.scrollTop;
  };
  return { dom, document, iteeStay, byId, scrolled };
}

describe('資格取得者の検索: 検索のあとも条件の欄を動かさない（ITEE_STAY_JS）', () => {
  test('一覧を入れている部品が動いたら、すぐ元に戻す', () => {
    const { byId, scrolled } = page();
    expect(scrolled(byId('LIT_main'), 36)).toBe(0);
    expect(scrolled(byId('LIT_main_lit_tab'), 36)).toBe(0);
  });

  test('一覧の中のスクロールと、一覧を入れていない部品は、そのまま', () => {
    const { byId, scrolled } = page();
    expect(scrolled(byId('rows'), 500)).toBe(500);
    expect(scrolled(byId('LIT_main_grd_exa_list'), 20)).toBe(20);
    expect(scrolled(byId('other'), 30)).toBe(30);
  });

  test('Excel 出力のボタンが出ている人の画面（一覧を伸ばしていない）は、触らない', () => {
    const { byId, scrolled } = page('top: 664px;');
    expect(scrolled(byId('LIT_main'), 36)).toBe(36);
  });

  test('Excel 出力のボタンがないときも、戻す', () => {
    const { byId, scrolled } = page(null);
    expect(scrolled(byId('LIT_main'), 36)).toBe(0);
  });

  test('一覧へのフォーカスは、画面を動かさないやり方（preventScroll）にする。何度呼んでも付け直さない', () => {
    const { dom, byId, iteeStay } = page();
    const focus = jest.spyOn(dom.window.HTMLElement.prototype, 'focus');
    const grid = byId('LIT_main_grd_exa_list');
    iteeStay(grid);
    const patched = grid.focus;
    iteeStay(grid);
    expect(grid.focus).toBe(patched);
    grid.focus();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    expect(dom.window.document.activeElement).toBe(grid);
  });

  test('Excel 出力のボタンが出ているときのフォーカスは、もとのまま', () => {
    const { dom, byId, iteeStay } = page('top: 664px;');
    const focus = jest.spyOn(dom.window.HTMLElement.prototype, 'focus');
    const grid = byId('LIT_main_grd_exa_list');
    iteeStay(grid);
    grid.focus();
    expect(focus).toHaveBeenLastCalledWith();
  });
});

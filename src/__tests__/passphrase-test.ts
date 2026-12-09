// EZCraft の crypto.js が作る鍵（ezc-passphrase）を、画面をまたいで使い回すスクリプト（src/webview/page/initApp.ts の PASSPHRASE_KEEP_JS）。
// jsdom の中で動かす。画面ごとに WebView が新しくなる（sessionStorage は空・localStorage は残る）ところを、ページを作り直してまねる。
import { JSDOM } from 'jsdom';

import { PASSPHRASE_KEEP_JS } from '../webview/page/initApp';

const KEY = 'ezc-passphrase';
const KEEP = 'myapp.passphrase';
const VALUE = JSON.stringify({ 'prod2.12.0': 'c2FtcGxl' });

/** 新しい WebView のページ。kept は前の画面までに localStorage に残っているもの */
function page(kept: string | null) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/runapp/L_Tims/frmLTiMSTop/', runScripts: 'outside-only' });
  const w = dom.window as unknown as Window & typeof globalThis;
  if (kept !== null) w.localStorage.setItem(KEEP, kept);
  (w as unknown as { eval: (code: string) => unknown }).eval(PASSPHRASE_KEEP_JS);
  /** crypto.js が動いて、ページの DOMContentLoaded まで進める */
  const load = (made?: string) => {
    if (made !== undefined) w.sessionStorage.setItem(KEY, made);
    w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  };
  return { w, load };
}

describe('crypto.js の鍵を画面をまたいで使い回す', () => {
  test('最初の画面では何も置かず、crypto.js が作った鍵を localStorage に写す', () => {
    const { w, load } = page(null);
    expect(w.sessionStorage.getItem(KEY)).toBeNull();
    load(VALUE);
    expect(w.localStorage.getItem(KEEP)).toBe(VALUE);
  });

  test('次の画面では、crypto.js が動く前に sessionStorage へ戻す', () => {
    const { w, load } = page(VALUE);
    expect(w.sessionStorage.getItem(KEY)).toBe(VALUE);
    load();
    expect(w.localStorage.getItem(KEEP)).toBe(VALUE);
  });

  test('版が変わって crypto.js が作り直したら、新しい鍵で上書きする', () => {
    const next = JSON.stringify({ 'prod2.13.0': 'bmV3' });
    const { w, load } = page(VALUE);
    load(next);
    expect(w.localStorage.getItem(KEEP)).toBe(next);
  });

  test('形の違うものは戻さず、写さない', () => {
    expect(page('not json').w.sessionStorage.getItem(KEY)).toBeNull();
    expect(page(JSON.stringify({ a: 1 })).w.sessionStorage.getItem(KEY)).toBeNull();
    const { w, load } = page(null);
    load('[1,2]');
    expect(w.localStorage.getItem(KEEP)).toBeNull();
  });
});

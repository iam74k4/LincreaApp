// ページの文字の大きさ（src/webview/page/ezcraftSkin.ts の textScalePercent・textScaleJs）
import { JSDOM } from 'jsdom';

import { textScaleJs, textScalePercent } from '../webview/page/ezcraftSkin';

describe('textScalePercent: 端末の文字の大きさから、ページの文字の大きさを決める', () => {
  test('ふつうの大きさは 100%', () => {
    expect(textScalePercent(1)).toBe(100);
  });

  test('大きくする設定は映すが、欄からはみ出さないように 112% まで', () => {
    expect(textScalePercent(1.06)).toBe(106);
    expect(textScalePercent(1.12)).toBe(112);
    expect(textScalePercent(1.24)).toBe(112);
    expect(textScalePercent(3.1)).toBe(112);
  });

  test('小さくする設定は 85% まで。読めない値は 100%', () => {
    expect(textScalePercent(0.82)).toBe(85);
    expect(textScalePercent(Number.NaN)).toBe(100);
    expect(textScalePercent(0)).toBe(100);
  });
});

test('textScaleJs: 入れ直しても style は1つのまま、新しい大きさになる', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'outside-only' });
  dom.window.eval(textScaleJs(106, true));
  dom.window.eval(textScaleJs(112, true));
  const styles = dom.window.document.querySelectorAll('#myapp-text-scale');
  expect(styles).toHaveLength(1);
  expect(styles[0].textContent).toContain('-webkit-text-size-adjust:112% !important');
  // 文字のすぐ右に置いた部品をずらすための変数
  expect(dom.window.document.documentElement.style.getPropertyValue('--myapp-text-scale')).toBe('1.12');
  dom.window.close();
});

test('textScaleJs: Android（WebView の textZoom で大きくする）では CSS で文字を大きくせず、変数だけ伝える', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'outside-only' });
  dom.window.eval(textScaleJs(112, false));
  expect(dom.window.document.getElementById('myapp-text-scale')?.textContent).toBe('');
  expect(dom.window.document.documentElement.style.getPropertyValue('--myapp-text-scale')).toBe('1.12');
  dom.window.close();
});

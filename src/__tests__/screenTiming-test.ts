import { parseBridgeMessage } from '../webview/bridge';
import { describePagePerf, parsePagePerf } from '../webview/screenTiming';

const T = 1_796_000_000_000;
const span = (n: number, first: number, last: number, busy: number) => ({ n, first, last, busy });
const sample = {
  type: 'perf',
  start: T + 100,
  resp: T + 400,
  html: T + 450,
  dcl: T + 1200,
  load: T + 1300,
  form: T + 1800,
  now: T + 5000,
  res: { n: 52, cached: 50, fast: 48, med: 4, ms: 900, first: T + 460, end: T + 1100 },
  js: { n: 3, exec: 700, wait: 50, top: [{ n: 'js/RunApp.js', ms: 500 }, { n: 'js/Db.js', ms: 150 }] },
  qp: { planned: 18, served: 18, missed: 1 },
  init: span(0, 0, 0, 0),
  data: span(6, T + 1900, T + 3000, 1100),
  db: span(8, T + 1850, T + 3000, 1150),
  all: span(12, T + 1800, T + 3100, 1250),
};

describe('画面を開くまでの時間の内訳', () => {
  test('ページの知らせを読む', () => {
    const perf = parsePagePerf(sample);
    expect(perf?.data).toEqual(span(6, T + 1900, T + 3000, 1100));
    expect(perf?.res.cached).toBe(50);
    expect(parseBridgeMessage(JSON.stringify(sample))?.type).toBe('perf');
  });

  test('数でないもの・欠けたものは受け付けない', () => {
    expect(parsePagePerf({ ...sample, dcl: '1200' })).toBeNull();
    expect(parsePagePerf({ ...sample, data: { n: 1 } })).toBeNull();
    expect(parsePagePerf({ ...sample, res: null })).toBeNull();
    expect(parsePagePerf({ ...sample, js: { ...sample.js, top: [{ n: 1, ms: 2 }] } })).toBeNull();
    expect(parsePagePerf({ ...sample, load: -1 })).toBeNull();
    expect(parseBridgeMessage(JSON.stringify({ ...sample, form: Infinity }))).toBeNull();
  });

  test('画面を置いた時からの秒で書く', () => {
    const perf = parsePagePerf(sample);
    if (!perf) throw new Error('読めなかった');
    const text = describePagePerf(perf, { mountAt: T, loadStartAt: T + 80, readyAt: T + 3400 }, '勤務表');
    expect(text).toContain('勤務表: 整うまで 3.40秒');
    expect(text).toContain('DOMContentLoaded +1.20');
    expect(text).toContain('getData 6回 待ち1.10秒（+1.90〜+3.00）');
    expect(text).toContain('画面の定義 0回（アプリの控えで答えた）');
    expect(text).toContain('JS の実行 3本 合計0.70秒（届くのを待った 0.05秒）重い順: js/RunApp.js 500ms, js/Db.js 150ms');
    expect(text).toContain('問い合わせの先読み 18本（それで答えた 18回・先読みなし 1回）');
    expect(text).toContain('JS・CSS 52本（HTTP の控え 50本・30ms 未満 48本・1本のまん中 4ms）+0.46〜+1.10');
  });
});

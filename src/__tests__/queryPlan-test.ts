// 画面を開いたときの DB の問い合わせの先読み（src/webview/page/queryPlan.ts）と、SQL の並びの覚え書き（src/webview/queryPlanCache.ts）。
// スクリプトは jsdom の中で、偽の EZCraft の Db.getData を相手に動かす。
import { JSDOM } from 'jsdom';

import { parseBridgeMessage } from '../webview/bridge';
import { queryPlanJs } from '../webview/page/queryPlan';
import { forgetQueryPlans, recallQueryPlan, rememberQueryPlan } from '../webview/queryPlanCache';

const A = 'SELECT * FROM TMS_DeptSwitch WHERE id = 1';
const B = "select * from s_holiday where holiday_dt = '2026/12/08'";
const C = 'select version from APP_VERSION';

type Reply = { done: (fn: (v: unknown) => void) => Reply; resolve: (v: unknown) => void };
function deferred(): Reply {
  const callbacks: ((v: unknown) => void)[] = [];
  let value: { v: unknown } | null = null;
  const reply: Reply = {
    done(fn) {
      if (value) fn(value.v);
      else callbacks.push(fn);
      return reply;
    },
    resolve(v) {
      value = { v };
      callbacks.forEach((fn) => fn(v));
    },
  };
  return reply;
}

/** ページを用意して、スクリプトを入れ、ページの JS が動き終えたところ（DOMContentLoaded）まで進める */
function page(plan: string[] | null) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://example.test/runapp/L_Tims/frmLTiMSTop/', runScripts: 'outside-only' });
  const w = dom.window as unknown as Window & typeof globalThis & Record<string, unknown>;
  const posted: unknown[] = [];
  w.ReactNativeWebView = { postMessage: (s: string) => posted.push(parseBridgeMessage(s)) };
  const asked: { sql: string; async: boolean; reply: Reply }[] = [];
  const Db = {
    getData(sql: string, async?: boolean) {
      const reply = deferred();
      asked.push({ sql, async: async !== false, reply });
      return async === false ? { sync: sql } : reply;
    },
  };
  w.FALCON = { apps: { procedure: { Db } } };
  (w as unknown as { eval: (code: string) => unknown }).eval(queryPlanJs(plan));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  const stats = () => w.__myappQueryPlan as { planned: number; served: number; missed: number };
  return { w, Db, asked, posted, stats };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => forgetQueryPlans());

test('並びがなければ、ふつうに問い合わせ、出した SELECT の並びをアプリに知らせる（同期で出たものを前に置く）', async () => {
  const { Db, asked, posted } = page(null);
  Db.getData(A);
  Db.getData(B, false);
  Db.getData('update t set a = 1');
  expect(asked.map((a) => a.sql)).toEqual([A, B, 'update t set a = 1']);
  await wait(450);
  expect(posted).toEqual([{ type: 'queryPlan', sqls: [B, A] }]);
});

test('並びがあれば、最初の問い合わせで残りをまとめて出し、そのあとの問い合わせには、その返事で答える', () => {
  const { Db, asked, stats } = page([A, B, C, B]);
  const first = Db.getData(A);
  // 最初の1本はページのぶん。残りの3本（同じ SQL の2回目も）を同時に出す
  expect(asked.map((a) => [a.sql, a.async])).toEqual([
    [A, true],
    [B, true],
    [C, true],
    [B, true],
  ]);
  expect(first).toBe(asked[0].reply);
  // 非同期の問い合わせには、先に出した問い合わせそのもの（返事はまだでもよい）を渡す
  expect(Db.getData(C)).toBe(asked[2].reply);
  // 同期の問い合わせには、返事が届いていれば、その場で返事を渡す
  asked[1].reply.resolve({ data: ['b'] });
  expect(Db.getData(B, false)).toEqual({ data: ['b'] });
  // 同じ SQL の2本目は、返事がまだなので、ふつうに問い合わせる
  expect(Db.getData(B, false)).toEqual({ sync: B });
  expect(asked).toHaveLength(5);
  expect(stats()).toEqual({ planned: 3, served: 2, missed: 2 });
});

test('最初の問い合わせが同期なら、返事を待つあいだに進むよう、残りを先に出す', () => {
  const { Db, asked } = page([A, B]);
  expect(Db.getData(A, false)).toEqual({ sync: A });
  expect(asked.map((a) => [a.sql, a.async])).toEqual([
    [B, true],
    [A, false],
  ]);
});

test('並びと違う SQL は、ふつうに問い合わせる。SELECT でない文は先に出さない', () => {
  const { Db, asked } = page([A, 'delete from t', B]);
  Db.getData(A);
  expect(asked.map((a) => a.sql)).toEqual([A, B]);
  Db.getData('select * from other');
  expect(asked.map((a) => a.sql)).toEqual([A, B, 'select * from other']);
});

test('書き込みの通信が始まったら、まだ使っていない先読みは捨てる', () => {
  const { w, Db, asked } = page([A, B]);
  Db.getData(A);
  asked[1].reply.resolve({ data: ['old'] });
  const xhr = new w.XMLHttpRequest();
  xhr.open('POST', '/procedure/BigData/update/');
  expect(Db.getData(B, false)).toEqual({ sync: B });
});

test('読み出し・画面の定義・参照モードの通信では、先読みを捨てない', () => {
  const { w, Db, asked } = page([A, B]);
  Db.getData(A);
  asked[1].reply.resolve({ data: ['b'] });
  ['/procedure/BigData/getData/', '/RunApp/initApp/?appid=x', '/user/getRefMode/'].forEach((url) => new w.XMLHttpRequest().open('POST', url));
  expect(Db.getData(B, false)).toEqual({ data: ['b'] });
});

test('知らせ: SELECT だけを、数と長さを切って受け取る', () => {
  expect(parseBridgeMessage(JSON.stringify({ type: 'queryPlan', sqls: [A, 'drop table t', 3, B] }))).toEqual({ type: 'queryPlan', sqls: [A, B] });
  expect(parseBridgeMessage(JSON.stringify({ type: 'queryPlan', sqls: ['drop table t'] }))).toBeNull();
  expect(parseBridgeMessage(JSON.stringify({ type: 'queryPlan', sqls: [`select ${'x'.repeat(5000)}`] }))).toBeNull();
  const many = Array.from({ length: 50 }, (_, i) => `select ${i}`);
  const parsed = parseBridgeMessage(JSON.stringify({ type: 'queryPlan', sqls: many }));
  expect(parsed?.type === 'queryPlan' && parsed.sqls).toHaveLength(40);
});

test('覚え書き: 画面ごとに置き換える・12 時間で捨てる・ログイン（ログアウト）で捨てる', () => {
  rememberQueryPlan('tims', [A, B], 0);
  rememberQueryPlan('tims', [C], 0);
  expect(recallQueryPlan('tims', 1)).toEqual([C]);
  expect(recallQueryPlan('other', 1)).toBeNull();
  expect(recallQueryPlan('tims', 13 * 3600_000)).toBeNull();
  rememberQueryPlan('tims', [A], 0);
  forgetQueryPlans();
  expect(recallQueryPlan('tims', 1)).toBeNull();
});

test('覚え書き: 20 画面を超えたら、古いものから捨てる', () => {
  for (let i = 0; i < 22; i++) rememberQueryPlan(`s${i}`, [A], i);
  expect(recallQueryPlan('s0', 100)).toBeNull();
  expect(recallQueryPlan('s1', 100)).toBeNull();
  expect(recallQueryPlan('s21', 100)).toEqual([A]);
});

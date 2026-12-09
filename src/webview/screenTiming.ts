// 開発中だけ: 画面を開くまでの時間の内訳（ページが PERF_REPORT_JS で知らせる。src/webview/page/bridgeJs.ts）。
// EZCraft の DB をアプリから直に読めば、どれだけ速くなるかを見積もるために、Metro のログに1行で出す。
// 時刻はどれも端末の時計のミリ秒（ページの Date.now() とアプリの Date.now() は同じ物差し）。
import { clockOf } from '../core/clock';

/** 通信の1種類ぶん: 数・最初に始めた時刻・最後に終わった時刻・重なりを除いた待ちの合計（ミリ秒） */
export type NetSpan = { n: number; first: number; last: number; busy: number };

export type PagePerf = {
  /** ページの読み込みを始めた時刻 */
  start: number;
  /** HTML の返事が届き始めた・届き終えた時刻 */
  resp: number;
  html: number;
  dcl: number;
  load: number;
  /** EZCraft の画面の枠（.form-content）が初めて出た時刻（出なければ 0） */
  form: number;
  /** 知らせを作った時刻 */
  now: number;
  /**
   * ページが読む JS と CSS: 数・HTTP の控えから来た数（送受信 0 バイト）・30 ミリ秒かからなかった数・
   * 1本の時間のまん中・時間の合計（並んで読むので、足すと長くなる）・最初に頼んだ時刻・最後に届いた時刻
   */
  res: { n: number; cached: number; fast: number; med: number; ms: number; first: number; end: number };
  /**
   * JS の実行: 動き終えた数・実行の合計・届くのを待った合計・重い順の数本（名前は末尾の 2 段だけ）。
   * 1本の実行は、前の JS が動き終えた時刻か、自分が届いた時刻の遅い方から、動き終えた時刻まで
   */
  js: { n: number; exec: number; wait: number; top: { n: string; ms: number }[] };
  /** 問い合わせの先読み（page/queryPlan.ts）: 先に出した数・それで答えた数・先読みなしで問い合わせた数 */
  qp: { planned: number; served: number; missed: number };
  /** 画面の定義（/RunApp/initApp/）・getData・DB の通信すべて・通信すべて */
  init: NetSpan;
  data: NetSpan;
  db: NetSpan;
  all: NetSpan;
};

/** アプリの側で覚えた時刻: 画面を置いた・WebView が読み込みを始めた・ページが整った（ready） */
export type PerfMarks = { mountAt: number; loadStartAt: number; readyAt: number };

const MAX_TIME = 10_000_000_000_000; // 西暦 2286 年まで（ミリ秒）

function time(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < MAX_TIME ? Math.round(value) : null;
}

function span(value: unknown): NetSpan | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const n = time(v.n);
  const first = time(v.first);
  const last = time(v.last);
  const busy = time(v.busy);
  return n === null || first === null || last === null || busy === null ? null : { n, first, last, busy };
}

function scripts(value: unknown): PagePerf['js'] | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const n = time(v.n);
  const exec = time(v.exec);
  const wait = time(v.wait);
  if (n === null || exec === null || wait === null || !Array.isArray(v.top)) return null;
  const top: PagePerf['js']['top'] = [];
  for (const item of v.top.slice(0, 8)) {
    const name = typeof item === 'object' && item !== null ? (item as Record<string, unknown>).n : null;
    const ms = typeof item === 'object' && item !== null ? time((item as Record<string, unknown>).ms) : null;
    if (typeof name !== 'string' || ms === null) return null;
    top.push({ n: name.slice(0, 60), ms });
  }
  return { n, exec, wait, top };
}

/** ページから来た知らせを読む。形が違えば null */
export function parsePagePerf(message: Record<string, unknown>): PagePerf | null {
  const r = typeof message.res === 'object' && message.res !== null ? (message.res as Record<string, unknown>) : null;
  const res = r && { n: time(r.n), cached: time(r.cached), fast: time(r.fast), med: time(r.med), ms: time(r.ms), first: time(r.first), end: time(r.end) };
  const nums = { start: time(message.start), resp: time(message.resp), html: time(message.html), dcl: time(message.dcl), load: time(message.load), form: time(message.form), now: time(message.now) };
  const js = scripts(message.js);
  const q = typeof message.qp === 'object' && message.qp !== null ? (message.qp as Record<string, unknown>) : {};
  const qp = { planned: time(q.planned), served: time(q.served), missed: time(q.missed) };
  const spans = { init: span(message.init), data: span(message.data), db: span(message.db), all: span(message.all) };
  if (!res || Object.values(res).some((v) => v === null) || !js) return null;
  if (qp.planned === null || qp.served === null || qp.missed === null) return null;
  if (Object.values(nums).some((v) => v === null) || Object.values(spans).some((v) => v === null)) return null;
  return {
    ...(nums as Record<keyof typeof nums, number>),
    res: res as PagePerf['res'],
    js,
    qp: qp as PagePerf['qp'],
    ...(spans as Record<keyof typeof spans, NetSpan>),
  };
}

const sec = (ms: number) => `${(ms / 1000).toFixed(2)}秒`;

/** Metro のログに出す文（何行か）。時刻は、画面を置いた時からの秒 */
export function describePagePerf(perf: PagePerf, marks: PerfMarks, screen: string): string {
  const t0 = marks.mountAt;
  const rel = (at: number) => (at > 0 ? `+${((at - t0) / 1000).toFixed(2)}` : '—');
  const total = marks.readyAt - t0;
  const net = (label: string, s: NetSpan) =>
    s.n === 0 ? `${label} 0回` : `${label} ${s.n}回 待ち${sec(s.busy)}（${rel(s.first)}〜${rel(s.last)}）`;
  return [
    `[計測] ${clockOf(t0)} ${screen}: 整うまで ${sec(total)}`,
    `  読み込み開始 ${rel(marks.loadStartAt)} / ページ開始 ${rel(perf.start)} / HTML 届き始め ${rel(perf.resp)}・届き終え ${rel(perf.html)} / DOMContentLoaded ${rel(perf.dcl)} / load ${rel(perf.load)} / 画面の枠 ${rel(perf.form)} / 整った ${rel(marks.readyAt)}`,
    `  JS・CSS ${perf.res.n}本（HTTP の控え ${perf.res.cached}本・30ms 未満 ${perf.res.fast}本・1本のまん中 ${perf.res.med}ms）${rel(perf.res.first)}〜${rel(perf.res.end)}`,
    `  JS の実行 ${perf.js.n}本 合計${sec(perf.js.exec)}（届くのを待った ${sec(perf.js.wait)}）重い順: ${perf.js.top.map((t) => `${t.n} ${t.ms}ms`).join(', ') || '—'}`,
    `  問い合わせの先読み ${perf.qp.planned}本（それで答えた ${perf.qp.served}回・先読みなし ${perf.qp.missed}回）`,
    `  ${net('画面の定義', perf.init)}${perf.init.n === 0 ? '（アプリの控えで答えた）' : ''}`,
    `  ${net('getData', perf.data)} / ${net('DB の通信すべて', perf.db)} / ${net('通信すべて', perf.all)}`,
  ].join('\n');
}

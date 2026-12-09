// EZCraft の画面の「定義」（initApp）の控え。画面を開くたびに、同じものを読み直して待たないようにする。
//
// EZCraft の画面は、開くたびに /RunApp/initApp/ から、その画面の定義とプログラム（JavaScript。1MB ほど）を読む。
// 中身は画面ごとに決まっていて、同じログインのあいだは何度読んでも同じ（画面のデータは入っていない。このあと getData で読む）。
// ただし、ログインした人の記録（最後にログインした時刻など）も入っているので、ログインし直すと少し変わる。
// そのため、ログイン・ログアウトのたびに控えを捨てる（forgetInitAppTexts / forgetAllInitApps）。
// そこで:
//   - 一度読んだら、ここに控える。次にその画面を開くときは、ページの読み込みの要求に控えで答える（src/webview/page/initApp.ts）
//   - よく使う画面は、マイアプリを見ているあいだに裏で読んでおく（prefetchInitApps）。アプリを開いて最初の1回も待たない
//
// 控えはメモリの中だけ（端末には保存しない。アプリを閉じれば消える）。EZCraft の画面が作り直されたときに
// 古いものを使い続けないよう、30 分で捨てる。
// 裏で読む画面の覚え書き（アプリの名前・画面の名前・画面の ID だけ。中身は入れない）は端末に保存する。ログアウトで消す。
import AsyncStorage from '@react-native-async-storage/async-storage';

import { fetchInitApp } from '../api/ezcraft/initApp';
import { runappOf } from './origin';
import { forgetQueryPlans } from './queryPlanCache';
import { forgetRefModes } from './refModeCache';

const MAX_AGE_MS = 30 * 60 * 1000; // 30 分
const RECENT_KEY = 'initApp.recent';
const RECENT_MAX = 6; // 覚えておく画面の数
const PREFETCH_MAX = 4; // 裏で読む画面の数（新しく使った順）

/** どの画面の定義か */
export type InitAppForm = { app: string; form: string };
/** 画面の定義を読むのに要るもの（id はページに書かれている画面の ID） */
type RecentForm = InitAppForm & { id: string; usedAt: number };

// id は、ページが読む画面の定義の ID（EZCraft で画面を出し直すと変わる）。控えは、同じ ID の要求にだけ使う
const store = new Map<string, { id: string; text: string; savedAt: number }>();
const keyOf = ({ app, form }: InitAppForm) => `${app}/${form}`;
/** 控えておく画面の数。1つ 1MB ほど（メモリでは 1〜2MB）なので、増やしすぎない（よく使う画面が残れば足りる） */
const MAX_TEXTS = 6;

/** 控えに入れる。古いもの（30 分）は捨て、数を超えたら長く使っていないものから捨てる */
function put(key: string, entry: { id: string; text: string; savedAt: number }): void {
  store.delete(key); // 入れ直して、新しく使ったものとして後ろに並べる
  store.set(key, entry);
  for (const [k, e] of store) if (entry.savedAt - e.savedAt > MAX_AGE_MS) store.delete(k);
  while (store.size > MAX_TEXTS) store.delete(store.keys().next().value as string);
}

/** /runapp/<アプリ>/<画面>/ の URL から、どの画面かを取り出す（runapp でない・読めない URL は null。src/webview/origin.ts） */
export function initAppFormOfUrl(url: string): InitAppForm | null {
  return runappOf(url);
}

/** EZCraft の画面の定義らしいか（ログイン画面やエラーのページを控えないため） */
function looksLikeInitApp(text: string): boolean {
  return text.length > 1000 && /^\s*\/\*\s*<!\[CDATA\[/.test(text);
}

/** 控えがあれば、その ID と中身（古いものは捨てて null） */
export function recallInitApp(form: InitAppForm): { id: string; text: string } | null {
  const entry = store.get(keyOf(form));
  if (!entry) return null;
  if (Date.now() - entry.savedAt > MAX_AGE_MS) {
    store.delete(keyOf(form));
    return null;
  }
  return { id: entry.id, text: entry.text };
}

/** ページが読んだ画面の定義を控え、次から裏で読む画面として覚えておく */
export function rememberInitApp(form: InitAppForm, id: string, text: string): void {
  if (!looksLikeInitApp(text)) return;
  put(keyOf(form), { id, text, savedAt: Date.now() });
  noteRecent({ ...form, id, usedAt: Date.now() });
}

/** ログインしたとき: 控えの中身を捨てる（前のログインの記録が入っているため）。裏で読む画面の覚え書きは残す */
export function forgetInitAppTexts(): void {
  store.clear();
  forgetRefModes(); // 参照モードの返事の控えも、ログインした人のもの（src/webview/refModeCache.ts）
  forgetQueryPlans(); // 画面を開いたときの SQL の並びも（src/webview/queryPlanCache.ts）
}

/** ログアウトしたとき: 控えも覚え書きも捨てる */
export function forgetAllInitApps(): void {
  store.clear();
  forgetRefModes();
  forgetQueryPlans();
  AsyncStorage.removeItem(RECENT_KEY).catch(() => {});
}

async function readRecent(): Promise<RecentForm[]> {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (f): f is RecentForm =>
        f && typeof f.app === 'string' && typeof f.form === 'string' && typeof f.id === 'string' && typeof f.usedAt === 'number',
    );
  } catch {
    return [];
  }
}

function noteRecent(entry: RecentForm): void {
  readRecent()
    .then((list) => {
      const rest = list.filter((f) => keyOf(f) !== keyOf(entry));
      return AsyncStorage.setItem(RECENT_KEY, JSON.stringify([entry, ...rest].slice(0, RECENT_MAX)));
    })
    .catch(() => {});
}

/**
 * 裏で読めなかった画面を、覚え書きから外す（同じ ID のものだけ）。覚えていた ID が古い（EZCraft で画面を出し直した）と、
 * サーバーは何度聞いても 500 を返す。外さないと、マイアプリを開くたびに読みに行き、500 を受け取り続けた（2026-12-09）。
 * その画面をまた開けば、ページが新しい ID で覚え直す（rememberInitApp）
 */
async function dropRecent(form: RecentForm): Promise<void> {
  try {
    const list = await readRecent();
    const rest = list.filter((f) => !(keyOf(f) === keyOf(form) && f.id === form.id));
    if (rest.length !== list.length) await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(rest));
  } catch {
    // 外せなくても、次にまた試すだけ
  }
}

let running: { promise: Promise<void>; controller: AbortController } | null = null;

/**
 * よく使う画面の定義を、裏で1つずつ読んでおく（まだ控えがないものだけ）。
 * 失敗しても何もしない（そのときは、ページがふつうに読む）。
 * 1つ読めなくても（EZCraft で画面を出し直して、覚えていた ID が古くなったときなど。サーバーは 500 を返す）、次の画面は読む。
 * 読めなかった画面は覚え書きから外す（dropRecent）。
 * ログインが切れていた・通信できない・止めた（stopPrefetchInitApps）ときは、そこでやめる
 */
export function prefetchInitApps(): Promise<void> {
  if (running) return running.promise;
  const controller = new AbortController();
  const promise = (async () => {
    const list = (await readRecent()).sort((a, b) => b.usedAt - a.usedAt).slice(0, PREFETCH_MAX);
    for (const f of list) {
      if (controller.signal.aborted) return;
      if (recallInitApp(f)?.id === f.id) continue;
      try {
        const reply = await fetchInitApp(f, controller.signal);
        if (reply.status === 'login') return; // ログインが切れている。続けても同じなのでやめる
        if (reply.status === 'error') {
          await dropRecent(f); // この画面は読めなかった。次からは読みに行かない。次の画面へ
          continue;
        }
        if (controller.signal.aborted) return;
        if (looksLikeInitApp(reply.text)) put(keyOf(f), { id: f.id, text: reply.text, savedAt: Date.now() });
      } catch {
        return; // 通信できない・止めた。次の機会に
      }
    }
  })().finally(() => {
    if (running?.promise === promise) running = null;
  });
  running = { promise, controller };
  return promise;
}

/** 裏で読むのをやめる（マイアプリから離れたとき。開いた画面が自分で読む定義と、通信を取り合わないように） */
export function stopPrefetchInitApps(): void {
  running?.controller.abort();
  running = null;
}

// 画面ごとの「開いたときに出る SQL の並び」の覚え書き。ページの中で先読みするのは src/webview/page/queryPlan.ts。
//
// 覚えるのは SQL の文だけで、返事（データ）は覚えない。次にその画面を開いたとき、ページが並びをまとめて同時に
// 問い合わせ、そのつどサーバーから読んだ返事を使う。並びが古くても（日が変わって SQL が変わったなど）、
// 外れた SQL の返事が使われないだけで、ページはふつうに問い合わせる。
//
// 画面は、開いた URL と、開いた元が渡した引数の組で分ける（勤怠実績登録なら、日ごとに別の並び）。
// SQL には、ログインした人の社員番号などが入るので、覚え書きはメモリの中だけ（端末には保存しない）に置き、
// ログイン・ログアウトで捨てる（src/webview/initAppCache.ts の forgetInitAppTexts・forgetAllInitApps から呼ぶ）。
import { PLAN_MAX, SQL_MAX } from './page/queryPlan';

/** 覚えておく長さ。日付の入った SQL は日が変わると外れるので、長く持っても得はない */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** 覚えておく画面の数 */
const MAX_SCREENS = 20;

const store = new Map<string, { sqls: string[]; savedAt: number }>();

/** 画面 screen を開いたときに、ページが出した SQL の並びを覚える（前の並びは置き換える） */
export function rememberQueryPlan(screen: string, sqls: string[], now: number = Date.now()): void {
  const list = sqls.filter((sql) => sql.length <= SQL_MAX).slice(0, PLAN_MAX);
  store.delete(screen);
  if (!screen || list.length === 0) return;
  store.set(screen, { sqls: list, savedAt: now });
  while (store.size > MAX_SCREENS) store.delete(store.keys().next().value as string);
}

/** 画面 screen の並び（なければ・古ければ null） */
export function recallQueryPlan(screen: string, now: number = Date.now()): string[] | null {
  const entry = store.get(screen);
  if (!entry) return null;
  if (now - entry.savedAt > MAX_AGE_MS) {
    store.delete(screen);
    return null;
  }
  return entry.sqls;
}

/** ログイン・ログアウトのとき: すべて捨てる（ほかの人の SQL を出さないように） */
export function forgetQueryPlans(): void {
  store.clear();
}

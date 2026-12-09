// EZCraft のサーバーだけの決まり（ログイン画面への戻され方と、なりすまし防止の合言葉）。
// 通信そのもの（待ちすぎ・つながらないの扱い）は、どの相手にも使う src/server/http.ts。
import { pathOf } from '../http';

/** リダイレクトをたどった結果、ログイン画面に着いたか（ログインが切れていると、EZCraft はログイン画面へ戻す） */
export function landedOnLogin(res: { url: string }): boolean {
  return pathOf(res.url).startsWith('/login');
}

// ---- なりすまし防止の合言葉（CSRF トークン） ----
// Web 版は、/main/ のページの <html _t="..."> の値を、書き込み・一覧の問い合わせのヘッダーに付ける。
// 値はログインのあいだ同じなので、/main/ を読んだついでに覚えておき、問い合わせのたびに /main/ を読み直さない
// （起動の確かめ・ログインの最後の段で /main/ を読んでいる）。ログイン・ログアウトで忘れる。
let csrfToken: string | null = null;

/** /main/ のページの HTML から、合言葉を読む（なければ null） */
export function csrfOf(html: string): string | null {
  return html.match(/<html[^>]*\s_t="([^"]+)"/)?.[1] ?? null;
}

/** /main/ を読んだときに、合言葉（と、内部の口の暗号の種）を覚えておく */
export function rememberCsrf(html: string): void {
  const token = csrfOf(html);
  if (token) csrfToken = token;
  const seed = pageSeedOf(html);
  if (seed) pageSeed = seed;
}

/** 覚えている合言葉（なければ null） */
export function recallCsrf(): string | null {
  return csrfToken;
}

/** 合言葉と暗号の種を忘れる（ログイン・ログアウトしたとき。使って断られたとき） */
export function forgetCsrf(): void {
  csrfToken = null;
  pageSeed = null;
}

// ---- 内部の口（/procedure/BigData/...）に送る中身の、暗号の種 ----
// ページは、<html envlabel="..." _ver="..."> の2つの値から暗号の合言葉を作る（src/server/ezcraft/session/passphrase.ts）。
// 値は人によらず同じで、秘密ではない（ページを開けばだれでも読める）。合言葉と同じく、/main/ を読んだついでに覚える。
export type PageSeed = { envlabel: string; version: string };

let pageSeed: PageSeed | null = null;

/** /main/ のページの HTML から、暗号の種を読む（どちらかがなければ null） */
export function pageSeedOf(html: string): PageSeed | null {
  const tag = html.match(/<html\b[^>]*>/)?.[0];
  if (!tag) return null;
  const envlabel = tag.match(/\senvlabel="([^"]*)"/)?.[1];
  const version = tag.match(/\s_ver="([^"]*)"/)?.[1];
  if (!envlabel || !version) return null;
  return { envlabel: decodeEntities(envlabel), version: decodeEntities(version) };
}

/** 覚えている暗号の種（なければ null） */
export function recallPageSeed(): PageSeed | null {
  return pageSeed;
}

/** 属性の値の文字参照を戻す（ページの JS は、ブラウザーが戻した値を使うので、同じにする） */
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos);/gi, (whole, name: string) => {
    const lower = name.toLowerCase();
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[lower] ?? whole;
  });
}

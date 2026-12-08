// ログインのセッションで、EZCraft の内部の口（ページが使うのと同じ /procedure/BigData/...）を、アプリから直に呼ぶ。
// WebView は使わない。権限は Web 版と同じ（サーバーがログインの人として扱う）。
//
// 読み取り（getData）の頼み方は、ページ（Db.js と Ajax.js）と同じ:
//   POST /procedure/BigData/getData/   application/x-www-form-urlencoded
//     transId=0                       （トランザクションの外）
//     base64[target]=kei              （サーバーが、どの欄を戻せばよいかを知る）
//     base64[stringify]=false
//     authAccess=00                   （実行画面のしるし。下の RUN_SCREEN_ACCESS）
//     kei=<SQL を pack.ts で包んだもの>
//   ヘッダー: X-CSRF-Token（/main/ の <html _t>）、X-Requested-With: XMLHttpRequest。ログインの cookie を付ける。
//   Referer: その読み取りをするアプリの実行画面（/runapp/<アプリ>/<画面>/）。サーバーは、どの実行画面からの要求かを Referer で見て、
//   ないと 500 を返す（2026-12-08 に実行画面の中で確かめた）。使う人が開ける画面と同じ所を言うだけで、権限はサーバーが決める。
//
// 返事は JSON { status, meta, data }。失敗は status "error" と error.errMsg。meta.hasNext は、サーバーの上限で切られたしるし。
// ログに SQL・データ・合言葉は出さない（開発中だけ、件数と時間を出す）。
import { SERVER_URL } from '../../../core/config';
import { ezcraftCipher, type EzcraftCipher } from '../../../platform/ezcraftCipher';
import { serverFetch, SessionExpiredError, textWithin } from '../../http';
import { forgetCsrf, landedOnLogin, recallCsrf, recallPageSeed, rememberCsrf, type PageSeed } from '../server';
import { pack } from './pack';
import { passphraseFor } from './passphrase';
import type { Sql } from './sql';

/** サーバーが「できない」と返した（SQL の誤り・権限がない など）。detail はサーバーの文（画面にもログにも出さない） */
export class ServerError extends Error {
  constructor(readonly detail = '') {
    super('サーバーで読み込めませんでした。少し待ってから、もう一度お試しください。');
  }
}

/** 返事が思った形でなかった（サーバーの作りが変わった など） */
export class ShapeError extends Error {
  constructor() {
    super('サーバーの返事を読めませんでした。アプリを新しくしてから、もう一度お試しください。');
  }
}

/** この端末のアプリに、暗号の部品が入っていない（Expo Go・部品を入れる前の開発ビルド） */
export class CipherUnavailableError extends Error {
  constructor() {
    super('このアプリでは、サーバーから直に読み込めません。アプリを新しくしてください。');
  }
}

export type Row = Record<string, unknown>;

export type GetDataResult = {
  rows: Row[];
  /** サーバーの上限で切られた（全部は読めていない） */
  truncated: boolean;
};

type Page = { csrf: string; seed: PageSeed; fresh: boolean };

/** 読み取りをする実行画面（アプリと画面の ID）。src/api/ezcraft/screens.ts に置く */
export type RunScreen = { readonly app: string; readonly form: string };

/**
 * 実行画面（/runapp/）のページが、内部の口に必ず付ける authAccess。人や画面で変わる値ではなく、EZCraft の決まった定数
 * （/js/view/Runapp.js が FALCON.cmn.constant.AUTH_ACCESS.ALL_ROLE を入れる。/js/cmn/module/constant.js で "00"）。
 * ページと同じに付ける。別の値（開発者の画面のもの）は使わない
 */
const RUN_SCREEN_ACCESS = '00';

/** SQL を一つ、実行画面 screen の読み取りとして読む。ログインが切れていたら SessionExpiredError */
export async function getData(query: Sql, options: { screen: RunScreen; signal?: AbortSignal }): Promise<GetDataResult> {
  const cipher = ezcraftCipher;
  if (!cipher) throw new CipherUnavailableError();
  const at = Date.now();

  let page = await currentPage(options.signal);
  let res = await post(query, options.screen, page, cipher, options.signal);
  // 覚えていた合言葉が古い（サーバーがログインし直した など）と、断られる。/main/ を読み直して、一度だけやり直す
  if (res.status === 403 && !page.fresh) {
    forgetCsrf();
    page = await currentPage(options.signal);
    res = await post(query, options.screen, page, cipher, options.signal);
  }
  if (landedOnLogin(res) || res.status === 401) throw new SessionExpiredError();
  if (!res.ok) throw new ServerError(`HTTP ${res.status} ${errorLineOf(await textWithin(res).catch(() => ''))}`.trim());

  const result = parse(await textWithin(res));
  if (__DEV__) console.log(`[内部の口] 読み取り ${result.rows.length}件${result.truncated ? '（上限で切られた）' : ''} ${((Date.now() - at) / 1000).toFixed(2)}秒`);
  return result;
}

async function post(query: Sql, screen: RunScreen, page: Page, cipher: EzcraftCipher, signal?: AbortSignal) {
  const passphrase = await passphraseFor(page.seed, cipher);
  const kei = await pack(query.text, cipher, passphrase);
  return serverFetch(`${SERVER_URL}/procedure/BigData/getData/`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-Token': page.csrf,
      Accept: 'application/json',
      Referer: runScreenUrl(screen),
    },
    body: formBody([
      ['transId', '0'],
      ['base64[target]', 'kei'],
      ['base64[stringify]', 'false'],
      ['authAccess', RUN_SCREEN_ACCESS],
      ['kei', kei],
    ]),
    signal,
  });
}

/** 実行画面の URL（ページの location と同じ形。ID は英数字と _ だけなので、そのまま入れる） */
export function runScreenUrl(screen: RunScreen): string {
  if (!/^\w+$/.test(screen.app) || !/^\w+$/.test(screen.form)) throw new Error('実行画面の ID が正しくありません');
  return `${SERVER_URL}/runapp/${screen.app}/${screen.form}/`;
}

/** 覚えている合言葉と暗号の種。なければ /main/ を読んで覚える */
async function currentPage(signal?: AbortSignal): Promise<Page> {
  const csrf = recallCsrf();
  const seed = recallPageSeed();
  if (csrf && seed) return { csrf, seed, fresh: false };

  const res = await serverFetch(`${SERVER_URL}/main/`, { credentials: 'include', signal });
  if (landedOnLogin(res) || res.status === 401) throw new SessionExpiredError();
  if (!res.ok) throw new ServerError(`HTTP ${res.status}`);
  rememberCsrf(await textWithin(res));
  const freshCsrf = recallCsrf();
  const freshSeed = recallPageSeed();
  if (!freshCsrf || !freshSeed) throw new ShapeError();
  return { csrf: freshCsrf, seed: freshSeed, fresh: true };
}

/** jQuery の $.param と同じ形（%20 は + にしない。サーバーはどちらも読める） */
function formBody(fields: readonly (readonly [string, string])[]): string {
  return fields.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
}

function parse(text: string): GetDataResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ShapeError();
  }
  if (!isObject(json)) throw new ShapeError();
  if (json.status === 'error') {
    const error = isObject(json.error) ? json.error : {};
    throw new ServerError(typeof error.errMsg === 'string' ? error.errMsg : '');
  }
  const { data, meta } = json;
  if (!Array.isArray(data) || !data.every(isObject)) throw new ShapeError();
  return { rows: data, truncated: isObject(meta) && Boolean(meta.hasNext) };
}

/** 失敗の返事の本文から、誤りの 1 行（ページの Ajax.js と同じく「Error:」から行の終わりまで）を取る。なければ空 */
function errorLineOf(text: string): string {
  const at = text.indexOf('Error:');
  if (at < 0) return text.replace(/\s+/g, ' ').trim().slice(0, 120);
  const line = text.slice(at).split(/\\n|\n/)[0];
  return line.slice(0, 200);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

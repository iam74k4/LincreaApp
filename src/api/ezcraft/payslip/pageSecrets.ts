// 明細と住民税のページの JS（画面の定義 /RunApp/initApp/）から、Blowfish の鍵と、閲覧パスワードの確かめ先を実行時に読む。
//
// 鍵と確かめ先の appid は、ページの JS に固定で書かれている（ページを開ける社員ならだれでも読める値）。
// アプリの repo・CI・配るアプリには入れない（2026-12-08 の決めごと。docs/native-architecture.md）。ログインのあとに、
// ページと同じ道（実行画面の HTML の画面の ID → 画面の定義）で読み、取り出した値だけを端末のキーチェーンに覚える。
// EZCraft の版（<html _ver>）が変わったら読み直す。取り出せなければ PageSecretsUnavailableError（画面は「いま使えません」）。
// 値はログ・画面に出さない。
import * as SecureStore from 'expo-secure-store';

import { SERVER_URL } from '../../../core/config';
import { serverFetch as fetch, SessionExpiredError, textWithin } from '../../http';
import { landedOnLogin, recallPageSeed } from '../server';
import { runScreenUrl, type RunScreen } from '../session/client';

/** 閲覧パスワードを確かめる口（ページの Req.getUrlData に渡す URL の前半と appid） */
export type PasswordCheck = { url: string; appid: string };

export type PageSecrets = { key: string; check: PasswordCheck | null };

/** ページの作りが変わって、鍵が取り出せない */
export class PageSecretsUnavailableError extends Error {
  constructor() {
    super('明細の画面の作りが変わったため、いまは開けません。管理者に問い合わせてください。');
  }
}

const STORE = { keychainService: 'myapp.payslipPage', keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const memory = new Map<string, PageSecrets>();
const keyOf = (screen: RunScreen) => `${screen.app}.${screen.form}`;

/** 鍵（と確かめ先）。覚えていれば、それを使う。withCheck なら、確かめ先も取り出せなければ失敗にする */
export async function pageSecrets(screen: RunScreen, withCheck: boolean, signal?: AbortSignal): Promise<PageSecrets> {
  const version = recallPageSeed()?.version ?? '';
  const name = keyOf(screen);
  const known = memory.get(name) ?? (await readStored(name, version));
  if (known && (!withCheck || known.check)) return known;
  const text = await fetchScreenScript(screen, signal);
  const found = secretsOf(text);
  if (!found || (withCheck && !found.check)) throw new PageSecretsUnavailableError();
  memory.set(name, found);
  if (version) await SecureStore.setItemAsync(name, JSON.stringify({ version, ...found }), STORE).catch(() => undefined);
  return found;
}

/** 覚えた値を忘れる（鍵が合わなかったとき・ログアウト） */
export async function forgetPageSecrets(screen?: RunScreen): Promise<void> {
  const names = screen ? [keyOf(screen)] : [...memory.keys()];
  for (const n of names) {
    memory.delete(n);
    await SecureStore.deleteItemAsync(n, STORE).catch(() => undefined);
  }
}

async function readStored(name: string, version: string): Promise<PageSecrets | null> {
  if (!version) return null;
  try {
    const raw = await SecureStore.getItemAsync(name, STORE);
    if (!raw) return null;
    const v = JSON.parse(raw) as { version?: unknown; key?: unknown; check?: { url?: unknown; appid?: unknown } | null };
    if (v.version !== version || typeof v.key !== 'string' || !v.key) return null;
    const check = v.check && typeof v.check.url === 'string' && typeof v.check.appid === 'string' ? { url: v.check.url, appid: v.check.appid } : null;
    const found = { key: v.key, check };
    memory.set(name, found);
    return found;
  } catch {
    return null;
  }
}

/** 画面の定義（ページの JS）を読む。ページと同じく、実行画面の HTML から画面の ID を取り、実行画面を Referer にして頼む */
async function fetchScreenScript(screen: RunScreen, signal?: AbortSignal): Promise<string> {
  const pageUrl = runScreenUrl(screen);
  const page = await fetch(pageUrl, { credentials: 'include', signal });
  if (landedOnLogin(page)) throw new SessionExpiredError();
  if (!page.ok) throw new PageSecretsUnavailableError();
  const id = (await textWithin(page)).match(/<input type="hidden" id="formId" value="([\w-]+)"/)?.[1];
  if (!id) throw new PageSecretsUnavailableError();
  const query = `appid=${encodeURIComponent(screen.app)}&formid=${encodeURIComponent(screen.form)}&id=${encodeURIComponent(id)}&_=${Date.now()}`;
  const res = await fetch(`${SERVER_URL}/RunApp/initApp/?${query}`, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: pageUrl, Accept: 'text/javascript, application/javascript, */*; q=0.01' },
    signal,
  });
  if (landedOnLogin(res)) throw new SessionExpiredError();
  if (!res.ok) throw new PageSecretsUnavailableError();
  return textWithin(res);
}

/** ページの JS から、鍵と確かめ先を取り出す（なければ null）。テストのために出す */
export function secretsOf(text: string): PageSecrets | null {
  // LP_common.blowfish / LPJZ_Common.blowfish の「function Blowfish() { var config = '…';」
  const key = text.match(/function Blowfish\(\)\s*\{\s*var config\s*=\s*'([^'\\]+)'/)?.[1];
  if (!key) return null;
  // 閲覧パスワードのダイアログと帳票の「var api_key = '…';」（何か所にもある。すべて同じ値のときだけ使う）
  const appids = new Set([...text.matchAll(/var api_key\s*=\s*'([^'\\]+)'/g)].map((m) => m[1]));
  const url = text.match(/url:\s*'(https:\/\/[\w.-]+(?::\d+)?\/[\w./-]+)\?appid='/)?.[1];
  const check = appids.size === 1 && url ? { url, appid: [...appids][0] } : null;
  return { key, check };
}

// 住民税の通知書（ページ L_Payslip_Juminzei の LPJZ_Main「通知書を取得する」）を読む。
//
// 通知書の行（LPJZ_Data）は、年度と暗号にした社員番号で引く（暗号は明細と同じ Blowfish。鍵は pageSecrets.ts が住民税のページから読む）。
// 行の LPJZ_Att は、ファイルそのものではなく、EZCraft の添付の置き場の道（途中に /ezBlob/ を含み、末尾が _N）。ページの添付の部品（tccAttachment の
// getAttData）と同じく、末尾の N を 0〜N に替えて読み、つなげた字を JSON（ファイル名・種類・base64 の一覧）として読む。
// 通知書・道・中身はログに出さない。
import { SERVER_URL } from '../../../core/config';
import type { TaxNoticeFile } from '../../../models/payslip';
import { serverFetch as fetch, SessionExpiredError, textWithin } from '../../http';
import { JUMINZEI_MAIN } from '../screens';
import { landedOnLogin } from '../serverRules';
import { getData, runScreenUrl, ServerError, ShapeError } from '../session/client';
import { sql } from '../session/sql';
import { PageBlowfish } from './blowfish';
import { pageSecrets } from './pageSecrets';

const screen = JUMINZEI_MAIN;

/** 住民税の年度（ページの LPJZ_Main_onInit: 6 月より前は前の年） */
export function taxNoticeYear(today: string): number {
  const year = Number(today.slice(0, 4));
  return Number(today.slice(5, 7)) < 6 ? year - 1 : year;
}

/** その年度の通知書のファイル。通知書の行がなければ null（ページの「該当年度の住民税通知は見つかりませんでした」） */
export async function fetchTaxNotice(empNo: string, year: number, options: { signal?: AbortSignal } = {}): Promise<TaxNoticeFile[] | null> {
  const { key } = await pageSecrets(screen, false, options.signal);
  const enc = new PageBlowfish(key).encrypt64(empNo);
  const { rows } = await getData(sql`select LPJZ_Att from LPJZ_Data where LPJZ_year = ${year} and emp_cd = ${enc}`, { screen, ...options });
  if (rows.length === 0) return null;
  const path = typeof rows[0].LPJZ_Att === 'string' ? rows[0].LPJZ_Att : '';
  return readBlobFiles(path, options.signal);
}

/** 添付の置き場を読む（ページの tccAttachment の getAttData と同じ） */
async function readBlobFiles(path: string, signal?: AbortSignal): Promise<TaxNoticeFile[]> {
  const m = path.match(/^(\/[\w./-]*\/ezBlob\/[\w./-]+_)(\d+)$/);
  if (!m || path.includes('..')) throw new ShapeError();
  const last = Number(m[2]);
  if (last > 50) throw new ShapeError();
  const parts = await Promise.all(
    Array.from({ length: last + 1 }, async (_, i) => {
      const res = await fetch(`${SERVER_URL}${m[1]}${i}`, {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: runScreenUrl(screen) },
        signal,
      });
      if (landedOnLogin(res) || res.status === 401) throw new SessionExpiredError();
      if (!res.ok) throw new ServerError(`HTTP ${res.status}`);
      return textWithin(res);
    }),
  );
  let items: unknown;
  try {
    items = JSON.parse(parts.join(''));
  } catch {
    throw new ShapeError();
  }
  if (!Array.isArray(items)) throw new ShapeError();
  return items.flatMap((item): TaxNoticeFile[] => {
    if (!item || typeof item !== 'object') return [];
    const { fileName, fileType, base64 } = item as Record<string, unknown>;
    if (typeof fileName !== 'string' || typeof base64 !== 'string') return [];
    const data = base64.replace(/^data:[^,]*,/, '');
    const mimeType = typeof fileType === 'string' && fileType ? fileType : 'application/octet-stream';
    return data ? [{ name: fileName, mimeType, base64: data }] : [];
  });
}

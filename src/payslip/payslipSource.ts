// 給与・賞与の明細と住民税の通知書を、どこから読むか（いまは EZCraft の内部の口。デモは見本）。読み先を替えるときは、このファイルだけを替える。
//
// 閲覧パスワード: ページと同じく、明細を開く前にイントラのパスワードを確かめる（checkPassword）。確かめたら、明細の一覧の画面を
// 閉じるまでは、明細ごとに聞き直さない（unlock。端末の覚え（メモリ）だけ。保存はしない）。デモは聞かない。
// 見た記録（LP_ope_log）は、ページと同じく一覧を開いたときと明細を開いたときに書く。開発中（__DEV__）とデモは書かない
// （試しで会社の記録を増やさない）。記録が書けなくても先へ進む（ページも返事を見ない）。
import { fetchTaxNotice, taxNoticeYear } from '../server/ezcraft/payslip/juminzei';
import {
  checkPayslipPassword,
  fetchIsPayslipAdmin,
  fetchKyuyo,
  fetchPayslipHeader,
  fetchPayslipList,
  fetchSyoyo,
  fetchWithholding,
  insertPayslipLog,
  payslipCipher,
} from '../server/ezcraft/payslip/payslip';
import { PAYSLIP_PAGE_URL, PAYSLIP_PDF_TIMEOUT_MS, payslipPdfJs, payslipPdfMessageOf, payslipPdfName } from '../server/ezcraft/payslip/payslipPdf';
import type { Session } from '../auth/login';
import { DEMO_PAYSLIP_HEADER, demoKyuyoCells, demoPayslipList, demoSyoyoCells, demoTaxNotice } from '../demo/demoPayslip';
import type { PayslipDetail, PayslipEntry, TaxNoticeFile } from '../models/payslip';
import { sectionsOf, withholdingSections } from './payslipRules';

export { taxNoticeYear };

type Options = { signal?: AbortSignal };

/** 一覧で選べる年（2022 年＝使い始めの年から今年まで、新しい順。ページの setYearCmb） */
export function payslipYears(today: string): number[] {
  const out: number[] = [];
  for (let y = Number(today.slice(0, 4)); y >= 2022; y--) out.push(y);
  return out;
}

/** 一覧（管理者は支給日の前の明細も出る。ページと同じ） */
export async function loadPayslipList(session: Session, year: number, today: string, options: Options = {}): Promise<PayslipEntry[]> {
  if (session.demo) return demoPayslipList(year, today);
  const [bf, admin] = await Promise.all([payslipCipher(options), fetchIsPayslipAdmin(session.username, options)]);
  return fetchPayslipList(bf, session.username, year, admin ? null : today, options);
}

/** 明細の中身（見出しと組）。中身がなければ null */
export async function loadPayslipDetail(session: Session, entry: PayslipEntry, options: Options = {}): Promise<PayslipDetail | null> {
  if (session.demo) {
    const cells = entry.kind === '給与' ? demoKyuyoCells(entry.payDate) : demoSyoyoCells();
    return { header: DEMO_PAYSLIP_HEADER, sections: sectionsOf(entry.kind, cells) };
  }
  const bf = await payslipCipher(options);
  const [header, body] = await Promise.all([
    fetchPayslipHeader(session.username, entry.payDate, options),
    entry.kind === '源泉'
      ? fetchWithholding(bf, session.username, entry.payDateRaw, options).then((f) => (f ? withholdingSections(f, Number(entry.payDate.slice(0, 4))) : null))
      : (entry.kind === '給与' ? fetchKyuyo : fetchSyoyo)(bf, session.username, entry.payDateRaw, options).then((c) => (c ? sectionsOf(entry.kind, c) : null)),
  ]);
  return body ? { header, sections: body } : null;
}

/** 明細を開いた記録（ページの「PDF表示」。読み直しでは書かない） */
export function notePayslipOpened(session: Session, entry: PayslipEntry): void {
  writeLog(session, 'PDF表示', `${entry.kind} ${session.username} ${entry.payDateRaw}`);
}

/** 一覧を開いた記録（ページの「メイン画面 / 初期表示」） */
export function notePayslipListOpened(session: Session): void {
  writeLog(session, 'メイン画面', '初期表示');
}

function writeLog(session: Session, ope: 'メイン画面' | 'PDF表示', detail: string): void {
  if (session.demo || __DEV__) return;
  insertPayslipLog(session.username, ope, detail, new Date()).catch(() => undefined);
}

/** 閲覧パスワードが正しいか（デモは聞かない） */
export async function checkPassword(session: Session, password: string, options: Options = {}): Promise<boolean> {
  if (session.demo) return true;
  return checkPayslipPassword(session.username, password, options);
}

/** パスワードに全角の字があるか（ページは「パスワードに全角が含まれています。」で止める） */
export function hasWideChar(password: string): boolean {
  return [...password].some((ch) => /^[^\x01-\x7E\xA1-\xDF]+$/.test(ch));
}

let unlockedFor: string | null = null;
/** 確かめた閲覧パスワード（PDF を作るときに、ページの帳票がもう一度確かめる。鍵をかけたら消す。メモリだけ） */
let unlockedPassword: string | null = null;
/** 鍵をかけるたびに増える。確かめのあいだに鍵がかかったら（ログアウト・一覧を閉じた）、あとから開けない */
let lockCount = 0;

/** 確かめを始める前に取る（unlockPayslips に渡す） */
export function payslipLockStamp(): number {
  return lockCount;
}

/** 閲覧パスワードを確かめた（一覧の画面を閉じるまで）。stamp を取ったあとに鍵がかかっていたら、開けない */
export function unlockPayslips(session: Session, stamp: number, password: string): void {
  if (stamp !== lockCount) return;
  unlockedFor = session.username;
  unlockedPassword = password;
}

export function isPayslipUnlocked(session: Session): boolean {
  return Boolean(session.demo) || unlockedFor === session.username;
}

export function lockPayslips(): void {
  unlockedFor = null;
  unlockedPassword = null;
  lockCount += 1;
}

/** 明細の PDF を作るページ（見えない Web 画面で開く）。作れないとき（デモ・鍵がかかっている）は null */
export type PayslipPdfRequest = { uri: string; script: string; fileName: string; timeoutMs: number };

export function payslipPdfRequest(session: Session, entry: PayslipEntry, listYear: number): PayslipPdfRequest | null {
  if (session.demo || unlockedFor !== session.username || !unlockedPassword) return null;
  return {
    uri: PAYSLIP_PAGE_URL,
    script: payslipPdfJs(entry.kind, entry.payDateRaw, listYear, unlockedPassword),
    fileName: payslipPdfName(entry.kind, entry.payDate),
    timeoutMs: PAYSLIP_PDF_TIMEOUT_MS,
  };
}

/** Web 画面から届いた知らせ（PDF の中身か、作れなかった理由）。ほかの知らせは null */
export const payslipPdfMessage = payslipPdfMessageOf;

/** 住民税の通知書（その年度の行がなければ null）。デモは見本の PDF */
export async function loadTaxNotice(session: Session, year: number, options: Options = {}): Promise<TaxNoticeFile[] | null> {
  if (session.demo) return demoTaxNotice(year);
  return fetchTaxNotice(session.username, year, options);
}

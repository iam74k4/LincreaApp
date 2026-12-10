// プロジェクトを選ぶシートの、打った文字の分け方と並べ方。
// 前の版のアプリ（EZCraft のページに足していた選ぶシート）と同じく、今月・先月に使ったものを上に出し、番号の一部でも当たるようにする。
import { shiftMonth } from '../core/calendar';
import type { UsedProject } from '../models/attendance';

/** 探した結果のプロジェクト（並べるのに使う所だけ） */
type FoundProject = { no: string; name: string; customer: string; team: string };

/** シートの 1 行（group はその行の上の小見出し。detail は名前の下の薄い字） */
export type ProjectChoice = { group?: string; no: string; name: string; detail: string };

export const THIS_MONTH = '今月使ったプロジェクト';
export const LAST_MONTH = '先月使ったプロジェクト';
export const OTHERS = 'ほかのプロジェクト';

/** 全角の英数・記号を半角に */
function halfWidth(text: string): string {
  return text.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

/**
 * 打った文字を語に分ける（空白・全角の空白で区切る。# は外す）。語ごとに書き方の一覧（打ったままと、全角の英数を半角にしたもの）。
 * 'ＡＢ　98' → [['ＡＢ', 'AB'], ['98']]
 */
export function projectTerms(text: string): string[][] {
  return text
    .split(/[\s　#＃]+/)
    .filter(Boolean)
    .map((t) => [...new Set([t, halfWidth(t)])]);
}

/** 語を全部含むか（語ごとに、書き方のどれかが、どれかの欄に入っていればよい。英字の大小は見ない。サーバーの like と同じ） */
export function matchesTerms(fields: readonly string[], terms: readonly (readonly string[])[]): boolean {
  const lower = fields.map((f) => f.toLowerCase());
  return terms.every((spellings) => spellings.some((s) => lower.some((f) => f.includes(s.toLowerCase()))));
}

/**
 * シートに並べる行。
 * 1. date の月に使ったもの、2. その前の月に使ったもの（どちらも使った日の新しい順）。語があれば、語に当たるもの
 *    （探した結果に入っているものも。顧客名・チームで当たったとき）
 * 3. ほか（found から 1・2 を除く。数だけの語があれば、番号がその数で始まるものを先に。あとは found の順）。limit 件まで
 * 3 の小見出しは、1・2 があるときだけ付ける
 */
export function projectChoices(
  found: readonly FoundProject[],
  used: readonly UsedProject[],
  terms: readonly (readonly string[])[],
  date: string,
  limit = 100,
): ProjectChoice[] {
  const month = date.slice(0, 7);
  const lastMonth = shiftMonth(month, -1);
  const foundNos = new Set(found.map((p) => p.no));
  const recent = used
    .filter((u) => u.date.startsWith(month) || u.date.startsWith(lastMonth))
    .filter((u) => terms.length === 0 || foundNos.has(u.no) || matchesTerms([u.no, u.name, u.content], terms))
    .sort((a, b) => b.date.localeCompare(a.date));
  const shown = new Set(recent.map((u) => u.no));
  const others: FoundProject[] = [];
  for (const p of found) {
    if (shown.has(p.no)) continue;
    shown.add(p.no);
    others.push(p);
  }
  const digits = terms.flatMap((spellings) => spellings.filter((s) => /^\d+$/.test(s)));
  const startsWithDigits = (no: string) => digits.some((d) => no.startsWith(d));
  const rest = others
    .map((p, i) => ({ p, i }))
    .sort((a, b) => Number(startsWithDigits(b.p.no)) - Number(startsWithDigits(a.p.no)) || a.i - b.i)
    .slice(0, limit)
    .map(({ p }) => p);
  return [
    ...recent.map((u) => ({ group: u.date.startsWith(month) ? THIS_MONTH : LAST_MONTH, no: u.no, name: u.name, detail: u.content })),
    ...rest.map((p) => ({ group: recent.length > 0 ? OTHERS : undefined, no: p.no, name: p.name, detail: [p.customer, p.team].filter(Boolean).join(' / ') })),
  ];
}

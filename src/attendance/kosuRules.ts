// 工数の画面のまとめ方: 月の工数を、プロジェクトごと（合計の多い順）と日ごと（新しい日から）にまとめる。
// 前の版（ページの勤務表の「工数」タブに足した「プロジェクトごと」）と同じ並べ方。
import type { DatedProjectLine, MonthWork } from '../models/attendance';

/** 作業内訳ごとの時間 */
export type KindMinutes = { name: string; minutes: number };

/** プロジェクトごとのまとめ */
export type ProjectTotal = {
  no: string;
  name: string;
  minutes: number;
  /** 工数を付けた日の数 */
  days: number;
  /** 作業内訳ごとの時間（多い順） */
  kinds: KindMinutes[];
};

/** 日ごとのまとめ */
export type DayLines = {
  date: string;
  /** その日の工数の合計 */
  minutes: number;
  /** その日の勤務時間（勤務の行がなければ 0） */
  work: number;
  lines: DatedProjectLine[];
};

/** 作業内訳の名前がない行は「その他」にまとめる（前の版と同じ） */
const OTHER = 'その他';

/** プロジェクトごとにまとめる。合計の多い順、同じなら No. の順。プロジェクトのない行（No. が空）は数えない */
export function projectTotals(lines: readonly DatedProjectLine[]): ProjectTotal[] {
  const byNo = new Map<string, { no: string; name: string; minutes: number; dates: Set<string>; kinds: Map<string, number> }>();
  for (const l of lines) {
    if (!l.projectNo) continue;
    let p = byNo.get(l.projectNo);
    if (!p) byNo.set(l.projectNo, (p = { no: l.projectNo, name: l.projectName, minutes: 0, dates: new Set(), kinds: new Map() }));
    p.minutes += l.minutes;
    p.dates.add(l.date);
    const kind = l.contentName || OTHER;
    p.kinds.set(kind, (p.kinds.get(kind) ?? 0) + l.minutes);
  }
  return [...byNo.values()]
    .map((p) => ({
      no: p.no,
      name: p.name,
      minutes: p.minutes,
      days: p.dates.size,
      kinds: [...p.kinds].map(([name, minutes]) => ({ name, minutes })).sort((a, b) => b.minutes - a.minutes),
    }))
    .sort((a, b) => b.minutes - a.minutes || (a.no < b.no ? -1 : a.no > b.no ? 1 : 0));
}

/** 日ごとにまとめる（新しい日から）。工数のない日は出さない */
export function dayLines(work: MonthWork): DayLines[] {
  const byDate = new Map<string, DatedProjectLine[]>();
  for (const l of work.lines) {
    if (!l.projectNo) continue;
    byDate.set(l.date, [...(byDate.get(l.date) ?? []), l]);
  }
  return [...byDate]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, lines]) => ({ date, lines, minutes: lines.reduce((s, l) => s + l.minutes, 0), work: work.workByDate[date] ?? 0 }));
}

/** 月の工数の合計と、勤務時間の合計（工数を付けた日に限らず、勤務した日の全部） */
export function monthTotals(work: MonthWork): { minutes: number; work: number } {
  return {
    minutes: work.lines.reduce((s, l) => s + (l.projectNo ? l.minutes : 0), 0),
    work: Object.values(work.workByDate).reduce((s, m) => s + m, 0),
  };
}

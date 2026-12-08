// 暦の日（'YYYY-MM-DD' の文字）の小さな道具。端末の暦（日本の会社なので、日本の時刻）で数える。

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

const two = (n: number) => String(n).padStart(2, '0');

/** その時刻の、端末の暦の日（'YYYY-MM-DD'） */
export function localDay(at: Date = new Date()): string {
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/** 'YYYY-MM-DD' の曜日（0 = 日曜）。形が違えば null */
export function weekdayOf(day: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return localDay(d) === day ? d.getDay() : null;
}

/** '2026-12-09' → '12月9日（水）'。形が違えば、そのまま返す */
export function dayLabel(day: string): string {
  const weekday = weekdayOf(day);
  if (weekday === null) return day;
  const [, month, date] = day.split('-').map(Number);
  return `${month}月${date}日（${WEEKDAYS[weekday]}）`;
}

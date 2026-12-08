// 会社の休日を読む（勤怠 TiMS のページと同じ表 s_holiday を、同じ読み方で。ページは select * … order by holiday_dt）。
// 返事の生の形（holiday_dt の書き方）は、ここで Holiday（src/models/holiday.ts）に直す。
import type { Holiday } from '../../models/holiday';
import { TIMS_TOP } from './screens';
import { getData } from './session/client';
import { sql } from './session/sql';

export async function fetchHolidays(options: { signal?: AbortSignal } = {}): Promise<Holiday[]> {
  const { rows } = await getData(sql`select holiday_dt from s_holiday order by holiday_dt`, { screen: TIMS_TOP, signal: options.signal });
  return rows.flatMap((row) => {
    const date = calendarDateOf(row.holiday_dt);
    return date ? [{ date }] : [];
  });
}

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * サーバーの日付を 'YYYY-MM-DD' にする（読めなければ null）。
 * '2026-01-01' '2026/1/1' は、そのまま日付として読む。
 * '2026-12-31T15:00:00.000Z' のように時刻と時差がついたもの（DB の日付を、サーバーが UTC の時刻にして返したもの）は、
 * 日本の暦の日に戻す（そのまま先頭の10文字を取ると、1日前になる）
 */
export function calendarDateOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const time = Date.parse(text);
    if (Number.isNaN(time)) return null;
    return new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);
  }
  const m = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[ T])/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// 会社の休日を読む（勤怠 TiMS のページと同じ表 s_holiday を、同じ読み方で。ページは select * … order by holiday_dt）。
// 返事の生の形（holiday_dt の書き方）は、ここで Holiday（src/models/holiday.ts）に直す。
import type { Holiday } from '../../models/holiday';
import { TIMS_TOP } from './screens';
import { getData } from './session/client';
import { sql } from './session/sql';
import { calendarDateOf } from './values';

export async function fetchHolidays(options: { signal?: AbortSignal } = {}): Promise<Holiday[]> {
  const { rows } = await getData(sql`select holiday_dt from s_holiday order by holiday_dt`, { screen: TIMS_TOP, signal: options.signal });
  return rows.flatMap((row) => {
    const date = calendarDateOf(row.holiday_dt);
    return date ? [{ date }] : [];
  });
}

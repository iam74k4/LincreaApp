// 勤怠の暦（会社の休日）を、どこから読むか。読み先を替えるときは、このファイルだけを替える。
// 審査用のデモは、サーバーに聞かずに見本を返す（src/demo/demoEmployee.ts）。
import { fetchHolidays as fetchHolidaysFromEzcraft } from '../api/ezcraft/holidays';
import type { Session } from '../auth/login';
import { demoHolidays } from '../demo/demoEmployee';
import type { Holiday } from '../models/holiday';

export async function fetchHolidays(session: Session, today: string, options: { signal?: AbortSignal } = {}): Promise<Holiday[]> {
  if (session.demo) return demoHolidays(today);
  return fetchHolidaysFromEzcraft(options);
}

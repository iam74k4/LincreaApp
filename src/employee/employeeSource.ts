// 「自分」（ログインした社員）を、どこから読むか。読み先を替えるときは、このファイルだけを替える。
// 審査用のデモは、サーバーに聞かずに見本を返す（src/demo/demoEmployee.ts）。
import { fetchEmployee } from '../api/ezcraft/employee';
import type { Session } from '../auth/login';
import { DEMO_EMPLOYEE } from '../demo/demoEmployee';
import type { Employee } from '../models/employee';

/** 社員の表に、ログインした人がいなかった（社員番号とログインの名前が合わない） */
export class NotAnEmployeeError extends Error {
  constructor() {
    super('勤怠の社員の情報が見つかりませんでした。管理者に問い合わせてください。');
  }
}

/** ログインした人の社員の情報。ログインの名前が、そのまま社員番号 */
export async function fetchMe(session: Session, today: string, options: { signal?: AbortSignal } = {}): Promise<Employee> {
  if (session.demo) return DEMO_EMPLOYEE;
  const me = await fetchEmployee(session.username, today, options);
  if (!me) throw new NotAnEmployeeError();
  return me;
}

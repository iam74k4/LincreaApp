// 承認者を選ぶための社員と組織（ページの frmAuthorizer → frmSelEmp と、LTimsDAO.dept・emp）。
// 選べる人の決め方（自分の組織と上の組織の、承認ルートの人と管理監督者）は src/attendance/approverRules.ts。
import { TIMS_APPLY } from '../screens';
import { getData } from '../session/client';
import { sql } from '../session/sql';
import { calendarDateOf, countOf, textOf } from '../values';
import type { ReadOptions } from './common';

export type DeptNode = { id: string; parentId: string; level: number };

/** 有効な社員（承認者の候補を選ぶ元） */
export type PoolEmployee = {
  empNo: string;
  name: string;
  kana: string;
  switchDate: string | null;
  before: { empClass: string; deptId: string; deptName: string };
  after: { empClass: string; deptId: string; deptName: string };
  dataAll: boolean;
};

export type ApproverPool = {
  /** 組織の切り替えの日（この日から after の木） */
  switchDate: string | null;
  before: DeptNode[];
  after: DeptNode[];
  employees: PoolEmployee[];
};

/** 組織の木（切り替えの前と後）と、有効な社員（かな順） */
export async function fetchApproverPool(options: ReadOptions = {}): Promise<ApproverPool> {
  const screen = TIMS_APPLY;
  const [sw, depts, emps] = await Promise.all([
    getData(sql`SELECT switch_dt FROM TMS_DeptSwitch WHERE id = 1`, { screen, ...options }),
    getData(sql`SELECT dept_id, parent_id, lvl, before_after FROM TMS_Dept WHERE is_valid = 1 ORDER BY sort_order`, { screen, ...options }),
    getData(
      sql`select emp_no, emp_nm, emp_kana, switch_dt, emp_class1, emp_class2, dept_id1, dept_nm1, dept_id2, dept_nm2, data_auth from TMS_Emp where is_valid = 1 order by emp_kana`,
      { screen, ...options },
    ),
  ]);
  const node = (r: Record<string, unknown>): DeptNode => ({ id: textOf(r.dept_id), parentId: textOf(r.parent_id), level: countOf(r.lvl) });
  return {
    switchDate: calendarDateOf(sw.rows[0]?.switch_dt),
    before: depts.rows.filter((r) => countOf(r.before_after) === 0).map(node),
    after: depts.rows.filter((r) => countOf(r.before_after) === 1).map(node),
    employees: emps.rows.map((r) => ({
      empNo: textOf(r.emp_no),
      name: textOf(r.emp_nm),
      kana: textOf(r.emp_kana),
      switchDate: calendarDateOf(r.switch_dt),
      before: { empClass: textOf(r.emp_class1), deptId: textOf(r.dept_id1), deptName: textOf(r.dept_nm1) },
      after: { empClass: textOf(r.emp_class2), deptId: textOf(r.dept_id2), deptName: textOf(r.dept_nm2) },
      dataAll: textOf(r.data_auth) === 'ALL',
    })),
  };
}

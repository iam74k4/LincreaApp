// 社員を読む（勤怠 TiMS の社員の表 TMS_Emp。ページと同じ表を、勤怠 TiMS の画面の読み取りとして）。
//
// ログインの名前が、そのまま社員番号（TMS_Emp.emp_no）になっている（2026-12-08 に、ページの「ログインした人」と社員の表で確かめた）。
// 所属・社員区分・承認者は、組織替えの前（…1）と後（…2）の 2 組を持つ。どちらを使うかは src/employee/assignment.ts。
// 返事の生の形は、ここで Employee（src/models/employee.ts）に直す。
import type { Approver, Assignment, Employee } from '../../models/employee';
import { TIMS_TOP } from './screens';
import { getData, ShapeError, type Row } from './session/client';
import { sql } from './session/sql';
import { calendarDateOf, countOf, flagOf, textOf } from './values';

/**
 * 社員番号 empNo の社員を読む。いなければ null。
 * today（'YYYY-MM-DD'）は、承認者になっているかを、その日の所属（組織替えの前か後か）で数えるため
 */
export async function fetchEmployee(empNo: string, today: string, options: { signal?: AbortSignal } = {}): Promise<Employee | null> {
  const query = sql`select e.emp_no, e.emp_nm, e.emp_kana, e.switch_dt, e.is_valid,
    e.emp_class1, e.dept_id1, e.dept_nm1, e.auth_id_1st1, e.auth_nm_1st1, e.auth_id_2nd1, e.auth_nm_2nd1,
    e.emp_class2, e.dept_id2, e.dept_nm2, e.auth_id_1st2, e.auth_nm_1st2, e.auth_id_2nd2, e.auth_nm_2nd2,
    (select count(*) from TMS_Emp a where a.is_valid = 1 and a.emp_no <> e.emp_no and (
      (a.switch_dt <= ${today} and (a.auth_id_1st2 = e.emp_no or a.auth_id_2nd2 = e.emp_no))
      or ((a.switch_dt is null or a.switch_dt > ${today}) and (a.auth_id_1st1 = e.emp_no or a.auth_id_2nd1 = e.emp_no))
    )) as approves
    from TMS_Emp e where e.emp_no = ${empNo}`;
  const { rows } = await getData(query, { screen: TIMS_TOP, signal: options.signal });
  if (rows.length === 0) return null;
  return toEmployee(rows[0]);
}

export function toEmployee(row: Row): Employee {
  const empNo = textOf(row.emp_no);
  if (!empNo) throw new ShapeError();
  return {
    empNo,
    name: textOf(row.emp_nm),
    kana: textOf(row.emp_kana),
    isValid: flagOf(row.is_valid),
    switchDate: calendarDateOf(row.switch_dt),
    before: assignmentOf(row, '1'),
    after: assignmentOf(row, '2'),
    isApprover: countOf(row.approves) > 0,
  };
}

function assignmentOf(row: Row, set: '1' | '2'): Assignment {
  return {
    deptId: textOf(row[`dept_id${set}`]),
    deptName: textOf(row[`dept_nm${set}`]),
    empClass: textOf(row[`emp_class${set}`]),
    approver1: approverOf(row[`auth_id_1st${set}`], row[`auth_nm_1st${set}`]),
    approver2: approverOf(row[`auth_id_2nd${set}`], row[`auth_nm_2nd${set}`]),
  };
}

function approverOf(id: unknown, name: unknown): Approver | null {
  const empNo = textOf(id);
  return empNo ? { empNo, name: textOf(name) } : null;
}

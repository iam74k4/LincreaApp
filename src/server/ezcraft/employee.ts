// 社員の表（勤怠 TiMS の TMS_Emp）の行を、Employee に直す（読むのは src/server/ezcraft/tims/common.ts）。
//
// ログインの名前が、そのまま社員番号（TMS_Emp.emp_no）になっている（2026-12-08 に、ページの「ログインした人」と社員の表で確かめた）。
// 所属・社員区分・承認者は、組織替えの前（…1）と後（…2）の 2 組を持つ。どちらを使うかは src/employee/assignment.ts。
// 返事の生の形は、ここで Employee（src/models/employee.ts）に直す。
import type { Approver, Assignment, Employee } from '../../models/employee';
import { ShapeError, type Row } from './session/client';
import { calendarDateOf, countOf, flagOf, textOf } from './values';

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

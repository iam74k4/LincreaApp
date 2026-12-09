// その日に使う所属（部署・社員区分・承認者）を決める。
//
// 社員の表は、組織替えの前（before）と後（after）の 2 組を持ち、社員ごとに切り替えの日（switchDate）がある。
// その日が切り替えの日かそれより後なら after、前なら before を使う。切り替えの日がなければ after（ページの getBeforeAfter は
// `日付 < 切替日 ? 1 : 2` で、切替日が空だと比べた結果が偽になり 2 を使う）。
// 2026-12-08 に表全体を数えて確かめたこと: 全員に切り替えの日があり、どれも過去（いまは全員 after）。部署の ID は、前と後のどちらの
// 部署の木にもある。
import type { Assignment, Employee } from '../models/employee';

export function assignmentOn(employee: Employee, day: string): Assignment {
  return employee.switchDate === null || day >= employee.switchDate ? employee.after : employee.before;
}

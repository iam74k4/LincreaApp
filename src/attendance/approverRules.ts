// 承認者に選べる人（ページの frmSelEmp を approver=true で開いたとき。LTimsDAO.emp().getApprover L20592-20620）。
//
// 申請者のその日の組織と、その上のすべての組織に、その日に属する社員のうち、申請者の承認ルートの人と、管理監督者（全社を見る人を除く）。
// 選ぶ人が管理者か全社を見る人なら、全社員。
import type { Approver } from '../models/employee';
import type { TimsPerson } from '../models/attendance';
import { assignmentOn } from '../employee/assignment';

export type DeptNode = { id: string; parentId: string; level: number };

export type PoolEmployee = {
  empNo: string;
  name: string;
  kana: string;
  switchDate: string | null;
  before: { empClass: string; deptId: string; deptName: string };
  after: { empClass: string; deptId: string; deptName: string };
  dataAll: boolean;
};

export type ApproverPool = { switchDate: string | null; before: DeptNode[]; after: DeptNode[]; employees: PoolEmployee[] };

export type Candidate = Approver & { kana: string; deptName: string };

/** 申請者 applicant の date の日の承認者の候補（かな順）。viewerSeesAll は、選ぶ人が管理者か全社を見る人 */
export function approverCandidates(pool: ApproverPool, applicant: TimsPerson, date: string, viewerSeesAll: boolean): Candidate[] {
  // 切替日が空なら切替後（ページの getBeforeAfter・getDepts と同じ）
  const on = (e: PoolEmployee) => (e.switchDate === null || date >= e.switchDate ? e.after : e.before);
  const all = pool.employees.map((e): Candidate => ({ empNo: e.empNo, name: e.name, kana: e.kana, deptName: on(e).deptName }));
  if (viewerSeesAll) return all;
  const mine = assignmentOn(applicant, date);
  const tree = pool.switchDate !== null && date < pool.switchDate ? pool.before : pool.after;
  const parents = new Set<string>();
  let dept = tree.find((d) => d.id === mine.deptId);
  while (dept && !parents.has(dept.id)) {
    parents.add(dept.id);
    if (dept.level <= 1) break;
    const parentId = dept.parentId;
    dept = tree.find((d) => d.id === parentId);
  }
  const route = new Set([mine.approver1?.empNo, mine.approver2?.empNo].filter((x): x is string => Boolean(x)));
  return pool.employees
    .filter((e) => route.has(e.empNo) || (parents.has(on(e).deptId) && on(e).empClass === '管理監督者' && !e.dataAll))
    .map((e): Candidate => ({ empNo: e.empNo, name: e.name, kana: e.kana, deptName: on(e).deptName }));
}

/** 承認者の初期値（ページの frmAuthorizer: 1 人目はルートの 1 次。2 人目は勤務表の申請で、1 次と違う人のときだけ） */
export function defaultApprovers(applicant: TimsPerson, date: string, forMonth: boolean): { first: Approver | null; second: Approver | null } {
  const a = assignmentOn(applicant, date);
  const second = forMonth && a.approver2 && a.approver1?.name !== a.approver2.name ? a.approver2 : null;
  return { first: a.approver1, second };
}

/** 承認者を書く形にする（2 人目が空なら 1 人目と同じ。ページの frmAuthorizer の「申請」） */
export function approverColumns(first: Approver, second: Approver | null) {
  const s = second ?? first;
  return { approver_id1: first.empNo, approver1: first.name, approver_id2: s.empNo, approver2: s.name };
}

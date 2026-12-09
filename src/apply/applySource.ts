// 勤怠の申請（新規・詳細・承認・却下・取消）を、どこから読み・どこへ書くか（いまは EZCraft の内部の口。src/api/ezcraft/tims/）。
// 確かめの順と文言・書く列・メールは、今のページ（frmApply_* の processData・btnDone・btnCancel）と同じ。
// ページと違い、どの操作も 1 つのトランザクションにまとめ、メールが送れなければ書き込みを戻す（14 節 怪しい 1）。
// 審査用のデモは、サーバーに聞かずに端末のメモリで動く（src/demo/demoAttendance.ts）。
import {
  fetchApply,
  fetchApplyTypes,
  fetchCompGrants,
  fetchFuriBlockers,
  fetchFuriRecords,
  fetchHoursOfDay,
  fetchMonthStatus,
  fetchMyApplies,
  fetchOverlaps,
  fetchUsingRecords,
  hasAttendance,
  hasHolidayWork,
  insertApply,
  updateApply,
  upsertAttendance,
  type ApplyType,
} from '../api/ezcraft/tims/apply';
import { companyHolidays, fetchFurikyu, fetchSpecials, fetchTimsPerson, nowStamp, sendTimsMail, timsUrl, type ReadOptions } from '../api/ezcraft/tims/common';
import { grantCompDay, markCompDay, removeCompDay } from '../api/ezcraft/tims/day';
import { TIMS_APPLY } from '../api/ezcraft/screens';
import { inTransaction, type Writer, type WriteRow } from '../api/ezcraft/session/write';
import type { Session } from '../auth/login';
import { computeLeaveBalance, rebuildMonth } from '../attendance/timsSource';
import { addDays, baseMinutes, daysOfRange, fiscalYearOf, isAbsenceType, isOffDay, monthEnd, shiftMonth, workTypeOf } from '../attendance/timsRules';
import { approverColumns } from '../attendance/approverRules';
import { todayString } from '../core/clock';
import * as demo from '../demo/demoApply';
import { assignmentOn } from '../employee/assignment';
import type { Approver } from '../models/employee';
import type { LeaveBalance, PendingItem, TimsPerson, WorkApply } from '../models/attendance';
import {
  actionsOf,
  applyTitle,
  approveColumns,
  fieldsOf,
  overlapMessage,
  requestMail,
  resultMail,
  resultRecipients,
  type ApplyDraft,
  type ApplyForm,
  type MailFacts,
} from './applyRules';

/** 申請を止める誤り（画面にそのまま出す文） */
export class ApplyError extends Error {}

const TABLES = ['t_work_apply', 't_leave_setting', 't_attendance', 't_attd_mon'];

// ---------------------------------------------------------------- 種類と残り

let typesCache: ApplyType[] | null = null;

async function applyTypes(options: ReadOptions = {}): Promise<ApplyType[]> {
  if (!typesCache) typesCache = await fetchApplyTypes(options);
  return typesCache;
}

/** その画面で選べる申請区分（ページの setApplyType・getApplyTp。遅刻早退はラジオの文字） */
export async function loadKinds(session: Session, form: ApplyForm, options: { signal?: AbortSignal } = {}): Promise<string[]> {
  if (form === 'frmApply_chikokuSotai') return ['遅刻', '早退'];
  if (session.demo) return demo.demoKinds(form);
  const kinds = (await applyTypes(options)).filter((t) => t.formId === form).map((t) => t.type);
  if (kinds.length === 0) throw new ApplyError(`申請区分マスタ（m_apply_type）に ${form} がありません`);
  return kinds;
}

/** 残りを出す休暇の種類（有給・特別休暇の画面の「付与」タブ） */
export function balanceKindsOf(form: ApplyForm): string[] {
  if (form === 'frmApply_yukyu') return ['有休'];
  if (form === 'frmApply_tokkyu') return ['リフレッシュ休暇', '介護休暇', '看護休暇'];
  return [];
}

export async function loadBalances(session: Session, person: TimsPerson, kinds: readonly string[], baseDate: string, options: { signal?: AbortSignal } = {}): Promise<LeaveBalance[]> {
  if (session.demo) return kinds.map((k) => demo.demoBalance(k));
  return Promise.all(kinds.map((k) => computeLeaveBalance(person, k, baseDate, options)));
}

/** 代休の画面の付与（休日出勤日に付いた代休の行の合計） */
export async function loadCompGrant(session: Session, empNo: string, date: string) {
  if (session.demo) return { grantDays: 1, numUse: 0, remaining: 1 };
  const rows = await fetchCompGrants(empNo, { date });
  return rows.reduce((s, r) => ({ grantDays: s.grantDays + r.grantDays, numUse: s.numUse + r.numUse, remaining: s.remaining + r.remaining }), { grantDays: 0, numUse: 0, remaining: 0 });
}

// ---------------------------------------------------------------- 勤務体系

/** 日ごとの勤務体系（ページの getWorkTP。noFurikyu は承認済の振休を考えない） */
async function workTypes(person: TimsPerson, days: readonly string[], read: ReadOptions, noFurikyu = false): Promise<Map<string, string>> {
  if (days.length === 0) return new Map();
  const sorted = [...days].sort();
  const from = sorted[0];
  const to = sorted[sorted.length - 1];
  const [holidays, specials, furikyu] = await Promise.all([
    companyHolidays(read),
    fetchSpecials(person.empNo, from, to, TIMS_APPLY, read),
    noFurikyu ? Promise.resolve([]) : fetchFurikyu(person.empNo, from, to, TIMS_APPLY, read),
  ]);
  return new Map(days.map((d) => [d, workTypeOf(d, assignmentOn(person, d).empClass, isOffDay(d, holidays), specials, furikyu)]));
}

/** 画面で日付を選んだときの勤務体系（札に出す） */
export async function loadWorkType(session: Session, person: TimsPerson, date: string, noFurikyu = false): Promise<string> {
  if (session.demo) return demo.demoWorkType(date);
  return (await workTypes(person, [date], {}, noFurikyu)).get(date) ?? '';
}

// ---------------------------------------------------------------- 新規

/** 申請の結果（承認者へのメールは書き込みと一緒に送る） */
export type SubmitResult = { applyNo: number };

/**
 * 申請する（ページの btnDone → processData → frmAuthorizer → saveApply.ins）。
 * 確かめ・申請の行・代休の付与の更新・承認依頼のメールを 1 つのトランザクションで行う
 */
export async function submitApply(session: Session, person: TimsPerson, draft: ApplyDraft, first: Approver, second: Approver | null, now: Date = new Date()): Promise<SubmitResult> {
  if (session.demo) {
    checkDraft(draft);
    return demo.submitDemoApply(person, draft, first, second, now);
  }
  const stamp = nowStamp(now);
  const today = todayString(now);
  return inTransaction(TIMS_APPLY, TABLES, async (w) => {
    const read = { transId: w.transId };
    const { row, compGrant } = await checkNewApply(person, draft, read);
    const a = assignmentOn(person, draft.from);
    const full: WriteRow = {
      ...row,
      apply_dt: stamp.date,
      apply_tm: stamp.time,
      emp_no: person.empNo,
      emp_nm: person.name,
      dept_cd: a.deptId,
      // ページは今日の組織名を入れる（14 節 7）
      dept_nm: assignmentOn(person, today).deptName,
      apply_tp: draft.kind,
      apply_title: applyTitle(draft, person.name),
      dt_from: slashed(draft.from),
      reason: draft.reason,
      remarks: draft.remarks,
      comment: '',
      applicant_id: session.username,
      applicant_nm: person.name,
      ...approverColumns(first, second),
      apply_status: '申請中',
    };
    const applyNo = await insertApply(w, full);
    if (compGrant) await markCompDay(w, person.empNo, compGrant, true);
    const target = await fetchTimsPerson(first.empNo, today, TIMS_APPLY, read);
    if (!target?.email) throw new ApplyError('メール送信に失敗しました');
    const facts: MailFacts = { applyNo, kind: draft.kind, title: String(full.apply_title), empName: person.name, applyDate: today, applyTime: stamp.time, remarks: draft.remarks, comment: '' };
    const mail = requestMail(facts, await applyUrl(draft.kind, `apply_no=${applyNo}&mode=approve&emp_no=${person.empNo}`, read));
    await sendTimsMail({ to: [target.email], cc: [], ...mail }, TIMS_APPLY);
    return { applyNo };
  });
}

const slashed = (day: string) => day.replace(/-/g, '/');

/** 申請区分の画面 id（ページの getFormid。勤務表は frmAttendance） */
async function applyUrl(kind: string, query: string, read: ReadOptions): Promise<string> {
  const form = kind === '勤務表' ? 'frmAttendance' : (await applyTypes(read)).find((t) => t.type === kind)?.formId;
  if (!form) throw new ApplyError(`申請区分マスタ（m_apply_type）に ${kind} がありません`);
  return timsUrl(form, query);
}

/** 入力だけで分かる確かめ（サーバーに聞かない。デモもここは通す） */
function checkDraft(draft: ApplyDraft): void {
  const f = fieldsOf(draft.form, draft.kind);
  if (!draft.from) throw new ApplyError('日付を入れてください');
  if (!draft.reason.trim()) throw new ApplyError('理由を入れてください');
  if (draft.reason.length > 255 || draft.remarks.length > 255) throw new ApplyError('理由と備考は 255 文字までです');
  if (f.to && !draft.to) throw new ApplyError('終わりの日を入れてください');
  if ((f.tmFrom && !draft.tmFrom) || (f.tmTo && !draft.tmTo)) throw new ApplyError('時刻を入れてください');
  if (f.transfer && !draft.transferDate) throw new ApplyError('休日出勤日を入れてください');
  if (f.to && draft.to < draft.from) throw new ApplyError('日付が不正です');
  // 開始と終了が同じ（0 分）の申請も止める
  if (f.tmFrom && f.tmTo && draft.tmFrom >= draft.tmTo) throw new ApplyError('時刻が不正です');
}

/** 申請の前の確かめ（ページの各画面の processData）。書く列（種類ごとの列）と、代休で使う付与の日 */
async function checkNewApply(person: TimsPerson, draft: ApplyDraft, read: ReadOptions): Promise<{ row: WriteRow; compGrant: string | null }> {
  const { form, from } = draft;
  const f = fieldsOf(form, draft.kind);
  const empNo = person.empNo;
  if (!person.email) throw new ApplyError('社員情報に不備があるため、申請できません');
  checkDraft(draft);


  const days = f.to ? daysOfRange(from, draft.to) : [from];
  const types = await workTypes(person, form === 'frmApply_hurikyu' ? [...days, draft.transferDate] : days, read);
  const typeOf = (d: string) => types.get(d) ?? '';
  const common = async (target: string) => {
    if (person.retireDate !== null && person.retireDate < target) throw new ApplyError('退職日以降は申請できません');
    if (isAbsenceType(typeOf(target))) throw new ApplyError(`${typeOf(target)}中のため、申請できません。`);
  };
  const monthOpen = async (target: string) => {
    const status = await fetchMonthStatus(empNo, target, read);
    if (status === '承認済' || status === '申請中') throw new ApplyError(`勤務表${status}のため、申請できません。`);
  };
  const row: WriteRow = { work_tp: typeOf(from) };
  let compGrant: string | null = null;

  switch (form) {
    case 'frmApply_zangyo':
    case 'frmApply_chikokuSotai':
    case 'frmApply_kyuzitu': {
      await common(from);
      await monthOpen(from);
      const holiday = typeOf(from).includes('休日');
      if (form === 'frmApply_kyuzitu' ? !holiday : holiday) throw new ApplyError(form === 'frmApply_kyuzitu' ? '対象日に平日が選択されています' : '対象日に休日が選択されています');
      const hits = await fetchOverlaps({ empNo, days: [from], kind: draft.kind, leaveTp: 'attd' }, read);
      if (hits.length > 0) throw new ApplyError(overlapMessage(draft, hits));
      row.tm_from = draft.tmFrom;
      if (form !== 'frmApply_chikokuSotai') row.tm_to = draft.tmTo;
      break;
    }
    case 'frmApply_yukyu':
    case 'frmApply_tokkyu': {
      for (const d of days) {
        if (typeOf(d).includes('休日')) throw new ApplyError('対象日に休日が選択されています');
        await common(d);
      }
      await monthOpen(from);
      row.work_tp = typeOf(days[days.length - 1]);
      await checkLeaveBalance(person, draft, days.length, read);
      const hits = await fetchOverlaps(
        { empNo, days, kind: draft.kind, leaveTp: f.timeUnit ? 'tm' : undefined, tmFrom: f.timeUnit ? draft.tmFrom : undefined, tmTo: f.timeUnit ? draft.tmTo : undefined },
        read,
      );
      if (hits.length > 0) throw new ApplyError(overlapMessage(draft, hits));
      row.dt_to = f.timeUnit ? '' : slashed(draft.to);
      row.tm_from = f.timeUnit ? draft.tmFrom : '';
      row.tm_to = f.timeUnit ? draft.tmTo : '';
      break;
    }
    case 'frmApply_daikyu': {
      const transfer = draft.transferDate;
      await common(from);
      await monthOpen(from);
      if (typeOf(from).includes('休日')) throw new ApplyError('平日を選択してください');
      if (!(await hasHolidayWork(empNo, transfer, read))) throw new ApplyError('休日出勤日を入力してください');
      if (from <= transfer) throw new ApplyError('休日出勤日より後の日付を入力してください');
      const grant = (await fetchCompGrants(empNo, { grantDate: transfer }, read))[0];
      if (!grant) throw new ApplyError('休日出勤日が不正です');
      if (from > grant.expire || from > monthEnd(shiftMonth(transfer.slice(0, 7), 1))) throw new ApplyError('休暇取得日が有効期限を超えています');
      if (grant.remaining === 0) throw new ApplyError('入力された休日出勤日に付与された代休は、すでに申請されています。');
      const hits = await fetchOverlaps({ empNo, days: [from], kind: draft.kind, transferDate: transfer }, read);
      if (hits.length > 0) throw new ApplyError(overlapMessage(draft, hits));
      row.transfer_dt = slashed(transfer);
      row.tm_from = '';
      row.tm_to = '';
      compGrant = transfer;
      break;
    }
    case 'frmApply_hurikyu': {
      const transfer = draft.transferDate;
      await common(from);
      for (const d of [from, transfer]) await monthOpen(d);
      if (!typeOf(transfer).includes('休日')) throw new ApplyError('対象日に平日が選択されています');
      if (!typeOf(from).includes('平日')) throw new ApplyError('平日を入力してください');
      if (from <= transfer) throw new ApplyError('休日出勤日より後の日付を入力してください');
      if (addDays(transfer, 7) < from) throw new ApplyError('休日出勤日より７日以内のみ選択可能です');
      const hits = await fetchOverlaps({ empNo, days: [from], kind: '振休', transferDate: transfer }, read);
      if (hits.length > 0) throw new ApplyError(overlapMessage(draft, hits));
      if (await hasAttendance(empNo, from, read)) throw new ApplyError('既に出勤済みのため、申請できません。');
      row.transfer_dt = slashed(transfer);
      break;
    }
  }
  return { row, compGrant };
}

/** 休暇の残りの確かめ（ページの有給・特別休暇の processData 5.） */
async function checkLeaveBalance(person: TimsPerson, draft: ApplyDraft, dayCount: number, read: ReadOptions): Promise<void> {
  const f = fieldsOf(draft.form, draft.kind);
  const kind = draft.form === 'frmApply_yukyu' ? '有休' : ['リフレッシュ休暇', '介護休暇', '看護休暇'].find((k) => draft.kind.includes(k));
  // 特別休暇（有給・無給）は残りを見ない
  if (!kind) return;
  const b = await computeLeaveBalance(person, kind, draft.from, read);
  if (!f.timeUnit) {
    if (b.remainingDays - dayCount < 0) throw new ApplyError('残数不足のため、申請できません');
    return;
  }
  const hours = (draft.tmTo - draft.tmFrom) / 60;
  if (!Number.isInteger(hours)) throw new ApplyError('１時間単位で入力してください');
  // ページは同じ日の 1 件目の時間だけを足す（14 節 怪しい 4）。ここでは同じ日の申請をすべて足す
  const taken = await fetchHoursOfDay(person.empNo, draft.from, draft.kind, read);
  if (taken + hours > 8) {
    const name = kind === '有休' ? '有休' : draft.kind.slice(0, 4);
    throw new ApplyError(`${slashed(draft.from)}の${name}取得時間数が１日時間数を超えています`);
  }
  // 特別休暇は分から時間を引いている（14 節 怪しい 3）。有給と同じく分で比べる
  if (b.remainingDays <= 0 && b.remainingMinutes - hours * 60 < 0) throw new ApplyError('残数不足のため、申請できません');
  if (kind === '有休' && b.usedHours + hours > 40) throw new ApplyError('時間単位年休取得可能数（40時間）を超えています');
}

// ---------------------------------------------------------------- 一覧と詳細

export async function loadMyApplies(session: Session, empNo: string, statuses: readonly string[], options: { signal?: AbortSignal } = {}): Promise<PendingItem[]> {
  if (session.demo) return demo.demoMyApplies(statuses);
  return fetchMyApplies(empNo, statuses, options);
}

export type ApplyDetail = { apply: WorkApply; actions: { approve: boolean; reject: boolean; cancel: boolean } };

/** 申請を1件読む。見る権限がなければ null（ページの chkMode。本人・承認者・管理者だけ） */
export async function loadApply(session: Session, applyNo: number, me: TimsPerson, options: { signal?: AbortSignal } = {}): Promise<ApplyDetail | null> {
  const apply = session.demo ? demo.demoApply(applyNo) : await fetchApply(applyNo, options);
  if (!apply) return null;
  const isApprover = me.isAdmin || apply.approver1?.empNo === me.empNo || apply.approver2?.empNo === me.empNo;
  if (apply.empNo !== me.empNo && !isApprover && !me.dataAll) return null;
  const actions = actionsOf(apply, me.empNo, me.isAdmin);
  // 勤務表が承認済の月の申請は、取消しても止まる（cancelApply）ので、取消を出さない
  if (actions.cancel && !session.demo && (await fetchMonthStatus(apply.empNo, apply.from, options)) === '承認済') actions.cancel = false;
  return { apply, actions };
}

// ---------------------------------------------------------------- 承認・却下・取消

/** 申請を読み直し、申請中でなければ止める（ページの「申請中から更新されています」） */
async function reloadOpen(applyNo: number, read: ReadOptions): Promise<WorkApply> {
  const apply = await fetchApply(applyNo, read);
  if (!apply) throw new ApplyError('申請データが見つかりません');
  if (apply.status !== '申請中') throw new ApplyError('申請中から更新されています');
  return apply;
}

function factsOf(a: WorkApply, comment: string): MailFacts {
  return { applyNo: a.applyNo, kind: a.kind, title: a.title, empName: a.empName, applyDate: a.applyDate, applyTime: a.applyTime, remarks: a.remarks, comment };
}

/**
 * 承認・却下・取消のあとのメール（ページの approveMail）。状態が申請中のまま（1 人目の承認）なら第 2 承認者に承認依頼、
 * ほかは申請者と承認者に結果のお知らせ
 */
export async function mailAfter(
  a: WorkApply,
  after: { approver1: Approver | null; approver2: Approver | null; approve1Date: string | null; approve2Date: string | null; status: string },
  comment: string,
  by: TimsPerson,
  stamp: { date: string; time: string },
  read: ReadOptions,
): Promise<{ to: string[]; subject: string; text: string }> {
  const today = stamp.date.replace(/\//g, '-');
  const facts = factsOf(a, comment);
  const emailOf = async (empNo: string) => (await fetchTimsPerson(empNo, today, TIMS_APPLY, read))?.email ?? '';
  if (after.status === '申請中') {
    const to = after.approver2 ? await emailOf(after.approver2.empNo) : '';
    if (!to) throw new ApplyError('メール送信に失敗しました');
    return { to: [to], ...requestMail(facts, await applyUrl(a.kind, `apply_no=${a.applyNo}&mode=approve&emp_no=${a.empNo}`, read)) };
  }
  const state = after.status.slice(0, 2);
  const ids = resultRecipients({ ...after, status: after.status as WorkApply['status'], empNo: a.empNo }, state, a.status === '却下');
  const to = (await Promise.all(ids.map(emailOf))).filter(Boolean);
  return { to, ...resultMail(facts, state, by.name, stamp, await applyUrl(a.kind, `apply_no=${a.applyNo}`, read)) };
}

/** 承認する（ページの btnDone、mode approve）。振休が承認済になったら勤務表を直す */
export async function approveApply(session: Session, applyNo: number, me: TimsPerson, comment: string, now: Date = new Date()): Promise<void> {
  if (session.demo) return demo.decideDemoApply(applyNo, me, '承認', comment);
  const stamp = nowStamp(now);
  await inTransaction(TIMS_APPLY, TABLES, async (w) => {
    const read = { transId: w.transId };
    const a = await reloadOpen(applyNo, read);
    const step = approveColumns(a, me, me.isAdmin, stamp, false);
    await updateApply(w, applyNo, { ...step.columns, comment });
    if (step.status === '承認済' && a.kind === '振休') await applyFurikyu(w, a, 'approve', now);
    const mail = await mailAfter(a, afterOf(a, step.columns, me), comment, me, stamp, read);
    await sendTimsMail({ cc: [], ...mail }, TIMS_APPLY);
  });
}

/** 却下する（ページの btnCancel、mode approve）。理由が要る。代休なら付与を戻す */
export async function rejectApply(session: Session, applyNo: number, me: TimsPerson, comment: string, now: Date = new Date()): Promise<void> {
  if (!comment.trim()) throw new ApplyError('却下理由を記述してください');
  if (session.demo) return demo.decideDemoApply(applyNo, me, '却下', comment);
  const stamp = nowStamp(now);
  await inTransaction(TIMS_APPLY, TABLES, async (w) => {
    const read = { transId: w.transId };
    const a = await reloadOpen(applyNo, read);
    const step = approveColumns(a, me, me.isAdmin, stamp, true);
    await updateApply(w, applyNo, { ...step.columns, comment });
    if (a.kind === '代休' && a.transferDate) await markCompDay(w, a.empNo, a.transferDate, false);
    const mail = await mailAfter(a, afterOf(a, step.columns, me), comment, me, stamp, read);
    await sendTimsMail({ cc: [], ...mail }, TIMS_APPLY);
  });
}

function afterOf(a: WorkApply, columns: Record<string, string>, me: TimsPerson) {
  const swap = (id?: string) => (id ? { empNo: id, name: me.name } : null);
  return {
    approver1: columns.approver_id1 ? swap(columns.approver_id1) : a.approver1,
    approver2: columns.approver_id2 ? swap(columns.approver_id2) : a.approver2,
    approve1Date: columns.approve_dt1 ?? a.approve1Date,
    approve2Date: columns.approve_dt2 ?? a.approve2Date,
    status: columns.apply_status,
  };
}

/** 取り消す（ページの btnCancel、mode search / sameapprove の canc・cancIncLS）。理由が要る */
export async function cancelApply(session: Session, applyNo: number, me: TimsPerson, comment: string, now: Date = new Date()): Promise<void> {
  if (!comment.trim()) throw new ApplyError('取消の理由を入れてください');
  if (session.demo) return demo.decideDemoApply(applyNo, me, '取消', comment);
  const stamp = nowStamp(now);
  await inTransaction(TIMS_APPLY, TABLES, async (w) => {
    const read = { transId: w.transId };
    const a = await fetchApply(applyNo, read);
    if (!a) throw new ApplyError('申請データが見つかりません');
    if (a.status === '取消') throw new ApplyError('既に取消されています');
    if ((await fetchMonthStatus(a.empNo, a.from, read)) === '承認済') throw new ApplyError('既に申請日の勤務表が承認されています');
    const person = await fetchTimsPerson(a.empNo, todayString(now), TIMS_APPLY, read);
    if (!person) throw new ApplyError('申請者が社員マスタに見つかりません');
    // 勤務表に使われていれば止める（遅刻・早退は印を外して進む。ページの chkAttendance）
    const days = a.to ? daysOfRange(a.from, a.to) : [a.from];
    const using = await fetchUsingRecords(a, days, read);
    if (using.length > 0) {
      if (a.kind !== '遅刻' && a.kind !== '早退') {
        throw new ApplyError(`${slashed(using[0].date)}の勤務表に${a.kind}が登録されています。\n勤務表の登録から外した後、再度取消してください`);
      }
      const type = (await workTypes(person, [a.from], read)).get(a.from) ?? '';
      const r = using[0];
      await upsertAttendance(w, [
        {
          work_dt: slashed(r.date),
          emp_no: a.empNo,
          emp_nm: person.name,
          work_tp: type,
          emp_class: assignmentOn(person, r.date).empClass,
          ...(a.kind === '遅刻' ? { is_late: 0, late_tm: 0 } : { is_early_leave: 0, early_leave_tm: 0 }),
        },
      ]);
      await rebuildMonth(w, person, a.from.slice(0, 7), now);
    }
    if (a.kind === '振休') {
      const blockers = await fetchFuriBlockers(a, read);
      if (blockers.length > 0) throw new ApplyError(`振替日に${blockers[0].kind}申請済みのため、振休申請を取消できません。\n該当の申請を取り消してから、再度取り消してください。`);
    }
    // 取消の権限と、対象日の勤務表（ページの chkCancel）
    const allowed = me.isAdmin || a.empNo === me.empNo || a.approver1?.empNo === me.empNo || a.approver2?.empNo === me.empNo;
    if (!allowed) throw new ApplyError('取消権限がないため、取消できません。');
    for (const d of a.kind === '振休' && a.transferDate ? [a.from, a.transferDate] : [a.from]) {
      const status = await fetchMonthStatus(a.empNo, d, read);
      if (status === '承認済' || status === '申請中') throw new ApplyError(`勤務表${status}のため、取消できません。`);
    }
    await updateApply(w, applyNo, { apply_status: '取消', comment });
    // 代休は付与を戻す（却下のあとはもう戻してある）
    if (a.kind === '代休' && a.status !== '却下' && a.transferDate) await markCompDay(w, a.empNo, a.transferDate, false);
    if (a.kind === '振休' && a.status === '承認済') await applyFurikyu(w, a, 'cancel', now);
    const mail = await mailAfter(a, { ...a, status: '取消' }, comment, me, stamp, read);
    await sendTimsMail({ cc: [], ...mail }, TIMS_APPLY);
  });
}

/**
 * 振休の承認・承認済の取消で、振替元と振替先の日の行と月の集計を直す（ページの hurikyuUpsert）。
 * approve: 振替元に付けた代休を消す。cancel: 振替元の働いた時間が所定以上なら代休を付け直す
 */
export async function applyFurikyu(w: Writer, a: WorkApply, mode: 'approve' | 'cancel', now: Date = new Date()): Promise<void> {
  if (!a.transferDate) return;
  const read = { transId: w.transId };
  const person = await fetchTimsPerson(a.empNo, todayString(now), TIMS_APPLY, read);
  if (!person) throw new ApplyError('申請者が社員マスタに見つかりません');
  const rows = await fetchFuriRecords(a.empNo, a.from, a.transferDate, read);
  const types = await workTypes(person, [a.from, a.transferDate], read);
  const fixed: WriteRow[] = [];
  for (const { record, empClass: rowClass } of rows) {
    const day = record.date;
    const empClass = rowClass || assignmentOn(person, day).empClass;
    const type = types.get(day) ?? record.workType;
    const work = record.workMinutes;
    const row: WriteRow = {
      work_dt: slashed(day),
      emp_no: a.empNo,
      emp_nm: a.empName,
      emp_class: empClass,
      work_tp: type,
      holiday_work1: 0,
      holiday_work2: 0,
      is_holiday_work: type.includes('休日') && work > 0 ? 1 : 0,
    };
    if (!empClass.includes('管理監督者')) {
      if (type.includes('所定休日')) row.holiday_work1 = work;
      else if (type.includes('法定休日')) row.holiday_work2 = work;
    }
    const base = baseMinutes(empClass);
    // ページは超えないとき残業をそのままにする（14 節 怪しい 11）。超えないなら 0 にする
    if (empClass.includes('一般') && !type.includes('休日')) row.over_tm = work > base ? work - base : 0;
    fixed.push(row);
  }
  await upsertAttendance(w, fixed);
  const months = new Set([a.transferDate.slice(0, 7), a.from.slice(0, 7)]);
  for (const m of months) await rebuildMonth(w, person, m, now);
  if (mode === 'approve') {
    await removeCompDay(w, a.empNo, a.transferDate);
  } else {
    // ページは振替先の日も対象にし、基準も 450 分に固定している（14 節 怪しい 11）。振替元の日だけを、その人の所定で見る
    const src = rows.find((r) => r.record.date === a.transferDate);
    const empClass = src?.empClass || assignmentOn(person, a.transferDate).empClass;
    if (src && src.record.workMinutes >= baseMinutes(empClass)) {
      await grantCompDay(w, a.empNo, a.transferDate, {
        leave_set_id: '',
        fiscal_year: fiscalYearOf(a.transferDate),
        emp_no: a.empNo,
        emp_nm: a.empName,
        leave_tp: '代休',
        grant_dt: slashed(a.transferDate),
        expire_dt: slashed(monthEnd(shiftMonth(a.transferDate.slice(0, 7), 1))),
        grant_days: 1,
        remaining: 1,
      });
    }
  }
}

export { fieldsOf };

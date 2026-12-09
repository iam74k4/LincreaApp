// 勤怠の承認（承認待ちの一覧・一括承認・勤務表の承認と却下）を、どこから読み・どこへ書くか（いまは EZCraft の内部の口）。
// 確かめの順と書く列・メールは、今のページ（frmApply の承認待ちタブ・bulkApprove、frmAttendance の承認・却下）と同じ。
// 一括却下は作らない（ページは理由なしで却下する。却下は 1 件ずつ理由を書いて行う）。
import { fetchApply, fetchMonthApply, fetchPending, updateApply, updateMonthApply } from '../api/ezcraft/tims/apply';
import { fetchTimsPerson, nowStamp, sendTimsMail, timsUrl } from '../api/ezcraft/tims/common';
import { TIMS_APPLY, TIMS_ATTENDANCE } from '../api/ezcraft/screens';
import { inTransaction } from '../api/ezcraft/session/write';
import type { Session } from '../auth/login';
import { ApplyError, applyFurikyu, mailAfter } from '../apply/applySource';
import { ApproveRuleError, approveColumns, canApprove, requestMail, resultMail, resultRecipients, type MailFacts } from '../apply/applyRules';
import * as demo from '../demo/demoApply';
import type { MonthSummary, PendingItem, TimsPerson } from '../models/attendance';

/** 承認待ち（withApproved: 承認済も含める） */
export async function loadPending(session: Session, me: TimsPerson, withApproved: boolean, text: string, options: { signal?: AbortSignal } = {}): Promise<PendingItem[]> {
  if (session.demo) return demo.demoPending(withApproved);
  return fetchPending(me.empNo, me.isAdmin, withApproved, text, options);
}

type Mail = { to: string[]; subject: string; text: string };

/** 勤務表の申請のメール（承認依頼・結果のお知らせ。タイトルはページと同じく 今日_名前_勤務表） */
async function monthMail(
  applyNo: number,
  m: { empNo: string; empName: string; summary: MonthSummary },
  after: { approver2: { empNo: string } | null; approve1Date: string | null; approve2Date: string | null; approver1: { empNo: string } | null; status: string },
  comment: string,
  me: TimsPerson,
  stamp: { date: string; time: string },
  read: { transId: number },
): Promise<Mail> {
  const today = stamp.date.replace(/\//g, '-');
  const facts: MailFacts = {
    applyNo,
    kind: '勤務表',
    title: `${stamp.date}_${m.empName}_勤務表`,
    empName: m.empName,
    applyDate: m.summary.applyDate,
    applyTime: m.summary.applyTime,
    remarks: '',
    comment,
  };
  const emailOf = async (empNo: string) => (await fetchTimsPerson(empNo, today, TIMS_ATTENDANCE, read))?.email ?? '';
  if (after.status === '申請中') {
    const to = after.approver2 ? await emailOf(after.approver2.empNo) : '';
    if (!to) throw new ApplyError('メール送信に失敗しました');
    return { to: [to], ...requestMail(facts, timsUrl('frmAttendance', `apply_no=${applyNo}&mode=approve&emp_no=${m.empNo}`)) };
  }
  const state = after.status.slice(0, 2);
  const ids = resultRecipients({ ...after, approver1: after.approver1 ? { empNo: after.approver1.empNo, name: '' } : null, approver2: after.approver2 ? { empNo: after.approver2.empNo, name: '' } : null, status: after.status as MonthSummary['status'], empNo: m.empNo }, state, false);
  const to = (await Promise.all(ids.map(emailOf))).filter(Boolean);
  return { to, ...resultMail(facts, state, me.name, stamp, timsUrl('frmAttendance', `apply_no=${applyNo}`)) };
}

function afterOf<T extends { approver1: { empNo: string; name: string } | null; approver2: { empNo: string; name: string } | null; approve1Date: string | null; approve2Date: string | null }>(
  row: T,
  columns: Record<string, string>,
  me: TimsPerson,
) {
  return {
    approver1: columns.approver_id1 ? { empNo: columns.approver_id1, name: me.name } : row.approver1,
    approver2: columns.approver_id2 ? { empNo: columns.approver_id2, name: me.name } : row.approver2,
    approve1Date: columns.approve_dt1 ?? row.approve1Date,
    approve2Date: columns.approve_dt2 ?? row.approve2Date,
    status: columns.apply_status,
  };
}

/** 勤務表を承認・却下する（ページの frmAttendance の btnApprove / 却下。却下は理由が要る） */
export async function decideMonth(session: Session, applyNo: number, me: TimsPerson, reject: boolean, comment: string, now: Date = new Date()): Promise<void> {
  if (reject && !comment.trim()) throw new ApplyError('却下理由を記述してください');
  if (session.demo) return demo.decideDemoMonth(applyNo, reject);
  const stamp = nowStamp(now);
  await inTransaction(TIMS_ATTENDANCE, ['t_attd_mon'], async (w) => {
    const read = { transId: w.transId };
    const m = await fetchMonthApply(applyNo, read);
    if (!m) throw new ApplyError('勤務表の申請が見つかりません');
    if (m.summary.status !== '申請中') throw new ApplyError('申請中から更新されています');
    const step = approveColumns(m.summary, me, me.isAdmin, stamp, reject);
    await updateMonthApply(w, applyNo, reject ? { ...step.columns, comment } : step.columns);
    const mail = await monthMail(applyNo, m, afterOf(m.summary, step.columns, me), reject ? comment : m.summary.comment, me, stamp, read);
    await sendTimsMail({ cc: [], ...mail }, TIMS_ATTENDANCE);
  });
}

/** 勤務表の申請を読む（承認の画面。押せるかも返す） */
export async function loadMonthApply(session: Session, applyNo: number, me: TimsPerson, options: { signal?: AbortSignal } = {}) {
  if (session.demo) return demo.demoMonthApply(applyNo);
  const m = await fetchMonthApply(applyNo, options);
  if (!m) return null;
  return { ...m, canDecide: canApprove(m.summary, me.empNo, me.isAdmin) };
}

/** 一括承認の結果（送れなかったメールの数） */
export type BulkResult = { approved: number; unsentMails: number };

/**
 * まとめて承認する（ページの bulkApprove）。1 つのトランザクションで順に承認し、どれかが止まれば全部戻す。
 * メールは書き込みが済んでから送る（ページと同じ。送れなくても承認は戻さない）
 */
export async function bulkApprove(session: Session, items: readonly PendingItem[], me: TimsPerson, now: Date = new Date()): Promise<BulkResult> {
  if (items.length === 0) throw new ApplyError('申請を選択してください');
  if (session.demo) return demo.bulkApproveDemo(items);
  const stamp = nowStamp(now);
  const mails = await inTransaction(TIMS_APPLY, ['t_work_apply', 't_attd_mon', 't_attendance', 't_leave_setting'], async (w) => {
    const read = { transId: w.transId };
    const out: Mail[] = [];
    for (const [i, item] of items.entries()) {
      try {
        if (item.isMonth) {
          const m = await fetchMonthApply(item.applyNo, read);
          if (!m) throw new ApplyError('勤務表の申請が見つかりません');
          if (m.summary.status !== '申請中') throw new ApplyError(`「${item.title}」は、既に${m.summary.status.slice(0, 2)}されています`);
          const step = approveColumns(m.summary, me, me.isAdmin, stamp, false);
          await updateMonthApply(w, item.applyNo, step.columns);
          out.push(await monthMail(item.applyNo, m, afterOf(m.summary, step.columns, me), m.summary.comment, me, stamp, read));
        } else {
          const a = await fetchApply(item.applyNo, read);
          if (!a) throw new ApplyError('申請データが見つかりません');
          if (a.status !== '申請中') throw new ApplyError(`「${a.title}」は、既に${a.status.slice(0, 2)}されています`);
          const step = approveColumns(a, me, me.isAdmin, stamp, false);
          await updateApply(w, item.applyNo, step.columns);
          if (step.status === '承認済' && a.kind === '振休') await applyFurikyu(w, a, 'approve', now);
          out.push(await mailAfter(a, afterOf(a, step.columns, me), a.comment, me, stamp, read));
        }
      } catch (e) {
        // 決まりで止まったときだけ何件目かを付ける（ログイン切れなどは、そのまま上へ）
        if (e instanceof ApplyError || e instanceof ApproveRuleError) throw new ApplyError(`${i + 1}件目失敗\n${e.message}`);
        throw e;
      }
    }
    return out;
  });
  let unsent = 0;
  for (const m of mails) {
    try {
      await sendTimsMail({ cc: [], ...m }, TIMS_APPLY);
    } catch {
      unsent += 1;
    }
  }
  return { approved: items.length, unsentMails: unsent };
}

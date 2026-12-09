// 勤怠 TiMS の勤務表と日の登録を、どこから読み・どこへ書くか（いまは EZCraft の内部の口。src/api/ezcraft/tims/）。
// 読み先を替えるときは、このファイルだけを替える。審査用のデモは、サーバーに聞かずに見本を返す（src/demo/demoAttendance.ts）。
//
// 書き込みの順と書く列は、今のページ（frmAttendanceDtl の btnIns・btnDel、frmAttendance の btnApply）と同じ。
// ただしページと違い、1 つのトランザクションにまとめる（ページは勤務表申請をトランザクションなしで書く）。
// ページの誤りを直した所は、その場所に書いた（private/specs/tims-attendance.md の U-xx）。
import { fetchApproverPool } from '../api/ezcraft/tims/approvers';
import { companyHolidays, fetchFurikyu, fetchSpecials, fetchTimsPerson, nowStamp, sendTimsMail, timsUrl } from '../api/ezcraft/tims/common';
import {
  deleteDay as deleteDayRow,
  deleteProjectLines,
  fetchCompDaySource,
  fetchDayApplies,
  fetchDayRecord,
  fetchLatestWorkedDate,
  fetchProjectEnds,
  fetchProjectLines,
  fetchTimedApplies,
  fetchWorkContents,
  findProject as findProjectOnServer,
  grantCompDay,
  hasTransferApply,
  isApprovedFuriSource,
  markCompDay,
  removeCompDay,
  replaceProjectLines,
  searchProjects as searchProjectsOnServer,
  upsertDay,
  upsertMonth,
  type Project,
  type WorkContent,
} from '../api/ezcraft/tims/day';
import {
  countCompDaysGranted,
  fetchAnnouncements,
  fetchLastApprovedMonth,
  fetchLeaveInputs,
  fetchLsmartHolidays,
  fetchMonthApplies,
  fetchMonthApplyNo,
  fetchMonthRecords,
  fetchMonthSummaries,
  insertMonthRow,
  takeMonthApplyNo,
  updateMonthRow,
} from '../api/ezcraft/tims/month';
import { TIMS_ATTENDANCE, TIMS_DAY } from '../api/ezcraft/screens';
import { inTransaction, type Writer, type WriteRow } from '../api/ezcraft/session/write';
import type { Session } from '../auth/login';
import { todayString } from '../core/clock';
import * as demo from '../demo/demoAttendance';
import { assignmentOn } from '../employee/assignment';
import type { Approver } from '../models/employee';
import type { AttendanceMonth, LeaveBalance, ProjectLine, TimsPerson } from '../models/attendance';
import { approverCandidates, approverColumns, type Candidate } from './approverRules';
import {
  addDays,
  addMonths,
  baseMinutes,
  calendarDaysOf,
  closingNotice,
  dayChoicesOf,
  draftWorkMinutes,
  fiscalYearOf,
  healthHoursOf,
  initialDraftFor,
  isAbsenceType,
  isOffDay,
  isSunday,
  kyotei36Of,
  leaveRanges,
  leaveTally,
  missingApplies,
  monthEnd,
  monthTotalsOf,
  nightMinutesOf,
  overMinutesOf,
  packBreaks,
  shiftMonth,
  slash,
  workTypeOf,
  type DayChoices,
  type DayDraft,
} from './timsRules';

export type { Project, WorkContent };

/** 勤務表を見る人（自分か、承認する上司） */
export type Viewer = { empNo: string; empClass: string };

/** 勤怠の社員の表に、ログインした人がいない */
export class NotInTimsError extends Error {
  constructor() {
    super('勤怠の社員の情報が見つかりませんでした。管理者に問い合わせてください。');
  }
}

/** ログインした人（勤怠の社員） */
export async function loadTimsMe(session: Session, today: string, options: { signal?: AbortSignal } = {}): Promise<TimsPerson> {
  if (session.demo) return demo.DEMO_TIMS_PERSON;
  const me = await fetchTimsPerson(session.username, today, TIMS_ATTENDANCE, options);
  if (!me) throw new NotInTimsError();
  return me;
}

/** 勤務表の月（ページの getWorkCalender）。empNo が自分でなければ、承認する人として読む */
export async function loadMonth(session: Session, empNo: string, month: string, today: string, viewer: Viewer, options: { signal?: AbortSignal } = {}): Promise<AttendanceMonth> {
  if (session.demo) return demo.demoMonth(month, today);
  const screen = TIMS_ATTENDANCE;
  const from = `${month}-01`;
  const to = monthEnd(month);
  const [person, [summary, prevSummary], records, { applies, furiApplies }, holidays, lsmart, specials, notices] = await Promise.all([
    fetchTimsPerson(empNo, today, screen, options),
    fetchMonthSummaries(empNo, [month, shiftMonth(month, -1)], screen, options),
    fetchMonthRecords(empNo, month, screen, options),
    fetchMonthApplies(empNo, month, screen, options),
    companyHolidays(options),
    fetchLsmartHolidays(month, screen, options),
    fetchSpecials(empNo, from, to, screen, options),
    viewer.empNo === empNo ? fetchAnnouncements(today, options) : Promise.resolve([]),
  ]);
  if (!person) throw new NotInTimsError();
  // 雇用区分は今日の所属で決める（ページの getEmp(empNo) と同じ。U-9）
  const empClass = assignmentOn(person, today).empClass;
  const days = calendarDaysOf({ month, empClass, retireDate: person.retireDate, companyHolidays: holidays, specials, records, applies, furiApplies, lsmartHolidays: lsmart });
  const open = summary.status === '' || summary.status === '却下';
  const isSelf = viewer.empNo === empNo;
  const closing = isSelf ? closingNotice(today, holidays) : null;
  return {
    person,
    month,
    days,
    summary,
    // 前の月の行がない、または前の月が承認済のときだけ押せる（ページの setupBtns）
    canApply: isSelf && open && (!prevSummary.exists || prevSummary.status === '承認済'),
    // 一般の人は、他人の勤務表を読むだけ（ページの showAttdDtl）
    readOnly: !open || (!isSelf && viewer.empClass.slice(0, 2) === '一般'),
    healthHours: healthHoursOf(month),
    notices: [...(closing ? [closing] : []), ...notices],
  };
}

// ---------------------------------------------------------------- 日の登録

export type DayForm = {
  person: TimsPerson;
  date: string;
  /** その日の勤務体系（承認済の振休を入れた物） */
  workType: string;
  /** 今日の雇用区分（ページと同じ。U-9） */
  empClass: string;
  /** 登録済みの行があるか（削除を出す） */
  exists: boolean;
  readOnly: boolean;
  /** 読み取りだけの理由 */
  readOnlyReason: string;
  choices: DayChoices;
  draft: DayDraft;
  copyFrom: string | null;
  /** 遅刻・早退の申請（勤務表の遅刻・早退の印になる） */
  lateLabels: string[];
};

const EMPTY_LINE: ProjectLine = { projectNo: '', projectName: '', contentId: '', contentName: '', telework: false, minutes: 0, remark: '' };

/** 日の登録の画面に出すもの（ページの frmAttendanceDtl_onInit L12669-13029） */
export async function loadDay(session: Session, empNo: string, date: string, today: string, viewer: Viewer, options: { signal?: AbortSignal } = {}): Promise<DayForm> {
  if (session.demo) return demo.demoDayForm(date, today);
  const screen = TIMS_DAY;
  const month = date.slice(0, 7);
  const [person, holidays, specials, furikyu, applies, record, lines, latest, [summary]] = await Promise.all([
    fetchTimsPerson(empNo, today, screen, options),
    companyHolidays(options),
    fetchSpecials(empNo, date, date, screen, options),
    fetchFurikyu(empNo, date, date, screen, options),
    fetchDayApplies(empNo, date, options),
    fetchDayRecord(empNo, date, options),
    fetchProjectLines(empNo, date, options),
    fetchLatestWorkedDate(empNo, date, addMonths(date, -3), options),
    fetchMonthSummaries(empNo, [month], TIMS_ATTENDANCE, options),
  ]);
  if (!person) throw new NotInTimsError();
  const empClass = assignmentOn(person, today).empClass;
  const workType = workTypeOf(date, empClass, isOffDay(date, holidays), specials, furikyu);
  const timeUnit = new Set(applies.filter((a) => a.timeUnit).map((a) => a.kind));
  const choices = dayChoicesOf(
    applies.map((a) => ({ ...BLANK_APPLY, kind: a.typeId === 115 ? '遅刻' : a.typeId === 116 ? '早退' : a.kind, tmFrom: a.tmFrom, tmTo: a.tmTo })),
    workType,
    timeUnit,
  );
  const draft = initialDraftFor(record, lines, choices);
  let readOnlyReason = '';
  if (summary.status !== '' && summary.status !== '却下') readOnlyReason = `この月の勤務表は${summary.status}です。`;
  else if (viewer.empNo !== empNo && viewer.empClass.slice(0, 2) === '一般') readOnlyReason = 'ほかの人の勤務表です。';
  else if (person.useStartDate && date < person.useStartDate) readOnlyReason = 'システムの利用開始日より前の日です。';
  return {
    person,
    date,
    workType,
    empClass,
    exists: record !== null,
    readOnly: readOnlyReason !== '',
    readOnlyReason,
    choices,
    draft,
    copyFrom: latest,
    lateLabels: choices.late.map((l) => `${l.kind === '遅刻申請' ? '遅刻' : '早退'}の申請 ${hhmmOrEmpty(l.time)}`.trim()),
  };
}

const BLANK_APPLY = {
  applyNo: 0,
  applyDate: '',
  applyTime: '',
  empNo: '',
  empName: '',
  title: '',
  from: '',
  to: null,
  transferDate: null,
  reason: '',
  remarks: '',
  status: '申請中' as const,
  approver1: null,
  approve1Date: null,
  approver2: null,
  approve2Date: null,
  comment: '',
  workType: '',
  deptCode: '',
  deptName: '',
};

function hhmmOrEmpty(m: number): string {
  return m ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : '';
}

/** 別の日から写す（ページの btnCopy L10766-10898）。休暇はそのまま、備考は空、終わって 1 か月を過ぎたプロジェクトは写さない */
export async function loadCopy(session: Session, empNo: string, from: string, target: string, current: DayDraft): Promise<DayDraft> {
  if (session.demo) return demo.demoCopy(from, current);
  const [record, lines, ends] = await Promise.all([
    fetchDayRecord(empNo, from),
    fetchProjectLines(empNo, from),
    fetchProjectEnds(addMonths(target, -1), addMonths(target, 1)),
  ]);
  const next: DayDraft = { ...current, start: 0, end: 0, breaks: packBreaks([]), lines: [], remarks: '' };
  if (record && record.end !== 0) {
    next.start = record.start;
    next.end = record.end;
  }
  if (record) next.breaks = packBreaks(record.breaks);
  next.lines = lines.filter((l) => {
    const end = ends.get(l.projectNo);
    return end !== undefined && target < addMonths(end, 1);
  });
  return next;
}

export async function findProject(session: Session, no: string, date: string): Promise<Project | null> {
  if (session.demo) return demo.demoProjects('').find((p) => p.no === no) ?? null;
  return findProjectOnServer(no, addMonths(date, -1), addMonths(date, 1));
}

export async function searchProjects(session: Session, query: string, date: string, options: { signal?: AbortSignal } = {}): Promise<Project[]> {
  if (session.demo) return demo.demoProjects(query);
  return searchProjectsOnServer(query, addMonths(date, -1), addMonths(date, 1), options);
}

let contentsCache: WorkContent[] | null = null;

export async function loadWorkContents(session: Session, options: { signal?: AbortSignal } = {}): Promise<WorkContent[]> {
  if (session.demo) return demo.DEMO_CONTENTS;
  if (!contentsCache) contentsCache = await fetchWorkContents(options);
  return contentsCache;
}

/** 登録を止める誤り（書く前の確かめで見つかったもの。題と文） */
export class DayRuleError extends Error {}

const DAY_TABLES = ['t_attendance', 't_attendance_log', 't_attd_work_details', 't_leave_setting', 't_attd_mon'];

/** 書き込みの記録の列（ページの update_dttm・update_id） */
function logColumns(session: Session, now: Date): WriteRow {
  return { update_dttm: nowStamp(now).compact, update_id: session.username };
}

/** 時刻の列（空は ''。ページは欄に文字がなければ '' を送る） */
const time = (m: number) => (m ? m : '');

/**
 * 日を登録する（ページの btnIns_onClick L10960-11093）。休暇1が全日の休暇・欠勤なら、出退勤・休憩・工数を空にして書く。
 * 確かめ（validateDay）と「休憩がありません」の確認は、画面が先にする
 */
export async function saveDay(session: Session, form: DayForm, draft: DayDraft, now: Date = new Date()): Promise<void> {
  if (session.demo) return demo.saveDemoDay(form, draft);
  const { person, date, workType, empClass } = form;
  const empNo = person.empNo;
  const fullDay = draft.leave1 !== '' && !draft.leave1TimeUnit;
  const d: DayDraft = fullDay ? { ...draft, start: 0, end: 0, breaks: packBreaks([]), lines: [] } : draft;
  const work = draftWorkMinutes(d);
  const base = baseMinutes(empClass);
  const screen = TIMS_DAY;
  await inTransaction(screen, DAY_TABLES, async (w) => {
    const read = { transId: w.transId };
    if (!fullDay) await checkTimedLeaves(empNo, date, d, read);
    // 代休の申請の休日出勤日なら、代休が付かない時間には減らせない（ページの daikyuChk）
    const compApplied = await hasTransferApply(empNo, date, ['代休'], read);
    if (compApplied && base > work) throw new DayRuleError('代休申請の元日のため代休が減る操作はできません。\n申請を取り消すか代休が付与される時間で再度登録してください。');

    const a = assignmentOn(person, todayString(now));
    const [n1, n2] = fullDay ? [0, 0] : nightMinutesOf(d.start, d.end, d.breaks);
    const row: WriteRow = {
      work_dt: slash(date),
      emp_no: empNo,
      emp_nm: person.name,
      dept_id: a.deptId,
      dept_nm: a.deptName,
      emp_class: empClass,
      work_tp: workType,
      work_ym: date.slice(0, 7).replace('-', ''),
      work_tm: d.start || d.end ? work : '',
      work_stt_tm: time(d.start),
      work_end_tm: time(d.end),
      break_tm: d.breaks.reduce((s, b) => s + (b.to - b.from), 0),
      over_tm: overMinutesOf(empClass, workType, work),
      over_night1: n1,
      over_night2: n2,
      leave_tp1: d.leave1,
      leave_tm_from1: 0,
      leave_tm_to1: 0,
      leave_tp2: '',
      leave_tm_from2: 0,
      leave_tm_to2: 0,
      leave_tm: 0,
      is_late: form.choices.late.some((l) => l.kind === '遅刻申請') ? 1 : 0,
      is_early_leave: form.choices.late.some((l) => l.kind === '早退申請') ? 1 : 0,
      is_holiday_work: workType.includes('休日') && d.leave1 !== '振休' ? 1 : 0,
      remarks: d.remarks,
    };
    d.breaks.forEach((b, i) => {
      row[`break_tm_from${i + 1}`] = time(b.from);
      row[`break_tm_to${i + 1}`] = time(b.to);
    });
    if (d.leave1TimeUnit) {
      row.leave_tm_from1 = time(d.leave1Span.from);
      row.leave_tm_to1 = time(d.leave1Span.to);
      row.leave_tm = d.leave1Span.to - d.leave1Span.from;
      if (d.leave2) {
        row.leave_tp2 = d.leave2;
        row.leave_tm_from2 = time(d.leave2Span.from);
        row.leave_tm_to2 = time(d.leave2Span.to);
        row.leave_tm = (row.leave_tm as number) + (d.leave2Span.to - d.leave2Span.from);
      }
    }
    // 休日に働いた時間（管理監督者は書かない。所定・法定休日でなければ列を送らず、前の値のまま。ページと同じ）
    if (!empClass.includes('管理監督者')) {
      if (workType.includes('所定休日')) row.holiday_work1 = work;
      else if (workType.includes('法定休日')) row.holiday_work2 = work;
    }
    await upsertDay(w, row, logColumns(session, now));

    if (fullDay) {
      await deleteProjectLines(w, empNo, date);
    } else {
      await replaceProjectLines(
        w,
        empNo,
        date,
        d.lines.map((l) => ({
          pk: '',
          work_dt: slash(date),
          emp_no: empNo,
          emp_nm: person.name,
          proj_no: l.projectNo,
          proj_nm: l.projectName,
          work_detail_id: l.contentId,
          work_detail: l.contentName,
          is_tw: l.telework ? 1 : 0,
          work_tm: l.minutes,
          remarks: l.remark,
        })),
      );
      // 休日に働いたら代休を付ける（ページの daikyuAdd。振出の日と、代休を申請済みの日は付け直さない）
      if (!compApplied && workType.includes('休日') && !(await isApprovedFuriSource(empNo, date, read))) {
        if (base <= work) await grantCompDay(w, empNo, date, compDayRow(person, date));
        else await removeCompDay(w, empNo, date);
      }
    }
    await manageCompDay(w, empNo, date, d, fullDay, base, work);
    await rebuildMonth(w, person, date.slice(0, 7), now);
  });
}

/** 代休の付与の行（ページの daikyuAdd。年度はページの暦年ではなく 4 月始まりの年度にする。U-17） */
function compDayRow(person: TimsPerson, date: string): WriteRow {
  const nextEnd = monthEnd(shiftMonth(date.slice(0, 7), 1));
  return {
    leave_set_id: '',
    fiscal_year: fiscalYearOf(date),
    emp_no: person.empNo,
    emp_nm: person.name,
    leave_tp: '代休',
    grant_dt: slash(date),
    expire_dt: slash(nextEnd),
    grant_days: 1,
    remaining: 1,
  };
}

/** 振休・代休を取った日の、代休の付与の始末（ページの daikyuManage L11844-11993） */
async function manageCompDay(w: Writer, empNo: string, date: string, d: DayDraft, fullDay: boolean, base: number, work: number): Promise<void> {
  const read = { transId: w.transId };
  if (d.leave1 === '振休') {
    await removeCompDay(w, empNo, date);
    return;
  }
  const source = await fetchCompDaySource(empNo, date, read);
  if (d.leave1 === '代休' && source) await markCompDay(w, empNo, source, true);
  if (fullDay || base <= work) return;
  if (await hasTransferApply(empNo, date, ['代休'], read)) throw new DayRuleError('代休を申請しているため代休を減らす操作はできません');
  await removeCompDay(w, empNo, date);
}

/** 時間休が、申請した時間を超えていないか（ページの leaveCheck L12286-12415） */
async function checkTimedLeaves(empNo: string, date: string, d: DayDraft, read: { transId: number }): Promise<void> {
  const applies = await fetchTimedApplies(empNo, date, read);
  if (applies.length === 0) return;
  const len = (s: { from: number; to: number }) => s.to - s.from;
  const over = '申請した時間を超えた休暇時間を選択しています。';
  if (d.leave1 && d.leave1 === d.leave2) {
    if (applies.length >= 2 && applies[0].kind !== applies[1].kind) throw new DayRuleError(`${d.leave1}は1つしか申請されていません。`);
    const a = [...applies].sort((x, y) => x.from - y.from);
    const inputs = [d.leave1Span, d.leave2Span].sort((x, y) => x.from - y.from);
    // ページは申請が 1 件だと例外になる（U-25）。ある分だけ比べる
    if (inputs.some((s, i) => a[i] && len(s) > len(a[i]))) throw new DayRuleError(over);
    return;
  }
  if (applies.length >= 2 && applies[0].kind === applies[1].kind) {
    if (Math.max(len(applies[0]), len(applies[1])) < len(d.leave1Span)) throw new DayRuleError(over);
    return;
  }
  for (const a of applies) {
    if (a.kind === d.leave1 && len(a) < len(d.leave1Span)) throw new DayRuleError(over);
    if (d.leave2 && a.kind === d.leave2 && len(a) < len(d.leave2Span)) throw new DayRuleError(over);
  }
}

/** 日を消す（ページの btnDel_onClick L10900-10958） */
export async function deleteDay(session: Session, form: DayForm, now: Date = new Date()): Promise<void> {
  if (session.demo) return demo.deleteDemoDay(form.date);
  const { person, date } = form;
  const empNo = person.empNo;
  await inTransaction(TIMS_DAY, DAY_TABLES, async (w) => {
    const read = { transId: w.transId };
    if (await hasTransferApply(empNo, date, ['代休', '振休'], read)) {
      throw new DayRuleError('代休申請又は振休申請の元日のため削除はできません。\n申請を取り消してから削除をしてください。');
    }
    await deleteDayRow(w, empNo, date, logColumns(session, now));
    await deleteProjectLines(w, empNo, date);
    // ページは月の集計のあとで代休を消し、付与の数を 1 引き直す。ここでは先に消してから数える（同じ結果で、付与がない日に引きすぎない）
    await removeCompDay(w, empNo, date);
    await rebuildMonth(w, person, date.slice(0, 7), now);
  });
}

// ---------------------------------------------------------------- 月の集計と休暇の残り

/** 休暇の残り（ページの leaveMan3。kind は 有休・リフレッシュ休暇・介護休暇・看護休暇） */
export async function computeLeaveBalance(person: TimsPerson, kind: string, baseDate: string, options: { transId?: number; signal?: AbortSignal } = {}): Promise<LeaveBalance> {
  const screen = TIMS_ATTENDANCE;
  const last = await fetchLastApprovedMonth(person.empNo, screen, options);
  const ranges = leaveRanges(baseDate, last, person.useStartDate);
  const inputs = await fetchLeaveInputs(person.empNo, kind, baseDate, ranges.fiscalYear, ranges.use, ranges.apply, screen, options);
  return { kind, ...leaveTally(baseDate, inputs.grants, inputs.uses, inputs.applies, ranges.apply) };
}

export async function loadLeaveBalance(session: Session, person: TimsPerson, kind: string, baseDate: string, options: { signal?: AbortSignal } = {}): Promise<LeaveBalance> {
  if (session.demo) return demo.demoLeave(kind);
  return computeLeaveBalance(person, kind, baseDate, options);
}

/**
 * 月の集計を書き直す（ページの attdMonUpsert）。同じトランザクションの中で日の行を読み直して数える。
 * 36 協定の時間も一緒に書く（ページは勤務表を見るたびに書く。ここでは見るだけでは書かない）
 */
export async function rebuildMonth(w: Writer, person: TimsPerson, month: string, now: Date = new Date()): Promise<void> {
  const screen = TIMS_ATTENDANCE;
  const read = { transId: w.transId };
  const [records, balance, compGave] = await Promise.all([
    fetchMonthRecords(person.empNo, month, screen, read),
    computeLeaveBalance(person, '有休', `${month}-01`, read),
    countCompDaysGranted(person.empNo, month, screen, read),
  ]);
  const a = assignmentOn(person, todayString(now));
  await upsertMonth(w, {
    work_ym: Number(month.replace('-', '')),
    emp_no: person.empNo,
    emp_nm: person.name,
    dept_id: a.deptId,
    dept_nm: a.deptName,
    emp_class: a.empClass,
    paid_leave_remaining: balance.remainingDays,
    paid_leave_remaining_tm: balance.remainingMinutes,
    comp_day_gave: compGave,
    val36kyotei: kyotei36Of(month, records),
    ...monthTotalsOf(records),
  });
}

// ---------------------------------------------------------------- 勤務表申請

export async function loadApproverCandidates(session: Session, applicant: TimsPerson, date: string, viewer: TimsPerson): Promise<Candidate[]> {
  if (session.demo) return demo.DEMO_APPROVERS;
  const pool = await fetchApproverPool();
  return approverCandidates(pool, applicant, date, viewer.isAdmin || viewer.dataAll);
}

/** 勤務表申請の結果（承認者へのメールが送れたか） */
export type ApplyResult = { applyNo: number; mailed: boolean };

/**
 * 勤務表を申請する（ページの btnApply_onClick → chkAttdApply → attdApply.apply）。
 * 確かめ（未登録の日・要る申請）、空いている休日の行の補い、使わなかった代休の戻し、申請番号、月の行の更新を1つのトランザクションで書き、
 * そのあとで第1承認者に承認依頼のメールを送る
 */
export async function applyMonth(session: Session, month: AttendanceMonth, first: Approver, second: Approver | null, now: Date = new Date()): Promise<ApplyResult> {
  if (session.demo) return demo.applyDemoMonth(month.month);
  const { person } = month;
  const empNo = person.empNo;
  const ym = month.month;
  if (month.summary.status !== '' && month.summary.status !== '却下') throw new DayRuleError(`既に ${month.summary.status.slice(0, 2)} されています`);
  if (month.days.some((d) => d.label.includes('未登録'))) throw new DayRuleError('未登録の日があります');
  const screen = TIMS_ATTENDANCE;
  const stamp = nowStamp(now);
  const today = stamp.date.replace(/\//g, '-');
  const applyNo = await inTransaction(screen, ['t_attendance', 't_attd_mon', 't_attd_mon_apply_no', 't_leave_setting'], async (w) => {
    const read = { transId: w.transId };
    const a = assignmentOn(person, today);
    const empClass = month.summary.empClass || a.empClass;
    // 空いている休日・退職後・休職の日に行を補う（ページの chkWorkTp。work_ym はページの 'yyyy/mm' ではなく 'yyyymm' で書く。U-12）
    const existing = new Map((await fetchMonthRecords(empNo, ym, screen, read)).map((r) => [r.date, r]));
    const fill: WriteRow[] = [];
    for (const day of month.days) {
      const r = existing.get(day.date);
      let workType: string | null = null;
      if (person.retireDate !== null && person.retireDate < day.date) workType = '退職';
      else if (isAbsenceType(day.workType)) workType = day.workType;
      else if (day.offDay && (!r || r.end === 0)) workType = (empClass === '管理監督者' ? '監督' : '一般') + (isSunday(day.date) ? '・法定休日' : '・所定休日');
      if (!workType) continue;
      fill.push({
        work_dt: slash(day.date),
        emp_no: empNo,
        emp_nm: person.name,
        dept_id: month.summary.deptId || a.deptId,
        dept_nm: month.summary.deptName || a.deptName,
        emp_class: empClass,
        work_ym: ym.replace('-', ''),
        work_tp: workType,
      });
    }
    if (fill.length > 0) await w.upsert('t_attendance', fill);
    if (!month.summary.exists) {
      await insertMonthRow(w, { work_ym: Number(ym.replace('-', '')), emp_no: empNo, emp_nm: person.name, dept_id: a.deptId, dept_nm: a.deptName, emp_class: a.empClass });
    }
    // 要る申請がそろっているか（ページの chkApply）
    const records = await fetchMonthRecords(empNo, ym, screen, read);
    const { applies, furiApplies } = await fetchMonthApplies(empNo, ym, screen, read);
    const missing = missingApplies(records, applies, furiApplies);
    if (missing.length > 0) throw new DayRuleError(missing.join('\n'));
    // 使わなかった代休を戻す（ページの setNoUsedBack。却下のあとの出し直しでも、使った代休は戻さない）
    const from = `${ym}-01`;
    const to = monthEnd(ym);
    for (const ap of applies) {
      if (ap.kind !== '代休' || !ap.transferDate) continue;
      let unused = false;
      for (let day = ap.from < from ? from : ap.from; day <= (ap.to ?? ap.from) && day <= to; day = addDays(day, 1)) {
        const r = records.find((x) => x.date === day);
        if (!r || (r.leave1 !== '代休' && r.leave2 !== '代休')) unused = true;
      }
      if (unused) await markCompDay(w, empNo, ap.transferDate, false, fiscalYearOf(from));
    }
    const no = (await fetchMonthApplyNo(empNo, ym, screen, read)) ?? (await takeMonthApplyNo(w, empNo, ym));
    const affected = await updateMonthRow(w, empNo, ym, {
      apply_no: no,
      apply_dt: stamp.date,
      apply_tm: stamp.time,
      apply_status: '申請中',
      ...approverColumns(first, second),
      approve_dt1: '',
      approve_dt2: '',
      comment: '',
    });
    if (affected === 0) throw new DayRuleError('勤務表の月の行が見つかりませんでした。');
    return no;
  });
  const mailed = await mailMonthApply(person, applyNo, stamp, first);
  return { applyNo, mailed };
}

/** 勤務表申請の承認依頼のメール（ページの mailObjForApply。第1承認者だけ） */
async function mailMonthApply(person: TimsPerson, applyNo: number, stamp: { date: string; time: string }, first: Approver): Promise<boolean> {
  try {
    const target = await fetchTimsPerson(first.empNo, stamp.date.replace(/\//g, '-'), TIMS_ATTENDANCE);
    if (!target?.email) return false;
    const name = person.name;
    const lines = [
      `${name} 様から「勤務表申請」の申請がありました。`,
      `申請番号：${applyNo}`,
      `タイトル：${stamp.date}_${name}_勤務表`,
      `申請者：${name}`,
      '申請書タイプ：勤務表申請',
      `申請日時：${stamp.date} ${stamp.time}`,
      '備考：',
      `URL：${timsUrl('frmAttendance', `apply_no=${applyNo}&mode=approve&emp_no=${person.empNo}`)}`,
    ];
    await sendTimsMail({ to: [target.email], cc: [], subject: '【L-TiMS】承認依頼のお知らせ [勤務表申請]', text: lines.join('\n\n') }, TIMS_ATTENDANCE);
    return true;
  } catch {
    return false;
  }
}

export { EMPTY_LINE };

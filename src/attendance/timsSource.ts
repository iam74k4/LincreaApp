// 勤怠 TiMS の勤務表と日の登録を、どこから読み・どこへ書くか（いまは EZCraft の内部の口。src/server/ezcraft/tims/）。
// 読み先を替えるときは、このファイルだけを替える。審査用のデモは、サーバーに聞かずに見本を返す（src/demo/demoAttendance.ts）。
//
// 書き込みの順と書く列は、今のページ（frmAttendanceDtl の btnIns・btnDel、frmAttendance の btnApply）と同じ。
// ただしページと違い、1 つのトランザクションにまとめる（ページは勤務表申請をトランザクションなしで書く）。
// ページの誤りを直した所は、その場所に書いた（private/specs/tims-attendance.md の U-xx）。
import { fetchApproverPool } from '../server/ezcraft/tims/approvers';
import { companyHolidays, fetchFurikyu, fetchSpecials, fetchTimsPerson, nowStamp, sendTimsMail, TIMS_TABLES, timsUrl } from '../server/ezcraft/tims/common';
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
} from '../server/ezcraft/tims/day';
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
  fillMonthDays,
  insertMonthRow,
  startMonthApply,
  takeMonthApplyNo,
} from '../server/ezcraft/tims/month';
import { CanceledError } from '../server/http';
import { TIMS_ATTENDANCE, TIMS_DAY } from '../server/ezcraft/screens';
import { inTransaction, type Writer } from '../server/ezcraft/session/write';
import type { Session } from '../auth/login';
import { todayString } from '../core/clock';
import * as demo from '../demo/demoAttendance';
import { assignmentOn } from '../employee/assignment';
import type { Approver } from '../models/employee';
import type { AttendanceMonth, LeaveBalance, MonthDayFill, ProjectLine, TimsPerson } from '../models/attendance';
import { requestMail } from '../apply/applyRules';
import { approverCandidates, type Candidate } from './approverRules';
import {
  addDays,
  addMonths,
  baseMinutes,
  calendarDaysOf,
  closingNotice,
  compDayGrantOf,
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

/**
 * ログインした人を、ログインのあいだ日ごとに覚える（勤怠の画面は開くたび・戻るたびに読むので、2回目から待たない）。
 * セッションごとに持つので、ログアウトしてほかの人が入っても混ざらない
 */
const meCache = new WeakMap<Session, Map<string, Promise<TimsPerson | null>>>();

function cachedMe(session: Session, today: string): Promise<TimsPerson | null> {
  let byDay = meCache.get(session);
  if (!byDay) meCache.set(session, (byDay = new Map()));
  let me = byDay.get(today);
  if (!me) {
    // 画面を閉じても読み終える（ほかの画面も同じ結果を待つので、取り消さない）
    me = fetchTimsPerson(session.username, today, TIMS_ATTENDANCE);
    byDay.set(today, me);
    const days = byDay;
    me.then(
      (p) => (p ? undefined : days.delete(today)),
      () => days.delete(today),
    );
  }
  return me;
}

/** 画面を閉じたら待つのをやめる（読み取りは続ける） */
function untilAborted<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(new CanceledError());
  return new Promise((resolve, reject) => {
    const stop = () => reject(new CanceledError());
    signal.addEventListener('abort', stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** 勤怠の社員を読む。自分なら覚えた物を使う */
function personOf(session: Session, empNo: string, today: string, screen: Parameters<typeof fetchTimsPerson>[2], options: { signal?: AbortSignal }): Promise<TimsPerson | null> {
  return empNo === session.username ? untilAborted(cachedMe(session, today), options.signal) : fetchTimsPerson(empNo, today, screen, options);
}

/** ログインした人（勤怠の社員） */
export async function loadTimsMe(session: Session, today: string, options: { signal?: AbortSignal } = {}): Promise<TimsPerson> {
  if (session.demo) return demo.DEMO_TIMS_PERSON;
  const me = await untilAborted(cachedMe(session, today), options.signal);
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
    personOf(session, empNo, today, screen, options),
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
    personOf(session, empNo, today, screen, options),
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
  await inTransaction(TIMS_DAY, TIMS_TABLES.day, async (w) => {
    const read = { transId: w.transId };
    // 申請の表（t_work_apply）はここで書かないので、使う読み取りを先にまとめて並べて送る
    const [timedApplies, compApplied, furiSource, compSource] = await Promise.all([
      fullDay ? Promise.resolve([]) : fetchTimedApplies(empNo, date, read),
      hasTransferApply(empNo, date, ['代休'], read),
      isApprovedFuriSource(empNo, date, read),
      fetchCompDaySource(empNo, date, read),
    ]);
    if (!fullDay) checkTimedLeaves(timedApplies, d);
    // 代休の申請の休日出勤日なら、代休が付かない時間には減らせない（ページの daikyuChk）
    if (compApplied && base > work) throw new DayRuleError('代休申請の元日のため代休が減る操作はできません。\n申請を取り消すか代休が付与される時間で再度登録してください。');

    const a = assignmentOn(person, todayString(now));
    const [n1, n2] = fullDay ? [0, 0] : nightMinutesOf(d.start, d.end, d.breaks);
    // 休日に働いた時間（管理監督者は書かない。所定・法定休日でなければ書かず、前の値のまま。ページと同じ）
    const holidayKind = empClass.includes('管理監督者') ? null : workType.includes('所定休日') ? 1 : workType.includes('法定休日') ? 2 : null;
    await upsertDay(
      w,
      {
        date,
        empNo,
        empName: person.name,
        deptId: a.deptId,
        deptName: a.deptName,
        empClass,
        workType,
        workMinutes: d.start || d.end ? work : null,
        start: d.start,
        end: d.end,
        breaks: d.breaks,
        overMinutes: overMinutesOf(empClass, workType, work),
        night1: n1,
        night2: n2,
        leave1: d.leave1,
        timedLeaves: d.leave1TimeUnit ? { leave1Span: d.leave1Span, leave2: d.leave2, leave2Span: d.leave2Span } : null,
        isLate: form.choices.late.some((l) => l.kind === '遅刻申請'),
        isEarlyLeave: form.choices.late.some((l) => l.kind === '早退申請'),
        isHolidayWork: workType.includes('休日') && d.leave1 !== '振休',
        remarks: d.remarks,
        holidayWork: holidayKind ? { kind: holidayKind, minutes: work } : null,
      },
      { userId: session.username, at: now },
    );

    if (fullDay) {
      await deleteProjectLines(w, empNo, date);
    } else {
      await replaceProjectLines(w, { empNo, empName: person.name, date }, d.lines);
      // 休日に働いたら代休を付ける（ページの daikyuAdd。振出の日と、代休を申請済みの日は付け直さない）
      if (!compApplied && workType.includes('休日') && !furiSource) {
        if (base <= work) await grantCompDay(w, compDayGrantOf(empNo, person.name, date));
        else await removeCompDay(w, empNo, date);
      }
    }
    await manageCompDay(w, empNo, date, d, compSource, fullDay, base, work);
    await rebuildMonth(w, person, date.slice(0, 7), now);
  });
}

/**
 * 振休・代休を取った日の、代休の付与の始末（ページの daikyuManage L11844-11993）。source はその日の代休の申請の元の日。
 * ページはここで「代休を申請しているか」をもう一度読んで止めるが、その場合は saveDay の始めで止まっているので読まない
 */
async function manageCompDay(w: Writer, empNo: string, date: string, d: DayDraft, source: string | null, fullDay: boolean, base: number, work: number): Promise<void> {
  if (d.leave1 === '振休') {
    await removeCompDay(w, empNo, date);
    return;
  }
  if (d.leave1 === '代休' && source) await markCompDay(w, empNo, source, true);
  if (fullDay || base <= work) return;
  await removeCompDay(w, empNo, date);
}

/** 時間休が、申請した時間を超えていないか（ページの leaveCheck L12286-12415） */
function checkTimedLeaves(applies: Awaited<ReturnType<typeof fetchTimedApplies>>, d: DayDraft): void {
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
  await inTransaction(TIMS_DAY, TIMS_TABLES.day, async (w) => {
    const read = { transId: w.transId };
    if (await hasTransferApply(empNo, date, ['代休', '振休'], read)) {
      throw new DayRuleError('代休申請又は振休申請の元日のため削除はできません。\n申請を取り消してから削除をしてください。');
    }
    await deleteDayRow(w, empNo, date, { userId: session.username, at: now });
    await deleteProjectLines(w, empNo, date);
    // ページは月の集計のあとで代休を消し、付与の数を 1 引き直す。ここでは先に消してから数える（同じ結果で、付与がない日に引きすぎない）
    await removeCompDay(w, empNo, date);
    await rebuildMonth(w, person, date.slice(0, 7), now);
  });
}

// ---------------------------------------------------------------- 月の集計と休暇の残り

/**
 * 休暇の残り（ページの leaveMan3。kind は 有休・リフレッシュ休暇・介護休暇・看護休暇）。
 * lastApproved: 最後に承認された月を読んであれば渡す（いくつもの種類をまとめて数えるとき、同じ物を何度も読まない）
 */
export async function computeLeaveBalance(
  person: TimsPerson,
  kind: string,
  baseDate: string,
  options: { transId?: number; signal?: AbortSignal } = {},
  lastApproved?: Promise<Awaited<ReturnType<typeof fetchLastApprovedMonth>>>,
): Promise<LeaveBalance> {
  const screen = TIMS_ATTENDANCE;
  const last = await (lastApproved ?? fetchLastApprovedMonth(person.empNo, screen, options));
  const ranges = leaveRanges(baseDate, last, person.useStartDate);
  const inputs = await fetchLeaveInputs(person.empNo, kind, baseDate, ranges.fiscalYear, ranges.use, ranges.apply, screen, options);
  return { kind, ...leaveTally(baseDate, inputs.grants, inputs.uses, inputs.applies, ranges.apply) };
}

/**
 * 月の集計を書き直す（ページの attdMonUpsert）。同じトランザクションの中で日の行を読み直して数える。
 * 36 協定の時間も一緒に書く（ページは勤務表を見るたびに書く。ここでは見るだけでは書かない）
 */
/** いくつもの種類の休暇の残り（最後に承認された月は 1 回だけ読む） */
export async function computeLeaveBalances(person: TimsPerson, kinds: readonly string[], baseDate: string, options: { transId?: number; signal?: AbortSignal } = {}): Promise<LeaveBalance[]> {
  if (kinds.length === 0) return [];
  const last = fetchLastApprovedMonth(person.empNo, TIMS_ATTENDANCE, options);
  return Promise.all(kinds.map((k) => computeLeaveBalance(person, k, baseDate, options, last)));
}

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
    month,
    empNo: person.empNo,
    empName: person.name,
    deptId: a.deptId,
    deptName: a.deptName,
    empClass: a.empClass,
    paidLeaveRemaining: { days: balance.remainingDays, minutes: balance.remainingMinutes },
    compDaysGranted: compGave,
    kyotei36: kyotei36Of(month, records),
    totals: monthTotalsOf(records),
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
  const applyNo = await inTransaction(screen, TIMS_TABLES.monthApply, async (w) => {
    const read = { transId: w.transId };
    const a = assignmentOn(person, today);
    const empClass = month.summary.empClass || a.empClass;
    // 空いている休日・退職後・休職の日に行を補う（ページの chkWorkTp）
    const existing = new Map((await fetchMonthRecords(empNo, ym, screen, read)).map((r) => [r.date, r]));
    const fill: MonthDayFill[] = [];
    for (const day of month.days) {
      const r = existing.get(day.date);
      let workType: string | null = null;
      if (person.retireDate !== null && person.retireDate < day.date) workType = '退職';
      else if (isAbsenceType(day.workType)) workType = day.workType;
      else if (day.offDay && (!r || r.end === 0)) workType = (empClass === '管理監督者' ? '監督' : '一般') + (isSunday(day.date) ? '・法定休日' : '・所定休日');
      if (!workType) continue;
      fill.push({
        date: day.date,
        empNo,
        empName: person.name,
        deptId: month.summary.deptId || a.deptId,
        deptName: month.summary.deptName || a.deptName,
        empClass,
        workType,
      });
    }
    await fillMonthDays(w, fill);
    if (!month.summary.exists) {
      await insertMonthRow(w, { month: ym, empNo, empName: person.name, deptId: a.deptId, deptName: a.deptName, empClass: a.empClass });
    }
    // 要る申請がそろっているか（ページの chkApply）
    // 日の行は補ったあとで読む。申請と申請番号は、それと並べて読む
    const [records, { applies, furiApplies }, knownNo] = await Promise.all([
      fetchMonthRecords(empNo, ym, screen, read),
      fetchMonthApplies(empNo, ym, screen, read),
      fetchMonthApplyNo(empNo, ym, screen, read),
    ]);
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
    const no = knownNo ?? (await takeMonthApplyNo(w, empNo, ym));
    const affected = await startMonthApply(w, empNo, ym, { applyNo: no, applied: stamp, first, second });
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
    const facts = { applyNo, kind: '勤務表', title: `${stamp.date}_${name}_勤務表`, empName: name, applyDate: stamp.date, applyTime: stamp.time, remarks: '', comment: '' };
    const mail = requestMail(facts, timsUrl('frmAttendance', `apply_no=${applyNo}&mode=approve&emp_no=${person.empNo}`));
    await sendTimsMail({ to: [target.email], cc: [], ...mail }, TIMS_ATTENDANCE);
    return true;
  } catch {
    return false;
  }
}

export { EMPTY_LINE };

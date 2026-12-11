// 勤務表の月を読む（ページの frmAttendance の getWorkCalender と、トップのお知らせ）、休暇の残りを数えるための行を読む（leaveMan3）。
// SQL はページと同じ表・同じ条件。読む本数を減らすため、並べて送る。計算は src/attendance/timsRules.ts。
import type { DatedProjectLine, DayRecord, MonthDayFill, MonthHead, MonthSummary, Stamp, TimsNotice, WorkApply } from '../../../models/attendance';
import type { Approver } from '../../../models/employee';
import { TIMS_TOP } from '../screens';
import { getData, ShapeError, type RunScreen } from '../session/client';
import { sql } from '../session/sql';
import type { Writer, WriteRow } from '../session/write';
import { calendarDateOf, countOf, textOf } from '../values';
import { approverColumns, monthRange, slash, toDayRecord, toMonthSummary, toWorkApply, ymNumber, type ReadOptions } from './common';

/** その月の日の行（テレワークの印つき。ページの getAttd L8645-8804）。月の集計を書き直すときは、日付で探す（U-12） */
export async function fetchMonthRecords(empNo: string, month: string, screen: RunScreen, options: ReadOptions = {}): Promise<DayRecord[]> {
  const { from, to } = monthRange(month);
  const { rows } = await getData(
    sql`select t1.*, t2.is_tw from (select * from t_attendance where emp_no = ${empNo} and work_dt between ${from} and ${to}) t1
      left join (select work_dt, emp_no, SUM(is_tw) as is_tw from t_attd_work_details where emp_no = ${empNo} and work_dt between ${from} and ${to} group by work_dt, emp_no) t2
      on t1.work_dt = t2.work_dt and t1.emp_no = t2.emp_no order by t1.work_dt`,
    { screen, ...options },
  );
  return rows.flatMap((r) => toDayRecord(r) ?? []);
}

/** その月の工数（日付の順、同じ日は pk の順。ページの勤務表の「工数」タブの一覧と同じ表） */
export async function fetchMonthLines(empNo: string, month: string, screen: RunScreen, options: ReadOptions = {}): Promise<DatedProjectLine[]> {
  const { from, to } = monthRange(month);
  const { rows } = await getData(
    sql`select work_dt, proj_no, proj_nm, work_detail_id, work_detail, is_tw, remarks, work_tm from t_attd_work_details
      where emp_no = ${empNo} and work_dt between ${from} and ${to} order by work_dt, pk`,
    { screen, ...options },
  );
  return rows.flatMap((r) => {
    const date = calendarDateOf(r.work_dt);
    if (!date) return [];
    return [
      {
        date,
        projectNo: textOf(r.proj_no),
        projectName: textOf(r.proj_nm),
        contentId: textOf(r.work_detail_id),
        contentName: textOf(r.work_detail),
        telework: countOf(r.is_tw) > 0,
        minutes: countOf(r.work_tm),
        remark: textOf(r.remarks) === 'null' ? '' : textOf(r.remarks),
      },
    ];
  });
}

/** その月にかかる申請（取消・却下を除く）と、振出の日がその月にある振休（ページの getWkApply・getWkApplyFurikyu） */
export async function fetchMonthApplies(empNo: string, month: string, screen: RunScreen, options: ReadOptions = {}) {
  const { from, to } = monthRange(month);
  const [applies, furi] = await Promise.all([
    getData(
      sql`select * from t_work_apply where emp_no = ${empNo} and (dt_from <= ${to} and (CASE WHEN dt_to IS NULL THEN dt_from ELSE dt_to END) >= ${from})
        and apply_status <> '取消' and apply_status <> '却下' order by dt_from`,
      { screen, ...options },
    ),
    getData(
      sql`select * from t_work_apply where emp_no = ${empNo} and transfer_dt between ${from} and ${to} and apply_tp = '振休'
        and apply_status <> '取消' and apply_status <> '却下' order by dt_from`,
      { screen, ...options },
    ),
  ]);
  return { applies: applies.rows.flatMap((r) => toWorkApply(r) ?? []), furiApplies: furi.rows.flatMap((r) => toWorkApply(r) ?? []) };
}

/** その月と前の月の集計（t_attd_mon）。行がなければ exists: false */
export async function fetchMonthSummaries(empNo: string, months: readonly string[], screen: RunScreen, options: ReadOptions = {}): Promise<MonthSummary[]> {
  const { rows } = await getData(sql`select * from t_attd_mon where emp_no = ${empNo} and work_ym in (${months.map(ymNumber)})`, { screen, ...options });
  return months.map((m) => toMonthSummary(rows.find((r) => countOf(r.work_ym) === ymNumber(m))));
}

/** L-SMART Holiday の日 */
export async function fetchLsmartHolidays(month: string, screen: RunScreen, options: ReadOptions = {}): Promise<Set<string>> {
  const { from, to } = monthRange(month);
  const { rows } = await getData(sql`select lsmart_holiday from t_lsmart_holiday where lsmart_holiday between ${from} and ${to}`, { screen, ...options });
  return new Set(rows.flatMap((r) => calendarDateOf(r.lsmart_holiday) ?? []));
}

/** 会社のお知らせ（t_announcement。トップの getAnnouncement の 3。表示する日数を過ぎた物は出さない） */
export async function fetchAnnouncements(today: string, options: ReadOptions = {}): Promise<TimsNotice[]> {
  const day = slash(today);
  const { rows } = await getData(
    sql`SELECT announcement_class, announcement_date, announcement_days, announcement FROM t_announcement
      WHERE announcement_date <= ${day} AND announcement_limitDate >= ${day} ORDER BY announcement_date DESC, announcement_no DESC`,
    { screen: TIMS_TOP, ...options },
  );
  return rows.flatMap((r): TimsNotice[] => {
    const date = calendarDateOf(r.announcement_date);
    const text = textOf(r.announcement);
    if (!date || !text) return [];
    const limit = countOf(r.announcement_days);
    const age = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
    if (limit > 0 && age > limit) return [];
    return [{ kind: textOf(r.announcement_class), date, text }];
  });
}

/** 承認済の勤務表の最後の月（'YYYY-MM'。なければ null） */
export async function fetchLastApprovedMonth(empNo: string, screen: RunScreen, options: ReadOptions = {}): Promise<string | null> {
  const { rows } = await getData(sql`select max(work_ym) as lastMon from t_attd_mon where emp_no = ${empNo} and apply_status = '承認済'`, { screen, ...options });
  const last = textOf(rows[0]?.lastMon);
  return /^\d{6}$/.test(last) ? `${last.slice(0, 4)}-${last.slice(4)}` : null;
}

export type LeaveInputs = {
  grants: { expire: string; grantDays: number; grantHours: number }[];
  uses: { date: string; kind: string; minutes: number }[];
  applies: WorkApply[];
};

/**
 * 休暇の残りを数える行（ページの leaveMan3 の getLeaveSet・getAttd・getApply）。
 * kind は 有休・リフレッシュ休暇・介護休暇・看護休暇（前方一致で時間単位も含む）。期間は 'YYYY-MM-DD'
 */
export async function fetchLeaveInputs(
  empNo: string,
  kind: string,
  baseDate: string,
  fiscalYear: number,
  use: { from: string; to: string } | null,
  apply: { from: string; to: string },
  screen: RunScreen,
  options: ReadOptions = {},
): Promise<LeaveInputs> {
  const like = `${kind}%`;
  const [grants, uses, applies] = await Promise.all([
    getData(
      sql`select (carry_over + grant_days) as grant_days, (carry_over_tm + grant_tm) as grant_tm, expire_dt from t_leave_setting
        where fiscal_year = ${fiscalYear} and emp_no = ${empNo} and leave_tp like ${like} and leave_tp not like '%時間単位%'
        and grant_dt <= ${slash(baseDate)} order by expire_dt, leave_set_id`,
      { screen, ...options },
    ),
    use
      ? getData(
          sql`select work_dt, leave_tp1 as leave_tp, (leave_tm_to1 - leave_tm_from1) as use_tm from t_attendance where work_dt between ${slash(use.from)} and ${slash(use.to)}
            and emp_no = ${empNo} and leave_tp1 like ${like} and leave_tp1 <> ''
            union all select work_dt, leave_tp2 as leave_tp, (leave_tm_to2 - leave_tm_from2) as use_tm from t_attendance where work_dt between ${slash(use.from)} and ${slash(use.to)}
            and emp_no = ${empNo} and leave_tp2 like ${like} and leave_tp2 <> '' order by work_dt`,
          { screen, ...options },
        )
      : Promise.resolve({ rows: [] }),
    getData(
      sql`select * from t_work_apply where emp_no = ${empNo} and (dt_from <= ${slash(apply.to)} and (CASE WHEN dt_to IS NULL THEN dt_from ELSE dt_to END) >= ${slash(apply.from)})
        and apply_tp like ${like} and apply_status in ('申請中', '承認済') order by dt_from`,
      { screen, ...options },
    ),
  ]);
  return {
    grants: grants.rows.map((r) => ({ expire: calendarDateOf(r.expire_dt) ?? '9999-12-31', grantDays: countOf(r.grant_days), grantHours: countOf(r.grant_tm) })),
    uses: uses.rows.flatMap((r) => {
      const date = calendarDateOf(r.work_dt);
      return date ? [{ date, kind: textOf(r.leave_tp), minutes: countOf(r.use_tm) }] : [];
    }),
    applies: applies.rows.flatMap((r) => toWorkApply(r) ?? []),
  };
}

/** その月に付与された代休の数（月の集計の comp_day_gave） */
export async function countCompDaysGranted(empNo: string, month: string, screen: RunScreen, options: ReadOptions = {}): Promise<number> {
  const { from, to } = monthRange(month);
  const { rows } = await getData(
    sql`select COUNT(*) as cnt from t_leave_setting where emp_no = ${empNo} and leave_tp = '代休' and grant_dt >= ${from} and grant_dt <= ${to}`,
    { screen, ...options },
  );
  return countOf(rows[0]?.cnt);
}

// ---------------------------------------------------------------- 勤務表申請（ページの attdApply.apply L6241-6451）

/** その月の勤務表申請の番号（却下のあとの出し直しは同じ番号）。なければ null */
export async function fetchMonthApplyNo(empNo: string, month: string, screen: RunScreen, options: ReadOptions = {}): Promise<number | null> {
  const { rows } = await getData(sql`SELECT apply_no FROM t_attd_mon_apply_no where emp_no = ${empNo} and work_ym = ${ymNumber(month)}`, { screen, ...options });
  const no = countOf(rows[0]?.apply_no);
  return no > 0 ? no : null;
}

/** 勤務表申請の番号を採る（t_attd_mon_apply_no に入れて、採番の値） */
export async function takeMonthApplyNo(w: Writer, empNo: string, month: string): Promise<number> {
  const result = await w.insert('t_attd_mon_apply_no', [{ work_ym: ymNumber(month), emp_no: empNo }]);
  if (!result.autoNum) throw new ShapeError();
  return result.autoNum;
}

/** 勤務表申請の列を月の集計の行に書く（行は work_ym と emp_no で決める）。書き直した行の数 */
export async function startMonthApply(
  w: Writer,
  empNo: string,
  month: string,
  a: { applyNo: number; applied: Stamp; first: Approver; second: Approver | null },
): Promise<number> {
  const row: WriteRow = {
    apply_no: a.applyNo,
    apply_dt: a.applied.date,
    apply_tm: a.applied.time,
    apply_status: '申請中',
    ...approverColumns(a.first, a.second),
    approve_dt1: '',
    approve_dt2: '',
    comment: '',
  };
  const result = await w.update('t_attd_mon', row, sql`work_ym = ${ymNumber(month)} and emp_no = ${empNo}`);
  return result.affectedRows;
}

/** 月の集計の行がなければ作る（ページの insAtttMonIfNot） */
export async function insertMonthRow(w: Writer, head: MonthHead): Promise<void> {
  await w.insert('t_attd_mon', [
    { work_ym: ymNumber(head.month), emp_no: head.empNo, emp_nm: head.empName, dept_id: head.deptId, dept_nm: head.deptName, emp_class: head.empClass },
  ]);
}

/** 空いている休日・退職後・休職の日に行を補う（ページの chkWorkTp。work_ym はページの 'yyyy/mm' ではなく 'yyyymm' で書く。U-12） */
export async function fillMonthDays(w: Writer, days: readonly MonthDayFill[]): Promise<void> {
  if (days.length === 0) return;
  await w.upsert(
    't_attendance',
    days.map((d) => ({
      work_dt: slash(d.date),
      emp_no: d.empNo,
      emp_nm: d.empName,
      dept_id: d.deptId,
      dept_nm: d.deptName,
      emp_class: d.empClass,
      work_ym: d.date.slice(0, 7).replace('-', ''),
      work_tp: d.workType,
    })),
  );
}

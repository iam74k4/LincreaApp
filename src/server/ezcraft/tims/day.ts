// 日の登録（ページの frmAttendanceDtl）の読み書き。SQL と書く表は、ページと同じ。
// 書き込みは、機能の側（src/attendance/timsSource.ts）が inTransaction の中で順に呼ぶ。読み込みもトランザクションの中では transId を付ける。
import type { CompDayGrant, DayEntry, DayOwner, DayRecord, MonthEntry, ProjectLine, UsedProject, WrittenBy } from '../../../models/attendance';
import { TIMS_DAY, TIMS_PROJECT } from '../screens';
import { getData } from '../session/client';
import { joinSql, likeText, sql, type Sql } from '../session/sql';
import type { Writer, WriteRow } from '../session/write';
import { calendarDateOf, countOf, textOf } from '../values';
import { monthTotalColumns, slash, toDayRecord, writtenColumns, ymNumber, type ReadOptions } from './common';

const screen = TIMS_DAY;

/** その日を含む申請（休暇の選択肢を作る。ページ L12761-12920） */
export type DayApply = { kind: string; typeId: number; timeUnit: boolean; tmFrom: number; tmTo: number };

export async function fetchDayApplies(empNo: string, date: string, options: ReadOptions = {}): Promise<DayApply[]> {
  const d = slash(date);
  const { rows } = await getData(
    sql`select t_apply.apply_tp as apply_tp, m_apply.apply_type_id as apply_type_id, m_apply.is_time_unit as is_time_unit, t_apply.tm_from, t_apply.tm_to
      from t_work_apply as t_apply left join m_apply_type m_apply on t_apply.apply_tp = m_apply.apply_type
      where ((t_apply.apply_status = '承認済' and t_apply.apply_tp = 'リフレッシュ休暇')
        or ((t_apply.apply_status = '承認済' or t_apply.apply_status = '申請中') and t_apply.apply_tp NOT IN ('残業', '休日出勤', 'リフレッシュ休暇')))
      and t_apply.emp_no = ${empNo} and (t_apply.dt_from = ${d} or (t_apply.dt_from <= ${d} and t_apply.dt_to >= ${d}))`,
    { screen, ...options },
  );
  return rows.map((r) => ({
    kind: textOf(r.apply_tp),
    typeId: countOf(r.apply_type_id),
    timeUnit: countOf(r.is_time_unit) === 1,
    tmFrom: countOf(r.tm_from),
    tmTo: countOf(r.tm_to),
  }));
}

/** その日の勤務の行（なければ null） */
export async function fetchDayRecord(empNo: string, date: string, options: ReadOptions = {}): Promise<DayRecord | null> {
  const { rows } = await getData(sql`select * from t_attendance where work_dt = ${slash(date)} and emp_no = ${empNo}`, { screen, ...options });
  return rows.length > 0 ? toDayRecord(rows[0]) : null;
}

/** その日の工数（pk の順） */
export async function fetchProjectLines(empNo: string, date: string, options: ReadOptions = {}): Promise<ProjectLine[]> {
  const { rows } = await getData(
    sql`select proj_no, proj_nm, work_detail_id, work_detail, is_tw, remarks, work_tm from t_attd_work_details where work_dt = ${slash(date)} and emp_no = ${empNo} order by pk`,
    { screen, ...options },
  );
  return rows.map((r) => ({
    projectNo: textOf(r.proj_no),
    projectName: textOf(r.proj_nm),
    contentId: textOf(r.work_detail_id),
    contentName: textOf(r.work_detail),
    telework: countOf(r.is_tw) > 0,
    minutes: countOf(r.work_tm),
    remark: textOf(r.remarks) === 'null' ? '' : textOf(r.remarks),
  }));
}

/** 写す元の日の初期値: 3か月前からその日の前までで、働いた最後の日（ページ L12740） */
export async function fetchLatestWorkedDate(empNo: string, date: string, threeMonthsAgo: string, options: ReadOptions = {}): Promise<string | null> {
  const { rows } = await getData(
    sql`select MAX(work_dt) as latest from t_attendance where emp_no = ${empNo} and work_dt >= ${slash(threeMonthsAgo)} and work_dt < ${slash(date)} and work_tm > 0`,
    { screen, ...options },
  );
  return calendarDateOf(rows[0]?.latest);
}

export type Project = { no: string; name: string; endDate: string | null; customer: string; team: string; other: boolean };

/** Prj-No. を打ったときの検索（ページの cmnTxtProj。前後1か月に期間がかかるプロジェクトと、その他業務） */
export async function findProject(no: string, from: string, to: string, options: ReadOptions = {}): Promise<Project | null> {
  if (!/^\d{1,9}$/.test(no)) return null;
  const { rows } = await getData(
    sql`(select PRJ_NO, PRJ_NM from BPW_TT_PRJ where PRJ_NO = ${no} and PRJ_START_YMD <= ${slash(to)} and PRJ_END_YMD >= ${slash(from)})
      union (select PRJ_NO, PRJ_NM from m_proj_int where PRJ_NO = ${no} and PRJ_START_YMD <= ${slash(to)} and PRJ_END_YMD >= ${slash(from)})`,
    { screen, ...options },
  );
  if (rows.length === 0) return null;
  return { no: textOf(rows[0].PRJ_NO), name: textOf(rows[0].PRJ_NM), endDate: null, customer: '', team: '', other: false };
}

/** 写すときに、終わったプロジェクトを外すための一覧（ページ L12723-12732。終わりの日つき） */
export async function fetchProjectEnds(from: string, to: string, options: ReadOptions = {}): Promise<Map<string, string>> {
  const { rows } = await getData(
    sql`(select PRJ_NO, PRJ_NM, PRJ_END_YMD from BPW_TT_PRJ where PRJ_START_YMD <= ${slash(to)} and PRJ_END_YMD >= ${slash(from)}) union (select PRJ_NO, PRJ_NM, PRJ_END_YMD from m_proj_int)`,
    { screen, ...options },
  );
  const ends = new Map<string, string>();
  for (const r of rows) {
    const end = calendarDateOf(r.PRJ_END_YMD);
    if (end) ends.set(textOf(r.PRJ_NO), end);
  }
  return ends;
}

/**
 * プロジェクトの一覧から選ぶ（ページの frmSelProj。プロジェクトは vm_proj、その他業務は m_proj_int）。
 * terms の語を全部含むものを探す。語は、Prj-No. の一部か、名前（プロジェクトは顧客名・チームも）の一部に当たる。
 * 語ごとに、書き方（打ったままと、全角の英数を半角にしたもの）のどれかに当たればよい。語がなければ、期間にかかる全部
 * （ページは、数だけなら Prj-No. が同じものしか出さない。前の版のアプリと同じく、番号の一部でも当たるようにする）
 */
export async function searchProjects(terms: readonly (readonly string[])[], from: string, to: string, options: ReadOptions = {}): Promise<Project[]> {
  const period = sql`PRJ_START_YMD <= ${slash(to)} and PRJ_END_YMD >= ${slash(from)}`;
  const where = (columns: readonly Sql[]) =>
    joinSql(
      [
        period,
        ...terms.map((spellings) => sql`(${joinSql(columns.flatMap((column) => spellings.map((s) => sql`${column} like ${`%${likeText(s)}%`}`)), ' or ')})`),
      ],
      ' and ',
    );
  const no = sql`CAST(PRJ_NO AS CHAR)`;
  const [projects, others] = await Promise.all([
    getData(sql`select * from vm_proj where ${where([no, sql`PRJ_NM`, sql`CUST_INC_NM`, sql`TEAM_NM`])} order by PRJ_NO`, { screen: TIMS_PROJECT, ...options, allowPartial: true }),
    getData(sql`select * from m_proj_int where ${where([no, sql`PRJ_NM`])} order by PRJ_NO`, { screen: TIMS_PROJECT, ...options, allowPartial: true }),
  ]);
  const toProject = (other: boolean) => (r: Record<string, unknown>) => ({
    no: textOf(r.PRJ_NO),
    name: textOf(r.PRJ_NM),
    endDate: calendarDateOf(r.PRJ_END_YMD),
    customer: textOf(r.CUST_INC_NM),
    team: textOf(r.TEAM_NM ?? r.TXT_CONTENT),
    other,
  });
  return [...projects.rows.map(toProject(false)), ...others.rows.map(toProject(true))];
}

/** from〜to（to の日は含まない）に工数を付けたプロジェクト（新しい日から。同じプロジェクトは 1 つに。番号のない行は外す） */
export async function fetchUsedProjects(empNo: string, from: string, to: string, options: ReadOptions = {}): Promise<UsedProject[]> {
  const { rows } = await getData(
    sql`select work_dt, proj_no, proj_nm, work_detail from t_attd_work_details where emp_no = ${empNo} and work_dt >= ${slash(from)} and work_dt < ${slash(to)} order by work_dt desc, pk`,
    { screen, ...options, allowPartial: true },
  );
  const used = new Map<string, UsedProject>();
  for (const r of rows) {
    const no = textOf(r.proj_no);
    if (!no || used.has(no)) continue;
    used.set(no, { no, name: textOf(r.proj_nm), content: textOf(r.work_detail), date: calendarDateOf(r.work_dt) ?? '' });
  }
  return [...used.values()];
}

export type WorkContent = { id: string; major: string; mid: string; name: string };

/** 作業内訳（m_work_content。列の名前の綴りはページの表のまま） */
export async function fetchWorkContents(options: ReadOptions = {}): Promise<WorkContent[]> {
  const { rows } = await getData(sql`select work_cotent_id, major_tp, mid_tp, small_tp from m_work_content order by work_cotent_id`, { screen, ...options });
  return rows.map((r) => ({ id: textOf(r.work_cotent_id), major: textOf(r.major_tp), mid: textOf(r.mid_tp), name: textOf(r.small_tp) }));
}

/** 時刻を持つ申請（申請中・承認済）。時間休が申請の時間を超えていないかの確かめ（ページの leaveCheck） */
export async function fetchTimedApplies(empNo: string, date: string, options: ReadOptions = {}) {
  const { rows } = await getData(
    sql`select apply_tp, tm_from, tm_to from t_work_apply where emp_no = ${empNo} and dt_from = ${slash(date)} and tm_from > 0 and (apply_status = '申請中' or apply_status = '承認済')`,
    { screen, ...options },
  );
  return rows.map((r) => ({ kind: textOf(r.apply_tp), from: countOf(r.tm_from), to: countOf(r.tm_to) }));
}

/** その日を休日出勤日（振替元）にした申請があるか（kinds: 代休・振休。申請中・承認済） */
export async function hasTransferApply(empNo: string, date: string, kinds: readonly string[], options: ReadOptions = {}): Promise<boolean> {
  const { rows } = await getData(
    sql`select apply_no from t_work_apply where emp_no = ${empNo} and transfer_dt = ${slash(date)} and (apply_status = '申請中' or apply_status = '承認済') and apply_tp in (${kinds})`,
    { screen, ...options },
  );
  return rows.length > 0;
}

/** その日が振出の日（承認済の振休の振替元）か（ページの daikyuAdd） */
export async function isApprovedFuriSource(empNo: string, date: string, options: ReadOptions = {}): Promise<boolean> {
  const { rows } = await getData(
    sql`select apply_no from t_work_apply where emp_no = ${empNo} and transfer_dt = ${slash(date)} and apply_tp = '振休' and apply_status = '承認済'`,
    { screen, ...options },
  );
  return rows.length > 0;
}

/** その日に取る代休の申請の、休日出勤日（ページの daikyuManage。状態は見ない） */
export async function fetchCompDaySource(empNo: string, date: string, options: ReadOptions = {}): Promise<string | null> {
  const { rows } = await getData(sql`select transfer_dt from t_work_apply where emp_no = ${empNo} and dt_from = ${slash(date)} and apply_tp = '代休'`, { screen, ...options });
  return calendarDateOf(rows[0]?.transfer_dt);
}

// ---------------------------------------------------------------- 書き込み（トランザクションの中）

/** 時刻の列（空は ''。ページは欄に文字がなければ '' を送る） */
const time = (m: number) => (m ? m : '');

/** 日の行（ページの btnIns_onClick L10960-11093 の t_attendance の行） */
function dayRow(d: DayEntry): WriteRow {
  const row: WriteRow = {
    work_dt: slash(d.date),
    emp_no: d.empNo,
    emp_nm: d.empName,
    dept_id: d.deptId,
    dept_nm: d.deptName,
    emp_class: d.empClass,
    work_tp: d.workType,
    work_ym: d.date.slice(0, 7).replace('-', ''),
    work_tm: d.workMinutes ?? '',
    work_stt_tm: time(d.start),
    work_end_tm: time(d.end),
    break_tm: d.breaks.reduce((s, b) => s + (b.to - b.from), 0),
    over_tm: d.overMinutes,
    over_night1: d.night1,
    over_night2: d.night2,
    leave_tp1: d.leave1,
    leave_tm_from1: 0,
    leave_tm_to1: 0,
    leave_tp2: '',
    leave_tm_from2: 0,
    leave_tm_to2: 0,
    leave_tm: 0,
    is_late: d.isLate ? 1 : 0,
    is_early_leave: d.isEarlyLeave ? 1 : 0,
    is_holiday_work: d.isHolidayWork ? 1 : 0,
    remarks: d.remarks,
  };
  d.breaks.forEach((b, i) => {
    row[`break_tm_from${i + 1}`] = time(b.from);
    row[`break_tm_to${i + 1}`] = time(b.to);
  });
  const t = d.timedLeaves;
  if (t) {
    row.leave_tm_from1 = time(t.leave1Span.from);
    row.leave_tm_to1 = time(t.leave1Span.to);
    let leaveMinutes = t.leave1Span.to - t.leave1Span.from;
    if (t.leave2) {
      row.leave_tp2 = t.leave2;
      row.leave_tm_from2 = time(t.leave2Span.from);
      row.leave_tm_to2 = time(t.leave2Span.to);
      leaveMinutes += t.leave2Span.to - t.leave2Span.from;
    }
    row.leave_tm = leaveMinutes;
  }
  if (d.holidayWork) row[`holiday_work${d.holidayWork.kind}`] = d.holidayWork.minutes;
  return row;
}

/** 日の行を書き（upsert）、記録（t_attendance_log）を足す */
export async function upsertDay(w: Writer, entry: DayEntry, by: WrittenBy): Promise<void> {
  const row = dayRow(entry);
  await w.upsert('t_attendance', [row]);
  await w.insert('t_attendance_log', [{ ...row, ...writtenColumns(by) }]);
}

/** 日の行を消し、消す前の行を記録に足す（ページの attendanceDelete） */
export async function deleteDay(w: Writer, empNo: string, date: string, by: WrittenBy): Promise<void> {
  const d = slash(date);
  const { rows } = await getData(sql`select * from t_attendance where work_dt = ${d} and emp_no = ${empNo}`, { screen, transId: w.transId });
  await w.deleteWhere('t_attendance', sql`work_dt = ${d} and emp_no = ${empNo}`);
  if (rows.length > 0) {
    const old: WriteRow = {};
    for (const [k, v] of Object.entries(rows[0])) if (typeof v === 'string' || typeof v === 'number' || v === null) old[k] = v;
    await w.insert('t_attendance_log', [{ ...old, ...writtenColumns(by), kind: '削除' }]);
  }
}

/** その日の工数を入れ替える（ページの projectUpsert: 物理削除してから入れる） */
export async function replaceProjectLines(w: Writer, owner: DayOwner, lines: readonly ProjectLine[]): Promise<void> {
  const rows: WriteRow[] = lines.map((l) => ({
    pk: '',
    work_dt: slash(owner.date),
    emp_no: owner.empNo,
    emp_nm: owner.empName,
    proj_no: l.projectNo,
    proj_nm: l.projectName,
    work_detail_id: l.contentId,
    work_detail: l.contentName,
    is_tw: l.telework ? 1 : 0,
    work_tm: l.minutes,
    remarks: l.remark,
  }));
  await w.delIns('t_attd_work_details', sql`work_dt = ${slash(owner.date)} and emp_no = ${owner.empNo}`, rows);
}

/** その日の工数を消す（ページの projDelete） */
export async function deleteProjectLines(w: Writer, empNo: string, date: string): Promise<void> {
  await w.deleteWhere('t_attd_work_details', sql`emp_no = ${empNo} and work_dt = ${slash(date)}`);
}

/** 休日に働いた日の代休を付与し直す（ページの daikyuAdd: 消してから入れる） */
export async function grantCompDay(w: Writer, grant: CompDayGrant): Promise<void> {
  await w.delIns('t_leave_setting', sql`emp_no = ${grant.empNo} and leave_tp = '代休' and grant_dt = ${slash(grant.date)}`, [
    {
      leave_set_id: '',
      fiscal_year: grant.fiscalYear,
      emp_no: grant.empNo,
      emp_nm: grant.empName,
      leave_tp: '代休',
      grant_dt: slash(grant.date),
      expire_dt: slash(grant.expire),
      grant_days: 1,
      remaining: 1,
    },
  ]);
}

/** その日に付与した代休を消す */
export async function removeCompDay(w: Writer, empNo: string, date: string): Promise<void> {
  await w.deleteWhere('t_leave_setting', sql`emp_no = ${empNo} and leave_tp = '代休' and grant_dt = ${slash(date)}`);
}

/** grantDate に付与した代休を、使った（num_use 1・remaining 0）か、戻した（0・1）にする */
export async function markCompDay(w: Writer, empNo: string, grantDate: string, used: boolean, fiscalYear?: number): Promise<void> {
  const where =
    fiscalYear === undefined
      ? sql`emp_no = ${empNo} and leave_tp = '代休' and grant_dt = ${slash(grantDate)}`
      : sql`fiscal_year = ${fiscalYear} and emp_no = ${empNo} and leave_tp = '代休' and grant_dt = ${slash(grantDate)}`;
  await w.update('t_leave_setting', used ? { num_use: 1, remaining: 0 } : { num_use: 0, remaining: 1 }, where);
}

/** 月の集計を書く（ページの attdMonUpsert。upsert なので、渡さない列はそのまま） */
export async function upsertMonth(w: Writer, entry: MonthEntry): Promise<void> {
  await w.upsert('t_attd_mon', [
    {
      work_ym: ymNumber(entry.month),
      emp_no: entry.empNo,
      emp_nm: entry.empName,
      dept_id: entry.deptId,
      dept_nm: entry.deptName,
      emp_class: entry.empClass,
      paid_leave_remaining: entry.paidLeaveRemaining.days,
      paid_leave_remaining_tm: entry.paidLeaveRemaining.minutes,
      comp_day_gave: entry.compDaysGranted,
      val36kyotei: entry.kyotei36,
      ...monthTotalColumns(entry.totals),
    },
  ]);
}

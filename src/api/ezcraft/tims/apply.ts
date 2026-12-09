// 勤怠の申請・承認（ページの frmApply と frmApply_* の 7 種類、勤務表の承認）の読み書き。SQL と書く列は、ページと同じ。
// 組み立て（確かめの順・状態の決め方・メール）は src/apply/applySource.ts。
import type { DayRecord, PendingItem, WorkApply } from '../../../models/attendance';
import { TIMS_APPLY } from '../screens';
import { getData, ShapeError, type RunScreen } from '../session/client';
import { joinSql, likeText, sql, type Sql } from '../session/sql';
import type { Writer, WriteRow } from '../session/write';
import { calendarDateOf, countOf, textOf } from '../values';
import { slash, statusOf, timeText, toDayRecord, toMonthSummary, toWorkApply, ymNumber, type ReadOptions } from './common';

const screen = TIMS_APPLY;

/** 申請区分（m_apply_type） */
export type ApplyType = { id: number; type: string; formId: string; leaveClass: string; timeUnit: boolean };

export async function fetchApplyTypes(options: ReadOptions = {}): Promise<ApplyType[]> {
  const { rows } = await getData(sql`select * from m_apply_type order by disp_order asc`, { screen, ...options });
  return rows.map((r) => ({
    id: countOf(r.apply_type_id),
    type: textOf(r.apply_type),
    formId: textOf(r.form_id),
    leaveClass: textOf(r.leave_class),
    timeUnit: countOf(r.is_time_unit) === 1,
  }));
}

const LIST_COLUMNS = sql`apply_no, emp_no, emp_nm, CONCAT(DATE_FORMAT(apply_dt, '%Y/%m/%d'), ' ', CASE WHEN apply_tm = '' THEN '' ELSE TIME_FORMAT(apply_tm, '%H:%i') END) as apply_dt,
  apply_status, approver_id1, approver1, approve_dt1, approver_id2, approver2, approve_dt2`;

function toPending(r: Record<string, unknown>): PendingItem {
  const isMonth = countOf(r.apply_no) >= 20000000 || textOf(r.apply_tp) === '勤務表';
  const tmFrom = countOf(r.tm_from);
  const tmTo = countOf(r.tm_to);
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return {
    applyNo: countOf(r.apply_no),
    isMonth,
    kind: textOf(r.apply_tp),
    title: textOf(r.apply_title),
    empNo: textOf(r.emp_no),
    empName: textOf(r.emp_nm),
    applyDateTime: textOf(r.apply_dt),
    target: textOf(r.target),
    // ページの一覧の時間の列（開始だけ・開始~終了）
    time: tmFrom && !tmTo ? hm(tmFrom) : tmFrom || tmTo ? `${hm(tmFrom)}~${hm(tmTo)}` : '',
    reason: textOf(r.reason),
    status: statusOf(r.apply_status),
    approver1: textOf(r.approver_id1) ? { empNo: textOf(r.approver_id1), name: textOf(r.approver1) } : null,
    approve1Date: calendarDateOf(r.approve_dt1),
    approver2: textOf(r.approver_id2) ? { empNo: textOf(r.approver_id2), name: textOf(r.approver2) } : null,
    approve2Date: calendarDateOf(r.approve_dt2),
  };
}

function unionList(applyWhere: Sql, monthWhere: Sql, limit: number): Sql {
  return sql`select ${LIST_COLUMNS}, apply_tp, apply_title, case when dt_to IS NULL or dt_from = dt_to then DATE_FORMAT(dt_from, '%Y/%m/%d') else concat(DATE_FORMAT(dt_from, '%Y/%m/%d'), '~', DATE_FORMAT(dt_to, '%Y/%m/%d')) end as target,
      tm_from, tm_to, reason from t_work_apply where ${applyWhere}
    union
    select ${LIST_COLUMNS}, '勤務表' as apply_tp, concat(work_ym, '_', emp_nm, '_勤務表') as apply_title, concat(substring(work_ym, 1, 4), '/', substring(work_ym, 5, 2)) as target,
      0 as tm_from, 0 as tm_to, '' as reason from t_attd_mon where ${monthWhere}
    order by apply_dt desc, apply_no desc limit ${limit}`;
}

/** 自分の申請（ページの申請検索を、自分の分に絞った物）。statuses が空ならすべて（欠勤を除く） */
export async function fetchMyApplies(empNo: string, statuses: readonly string[], options: ReadOptions = {}): Promise<PendingItem[]> {
  const status = statuses.length > 0 ? sql` and apply_status in (${statuses})` : sql``;
  const { rows } = await getData(
    unionList(sql`emp_no = ${empNo} and apply_status <> '欠勤'${status}`, sql`emp_no = ${empNo} and apply_no <> 0 and apply_status <> ''${status}`, 300),
    { screen, ...options },
  );
  return rows.map(toPending);
}

/**
 * 承認待ち（ページの getMyApprovalData）。管理者は承認者の条件を付けない。
 * withApproved は「承認済も含める」（自分が承認者の申請すべて）
 */
export async function fetchPending(me: string, isAdmin: boolean, withApproved: boolean, text: string, options: ReadOptions = {}): Promise<PendingItem[]> {
  const mine = withApproved
    ? sql` and (approver_id1 = ${me} or approver_id2 = ${me})`
    : sql` and ((approver_id1 = ${me} and approve_dt1 is null) or (approver_id2 = ${me} and approve_dt2 is null and approve_dt1 <> ''))`;
  const who = isAdmin ? sql`` : mine;
  const open = withApproved ? sql`` : sql` and apply_status = '申請中'`;
  const q = text.replace(/#/g, '').trim();
  const like = `%${likeText(q)}%`;
  const applyText = q ? sql` and apply_title like ${like}` : sql``;
  const monthText = q ? sql` and concat(work_ym, '_', emp_nm, '_勤務表') like ${like}` : sql``;
  const { rows } = await getData(
    unionList(
      sql`apply_status <> '取消'${who}${open}${applyText} and apply_tp <> '欠勤'`,
      sql`apply_status <> '取消'${isAdmin ? sql` and apply_no >= 20000000` : mine}${open}${monthText}`,
      1000,
    ),
    { screen, ...options },
  );
  return rows.map(toPending);
}

/** 申請を1件読む（ページの getApplyData L3680-3755）。なければ null */
export async function fetchApply(applyNo: number, options: ReadOptions = {}): Promise<WorkApply | null> {
  const { rows } = await getData(sql`select * from t_work_apply where apply_no = ${applyNo}`, { screen, ...options });
  return rows.length > 0 ? toWorkApply(rows[0]) : null;
}

/** 勤務表の申請を申請番号で読む（月の集計の行。年月と社員） */
export async function fetchMonthApply(applyNo: number, options: ReadOptions = {}) {
  const { rows } = await getData(sql`select * from t_attd_mon where apply_no = ${applyNo}`, { screen, ...options });
  if (rows.length === 0) return null;
  const ym = textOf(rows[0].work_ym);
  if (!/^\d{6}$/.test(ym)) throw new ShapeError();
  return { month: `${ym.slice(0, 4)}-${ym.slice(4)}`, empNo: textOf(rows[0].emp_no), empName: textOf(rows[0].emp_nm), summary: toMonthSummary(rows[0]) };
}

/** その日の月の勤務表の状態（ページの chkAttdMonCls。行がないか空なら ''） */
export async function fetchMonthStatus(empNo: string, date: string, options: ReadOptions = {}): Promise<string> {
  const { rows } = await getData(sql`select apply_status from t_attd_mon where emp_no = ${empNo} and work_ym = ${ymNumber(date.slice(0, 7))}`, { screen, ...options });
  return textOf(rows[0]?.apply_status);
}

/**
 * 重なる申請（ページの adjustFront.chkApply L3843-3941）。days は対象の日、leaveTp は 'tm'（時間単位）・'attd'（勤怠）・undefined（休暇）
 */
export async function fetchOverlaps(
  input: { empNo: string; days: readonly string[]; kind: string; leaveTp?: 'tm' | 'attd'; transferDate?: string; tmFrom?: number; tmTo?: number },
  options: ReadOptions = {},
): Promise<WorkApply[]> {
  const { empNo, days, kind, leaveTp } = input;
  if (days.length === 0) return [];
  const extra =
    kind === '残業' ? ['残業'] : /遅刻|早退/.test(kind) ? [kind] : leaveTp === 'tm' ? [] : kind === '振休' ? ['振休', '残業', '遅刻', '早退'] : ['残業', '遅刻', '早退'];
  const ranged = joinSql(
    days.map((d) => sql`(dt_from <= ${slash(d)} and dt_to >= ${slash(d)})`),
    ' or ',
  );
  const sameDay: Sql[] = [];
  days.forEach((d, i) => {
    sameDay.push(sql`dt_from = ${slash(d)} or transfer_dt = ${slash(d)}`);
    if (i === 0 && input.transferDate) {
      sameDay.push(sql`transfer_dt = ${slash(input.transferDate)}`);
      if (kind === '振休') sameDay.push(sql`dt_from = ${slash(input.transferDate)}`);
    }
  });
  const kinds = ['代休', '休日出勤', ...extra];
  const kindCond = leaveTp ? sql`apply_tp in (${kinds})` : sql`(apply_tp in (${kinds}) or apply_tp like '%時間単位%')`;
  let query = sql`select * from t_work_apply where emp_no = ${empNo} and apply_status not in ('却下', '取消') and (${ranged})
    union (select * from t_work_apply where emp_no = ${empNo} and ${kindCond} and apply_status not in ('却下', '取消') and (${joinSql(sameDay, ' or ')}))`;
  if (leaveTp === 'tm' && input.tmFrom !== undefined && input.tmTo !== undefined) {
    const f = input.tmFrom;
    const t = input.tmTo;
    query = sql`${query} union select * from t_work_apply where emp_no = ${empNo} and apply_tp like '%時間単位%' and apply_status not in ('却下', '取消')
      and dt_from = ${slash(days[0])} and (tm_from >= ${f} and tm_from < ${t} or tm_to > ${f} and tm_to <= ${t})`;
  }
  const { rows } = await getData(query, { screen, ...options });
  return rows.flatMap((r) => toWorkApply(r) ?? []);
}

/** その日・その種類の取得時間（時間。ページの chkTimeOfTheDay は 1 件目だけ見る。ここでは足し合わせる） */
export async function fetchHoursOfDay(empNo: string, date: string, kind: string, options: ReadOptions = {}): Promise<number> {
  const { rows } = await getData(
    sql`select tm_from, tm_to from t_work_apply where emp_no = ${empNo} and dt_from = ${slash(date)} and apply_tp = ${kind} and apply_status not in ('却下', '取消')`,
    { screen, ...options },
  );
  return rows.reduce((s, r) => s + (countOf(r.tm_to) - countOf(r.tm_from)) / 60, 0);
}

/** その日に勤務の行があるか（振休の振替先。ページの chkIsAttendance） */
export async function hasAttendance(empNo: string, date: string, options: ReadOptions = {}): Promise<boolean> {
  const { rows } = await getData(sql`select work_dt from t_attendance where emp_no = ${empNo} and work_dt = ${slash(date)}`, { screen, ...options });
  return rows.length > 0;
}

/** 休日に働いた行があるか（代休の休日出勤日の確かめ。ページ L2953） */
export async function hasHolidayWork(empNo: string, date: string, options: ReadOptions = {}): Promise<boolean> {
  const { rows } = await getData(sql`select work_dt from t_attendance where work_dt = ${slash(date)} and emp_no = ${empNo} and work_tp like '%休日%'`, { screen, ...options });
  return rows.length > 0;
}

export type CompGrant = { leaveSetId: number; grantDate: string; expire: string; grantDays: number; numUse: number; remaining: number };

/** 代休の付与（ページの getLeaveSettingData('代休', …) と、休日出勤日の付与の行）。date を渡すとその日に使える物、grantDate を渡すとその日の付与 */
export async function fetchCompGrants(empNo: string, at: { date?: string; grantDate?: string }, options: ReadOptions = {}): Promise<CompGrant[]> {
  const cond = at.grantDate ? sql` and grant_dt = ${slash(at.grantDate)}` : at.date ? sql` and grant_dt <= ${slash(at.date)} and expire_dt >= ${slash(at.date)}` : sql``;
  const { rows } = await getData(sql`select * from t_leave_setting where emp_no = ${empNo} and leave_tp like '代休%'${cond}`, { screen, ...options });
  return rows.flatMap((r) => {
    const grantDate = calendarDateOf(r.grant_dt);
    if (!grantDate) return [];
    return [
      {
        leaveSetId: countOf(r.leave_set_id),
        grantDate,
        expire: calendarDateOf(r.expire_dt) ?? '',
        grantDays: countOf(r.grant_days),
        numUse: countOf(r.num_use),
        remaining: countOf(r.remaining),
      },
    ];
  });
}

/** 取消の前の、勤務表の確かめ（ページの cancelApply.chkAttendance L5139-5210）。その申請を使っている日の行 */
export async function fetchUsingRecords(apply: WorkApply, days: readonly string[], options: ReadOptions = {}): Promise<DayRecord[]> {
  const k = apply.kind;
  const cond =
    k === '遅刻'
      ? sql` and is_late = 1`
      : k === '早退'
        ? sql` and is_early_leave = 1`
        : k === '残業'
          ? sql` and over_tm > 0`
          : k === '休日出勤'
            ? sql` and (holiday_work1 > 0 or holiday_work2 > 0)`
            : sql` and (leave_tp1 = ${k} or leave_tp2 = ${k})`;
  const { rows } = await getData(
    sql`select * from t_attendance where emp_no = ${apply.empNo}${cond} and work_dt in (${days.map(slash)})`,
    { screen, ...options },
  );
  return rows.flatMap((r) => toDayRecord(r) ?? []);
}

/** 振休の取消の前に、振替の日にほかの申請がないか（ページの cancelApply.chkApply L5212-5260） */
export async function fetchFuriBlockers(apply: WorkApply, options: ReadOptions = {}): Promise<WorkApply[]> {
  if (!apply.transferDate) return [];
  const t = slash(apply.transferDate);
  const f = slash(apply.from);
  const { rows } = await getData(
    sql`select * from t_work_apply where emp_no = ${apply.empNo} and apply_status not in ('却下', '取消') and (dt_from <= ${t} and dt_to >= ${t})
      union (select * from t_work_apply where emp_no = ${apply.empNo} and apply_tp <> '振休' and apply_status not in ('却下', '取消') and dt_to is null
      and (dt_from in (${[t, f]}) or transfer_dt = ${f}))`,
    { screen, ...options },
  );
  return rows.flatMap((r) => toWorkApply(r) ?? []);
}

/** 振休の承認・取消で直す日の行（振替先と振替元。ページの hurikyuUpsert） */
export async function fetchFuriRecords(empNo: string, from: string, transfer: string, options: ReadOptions = {}): Promise<{ record: DayRecord; empClass: string }[]> {
  const { rows } = await getData(
    sql`select * from t_attendance where emp_no = ${empNo} and (work_dt = ${slash(from)} or work_dt = ${slash(transfer)})`,
    { screen, ...options },
  );
  return rows.flatMap((r) => {
    const record = toDayRecord(r);
    return record ? [{ record, empClass: textOf(r.emp_class) }] : [];
  });
}

// ---------------------------------------------------------------- 書き込み

/** 申請を入れて、採番の申請番号を返す */
export async function insertApply(w: Writer, row: WriteRow): Promise<number> {
  const result = await w.insert('t_work_apply', [row]);
  if (!result.autoNum) throw new ShapeError();
  return result.autoNum;
}

/** 申請の行を書き直す（申請番号で決める） */
export async function updateApply(w: Writer, applyNo: number, row: WriteRow): Promise<void> {
  const result = await w.update('t_work_apply', row, sql`apply_no = ${applyNo}`);
  if (result.affectedRows === 0) throw new ShapeError();
}

/** 勤務表の申請の行を書き直す（申請番号で決める） */
export async function updateMonthApply(w: Writer, applyNo: number, row: WriteRow): Promise<void> {
  const result = await w.update('t_attd_mon', row, sql`apply_no = ${applyNo}`);
  if (result.affectedRows === 0) throw new ShapeError();
}

/** 日の行を書く（振休の承認・取消、遅刻早退の取消で勤務表を直す） */
export async function upsertAttendance(w: Writer, rows: readonly WriteRow[]): Promise<void> {
  if (rows.length > 0) await w.upsert('t_attendance', rows);
}

export { timeText };
export type { RunScreen };

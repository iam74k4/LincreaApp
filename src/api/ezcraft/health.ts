// 健康診断（L_HealthCare）の読み書き。SQL と書く列は、今のページ（メイン画面と、予約登録・受診登録・配偶者受診登録の小さな画面）と同じ。
// 返事の生の形は、ここで src/models/health.ts の形に直す。
//
// 書き込みは、ページと同じく健診の行（mc_checkup）への update だけ（行は人事が先に作っている）。ページは条件なしで update して
// サーバーに年度と社員で行を選ばせているが、ここでは条件（年度と社員）を書いて、その1行だけにする。
// 日付は 'YYYY/MM/DD' の文字で書く（ページの日付の欄と同じ形）。
import type { AgencyKind, Checkup, CheckupForm, CourseCode, HealthHome, HealthNotice, HealthPerson } from '../../models/health';
import { HEALTH_MAIN } from './screens';
import { getData, sendMail, type Row } from './session/client';
import { sql } from './session/sql';
import { inTransaction, type WriteRow } from './session/write';
import { calendarDateOf, textOf } from './values';

const TABLE = 'mc_checkup';

/** 'YYYY-MM-DD' → 'YYYY/MM/DD'（ページが SQL と書き込みに使う形）。空は空 */
function slash(date: string): string {
  return date.replace(/-/g, '/');
}

/** 年度は数（ページは引用符なしで SQL に入れる）。数でなければ投げる */
function yearNumber(year: string): number {
  if (!/^\d{4}$/.test(year)) throw new Error('受診年度が正しくありません');
  return Number(year);
}

/** 最初の画面: 受付中の年度と、お知らせ（新しい順に 5 件） */
export async function fetchHealthHome(today: string, options: { signal?: AbortSignal } = {}): Promise<HealthHome> {
  const day = slash(today);
  const [years, notices] = await Promise.all([
    getData(sql`select nend from mc_checkup_nend where mc_start_date <= ${day} and mc_end_date >= ${day}`, { screen: HEALTH_MAIN, signal: options.signal }),
    getData(sql`SELECT notice_class, notice_date, notice FROM mc_checkup_notice ORDER BY notice_date DESC LIMIT 5`, { screen: HEALTH_MAIN, signal: options.signal }),
  ]);
  return {
    // ページは並びを決めていない。新しい年度を先にする
    years: years.rows.map((r) => textOf(r.nend)).filter((y) => /^\d{4}$/.test(y)).sort().reverse(),
    notices: notices.rows.flatMap((r): HealthNotice[] => {
      const text = textOf(r.notice);
      if (!text) return [];
      return [{ kind: textOf(r.notice_class), date: calendarDateOf(r.notice_date) ?? textOf(r.notice_date), text }];
    }),
  };
}

/** 配偶者の受診を登録できるか。健診の行がなければ null（ページは何も言わない） */
export async function fetchMarried(empId: string, year: string, options: { signal?: AbortSignal } = {}): Promise<boolean | null> {
  const { rows } = await getData(sql`select marital_sts from mc_checkup where emp_id = ${empId} and nend = ${yearNumber(year)}`, {
    screen: HEALTH_MAIN,
    signal: options.signal,
  });
  if (rows.length === 0) return null;
  return textOf(rows[0].marital_sts) === '1';
}

/**
 * 予約・受診・配偶者の画面に出すもの。所属は、予約は期間 ID で、受診と配偶者は年度で絞る（ページと同じ）。
 * 所属か健診の行がなければ、その欄を null にして返す（画面が「人事総務本部に確かめて」と出す）
 */
export async function fetchCheckupForm(
  empId: string,
  year: string,
  by: { termId: string } | { year: true },
  options: { signal?: AbortSignal } = {},
): Promise<{ person: HealthPerson | null; checkup: Checkup | null; period: CheckupForm['period'] }> {
  const nend = yearNumber(year);
  const dept =
    'termId' in by
      ? sql`select * from v_mc_getDept2 where emp_cd = ${empId} and term_id = ${termNumber(by.termId)}`
      : sql`select * from v_mc_getDept2 where emp_cd = ${empId} and nend = ${nend}`;
  const [persons, checkups, periods] = await Promise.all([
    getData(dept, { screen: HEALTH_MAIN, signal: options.signal }),
    getData(sql`select * from mc_checkup where emp_id = ${empId} and nend = ${nend}`, { screen: HEALTH_MAIN, signal: options.signal }),
    getData(sql`select start_date, end_date from mc_checkup_nend where nend = ${nend}`, { screen: HEALTH_MAIN, signal: options.signal }),
  ]);
  const p = persons.rows[0];
  const c = checkups.rows[0];
  const start = periods.rows[0] ? calendarDateOf(periods.rows[0].start_date) : null;
  const end = periods.rows[0] ? calendarDateOf(periods.rows[0].end_date) : null;
  return {
    person: p
      ? {
          empId: textOf(p.emp_cd),
          name: `${textOf(p.last_nm)}　${textOf(p.first_nm)}`,
          honbuName: textOf(p.honbu_nm),
          deptName: textOf(p.dept_nm),
          deptCode: textOf(p.internal_dept_cd),
        }
      : null,
    checkup: c ? toCheckup(year, c) : null,
    period: start && end ? { start, end } : null,
  };
}

function termNumber(termId: string): number {
  if (!/^\d{3}$/.test(termId)) throw new Error('期間 ID が正しくありません');
  return Number(termId);
}

function kindOf(value: unknown): AgencyKind {
  const v = textOf(value);
  return v === '1' || v === '2' || v === '3' ? v : '';
}

function courseOf(value: unknown): CourseCode {
  const v = textOf(value);
  return v === 'A' || v === 'B' || v === 'C' ? v : '';
}

function dateOf(value: unknown): string {
  return calendarDateOf(value) ?? '';
}

function toCheckup(year: string, r: Row): Checkup {
  const reserveCourse = courseOf(r.checkup_course_reserv);
  return {
    year,
    reserved: textOf(r.reserved_f) === '1',
    checkedUp: textOf(r.checkuped_f) === '1',
    adjusted: textOf(r.ajusted_f),
    reported: textOf(r.reported_f),
    course: reserveCourse || courseOf(r.checkup_course),
    dueDate: dateOf(r.checkup_due_date),
    reserveAgencyKind: kindOf(r.agency_kubun_reserv),
    reserveAgencyName: textOf(r.agency_name_reserv),
    checkupDate: dateOf(r.checkup_date),
    agencyKind: kindOf(r.agency_kubun),
    agencyName: textOf(r.agency_name),
    married: textOf(r.marital_sts) === '1',
    spouse: {
      registered: textOf(r.spouse_checkup) === '1',
      date: dateOf(r.spouse_checkup_date),
      agencyKind: kindOf(r.spouse_agency_kubun),
      agencyName: textOf(r.spouse_agency_name),
      name: textOf(r.spouse_nm),
      dependent: textOf(r.tjk_dependent),
      adjusted: textOf(r.spouse_ajusted_f),
    },
  };
}

/** 健診機関の種別の名前（ページが agency_type に書く物） */
function agencyType(kind: AgencyKind): string {
  return kind === '1' || kind === '2' ? '直営' : kind === '3' ? 'その他' : '';
}

/** 健診の行の 1 つに書く（年度と社員で選ぶ。1 行も変わらなければ投げる） */
async function updateCheckup(empId: string, year: string, row: WriteRow): Promise<void> {
  const nend = yearNumber(year);
  await inTransaction(HEALTH_MAIN, [TABLE], async (w) => {
    const { affectedRows } = await w.update(TABLE, { nend, emp_id: empId, ...row }, sql`nend = ${nend} and emp_id = ${empId}`);
    if (affectedRows === 0) throw new Error('健診のデータが見つかりませんでした。人事総務本部にご確認ください。');
  });
}

export type ReservationInput = {
  person: HealthPerson;
  year: string;
  termId: string;
  /** ログインした人（登録した人） */
  acct: string;
  acctName: string;
  course: CourseCode;
  dueDate: string;
  agencyKind: AgencyKind;
  agencyName: string;
  today: string;
};

/** 予約の登録（新しく）。ページの btnSave と同じ列 */
export async function insertReservation(input: ReservationInput): Promise<void> {
  await updateCheckup(input.person.empId, input.year, {
    term_id: input.termId,
    internal_dept_cd: input.person.deptCode,
    honbu: input.person.honbuName,
    team: input.person.deptName,
    ...reservationColumns(input),
    mail_send_date2: '',
    ins_date: slash(input.today),
    ins_id: input.acct,
  });
}

/** 予約の更新。ページの btnUpdate と同じ列 */
export async function updateReservation(input: ReservationInput): Promise<void> {
  await updateCheckup(input.person.empId, input.year, {
    ...reservationColumns(input),
    upd_date: slash(input.today),
    upd_id: input.acct,
  });
}

function reservationColumns(input: ReservationInput): WriteRow {
  return {
    checkup_emp_id_reserv: input.acct,
    checkup_emp_nm_reserv: input.acctName,
    reserved_f: '1',
    checkup_course_reserv: input.course,
    checkup_due_date: slash(input.dueDate),
    agency_type_reserv: agencyType(input.agencyKind),
    agency_kubun_reserv: input.agencyKind,
    agency_name_reserv: input.agencyName,
    reserv_input_date: slash(input.today),
    mail_send_date: '',
  };
}

/** 予約の取り消し。ページと同じく、予約と受診の欄を空にする（健診種別は残す） */
export async function cancelReservation(empId: string, year: string): Promise<void> {
  const cleared = [
    'checkup_emp_id_reserv',
    'checkup_emp_nm_reserv',
    'reserved_f',
    'checkup_due_date',
    'agency_type_reserv',
    'agency_kubun_reserv',
    'agency_name_reserv',
    'checkup_emp_id',
    'checkup_emp_nm',
    'checkup_date',
    'agency_type',
    'agency_kubun',
    'agency_name',
    'reserv_input_date',
    'result_input_date',
    'mail_send_date',
    'ins_date',
    'ins_id',
    'upd_date',
    'upd_id',
  ];
  await updateCheckup(empId, year, Object.fromEntries(cleared.map((c) => [c, ''])));
}

export type ResultInput = {
  empId: string;
  year: string;
  acct: string;
  acctName: string;
  checkupDate: string;
  agencyKind: AgencyKind;
  agencyName: string;
  adjusted: string;
  reported: string;
  today: string;
};

/** 受診の登録（初めてでも、やり直しでも同じ）。ページの btnSave と同じ列 */
export async function saveResult(input: ResultInput): Promise<void> {
  await updateCheckup(input.empId, input.year, {
    checkup_emp_id: input.acct,
    checkup_emp_nm: input.acctName,
    checkuped_f: '1',
    checkup_date: slash(input.checkupDate),
    agency_type: agencyType(input.agencyKind),
    agency_kubun: input.agencyKind,
    agency_name: input.agencyName,
    ajusted_f: input.adjusted,
    reported_f: input.reported,
    result_input_date: slash(input.today),
    mail_send_date2: '',
    upd_date: slash(input.today),
    upd_id: input.acct,
  });
}

/** 受診の取り消し */
export async function cancelResult(empId: string, year: string, acct: string, today: string): Promise<void> {
  const cleared = ['checkup_emp_id', 'checkup_emp_nm', 'checkup_date', 'agency_type', 'agency_kubun', 'agency_name', 'checkuped_f', 'ajusted_f', 'reported_f', 'result_input_date'];
  await updateCheckup(empId, year, { ...Object.fromEntries(cleared.map((c) => [c, ''])), upd_date: slash(today), upd_id: acct });
}

export type SpouseInput = {
  empId: string;
  year: string;
  acct: string;
  acctName: string;
  date: string;
  agencyKind: AgencyKind;
  agencyName: string;
  name: string;
  adjusted: string;
  today: string;
};

/** 配偶者の受診の登録 */
export async function saveSpouse(input: SpouseInput): Promise<void> {
  await updateCheckup(input.empId, input.year, {
    spouse_checkup_emp_id: input.acct,
    spouse_checkup_emp_nm: input.acctName,
    spouse_checkup: '1',
    spouse_checkup_date: slash(input.date),
    spouse_agency_type: agencyType(input.agencyKind),
    spouse_agency_kubun: input.agencyKind,
    spouse_agency_name: input.agencyName,
    spouse_nm: input.name,
    spouse_ajusted_f: input.adjusted,
    spouse_result_input_date: slash(input.today),
    upd_date: slash(input.today),
    upd_id: input.acct,
  });
}

/** 配偶者の受診の取り消し（配偶者の名前は残す） */
export async function cancelSpouse(empId: string, year: string, acct: string, today: string): Promise<void> {
  const cleared = [
    'spouse_checkup_emp_id',
    'spouse_checkup_emp_nm',
    'spouse_checkup_date',
    'spouse_agency_type',
    'spouse_agency_kubun',
    'spouse_agency_name',
    'spouse_checkup',
    'spouse_ajusted_f',
    'spouse_result_input_date',
  ];
  await updateCheckup(empId, year, { ...Object.fromEntries(cleared.map((c) => [c, ''])), upd_date: slash(today), upd_id: acct });
}

/**
 * 知らせのメールを送る。宛先はページと同じ: 本人と上長（送る設定の人）を To に、人事担当（送る設定の人）を Cc に。
 * To がだれもいなければ、人事担当を To にも入れる
 */
export async function sendHealthMail(empId: string, year: string, today: string, subject: string, text: string): Promise<void> {
  const [addrs, admins] = await Promise.all([
    getData(
      sql`select mailsend_f0, email_addr, mailsend_f1, email_addr1, mailsend_f2, email_addr2, mailsend_f3, email_addr3 from v_mc_getmailaddr where nend = ${year} and emp_id = ${empId}`,
      { screen: HEALTH_MAIN },
    ),
    getData(
      sql`select email_addr from v_mc_checkup_admin where start_date <= ${slash(today)} and end_date >= ${slash(today)} and kengen_kbn = '9' and mailsend_f = '1'`,
      { screen: HEALTH_MAIN },
    ),
  ]);
  const to: string[] = [];
  const a = addrs.rows[0];
  if (a) {
    if (textOf(a.mailsend_f0) === '1' && textOf(a.email_addr)) to.push(textOf(a.email_addr));
    for (const n of [1, 2, 3]) {
      if (textOf(a[`mailsend_f${n}`]) === '1' && textOf(a[`email_addr${n}`])) to.push(textOf(a[`email_addr${n}`]));
    }
  }
  const cc = admins.rows.map((r) => textOf(r.email_addr)).filter(Boolean);
  await sendMail({ to: to.length > 0 ? to : cc, cc, subject, text }, HEALTH_MAIN);
}

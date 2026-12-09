// 健康診断を、どこから読み・どこへ書くか。読み先を替えるときは、このファイルだけを替える（いまは EZCraft の内部の口）。
// 審査用のデモは、サーバーに聞かずに見本を返し、書き込みは見本だけを変える（src/demo/demoHealth.ts）。
//
// 書き込みのあとの知らせのメールは、今のページと同じく書き込みとは別に送り、送れなくても登録は済んだものとする。
import {
  cancelReservation as cancelReservationOnServer,
  cancelResult as cancelResultOnServer,
  cancelSpouse as cancelSpouseOnServer,
  fetchCheckupForm,
  fetchHealthHome,
  fetchMarried,
  insertReservation,
  saveResult,
  saveSpouse,
  sendHealthMail,
  updateReservation,
} from '../server/ezcraft/health';
import type { Session } from '../auth/login';
import { demoCheckupForm, demoHealthHome, updateDemoCheckup } from '../demo/demoHealth';
import type { AgencyKind, CheckupForm, CourseCode, HealthHome } from '../models/health';
import { healthMail, termIdOf, type HealthMail, type MailLine } from './healthRules';

export async function loadHealthHome(session: Session, today: string, options: { signal?: AbortSignal } = {}): Promise<HealthHome> {
  if (session.demo) return demoHealthHome(today);
  return fetchHealthHome(today, options);
}

/** 配偶者の受診を登録できるか（健診の行がなければ null） */
export async function loadMarried(session: Session, year: string, today: string, options: { signal?: AbortSignal } = {}): Promise<boolean | null> {
  if (session.demo) return demoCheckupForm(today).checkup.married;
  return fetchMarried(session.username, year, options);
}

export type FormKind = 'reserve' | 'result' | 'spouse';

/** 画面に出すもの。所属か健診の行がなければ、その理由 */
export type FormLoad = { status: 'ok'; form: CheckupForm } | { status: 'noPerson' } | { status: 'noCheckup' };

export async function loadCheckupForm(session: Session, year: string, kind: FormKind, today: string, options: { signal?: AbortSignal } = {}): Promise<FormLoad> {
  if (session.demo) return { status: 'ok', form: demoCheckupForm(today) };
  const by = kind === 'reserve' ? { termId: termIdOf(today) } : ({ year: true } as const);
  const { person, checkup, period } = await fetchCheckupForm(session.username, year, by, options);
  if (!person) return { status: 'noPerson' };
  if (!checkup) return { status: 'noCheckup' };
  return { status: 'ok', form: { person, checkup, period } };
}

/** 書いた人の名前（ページは「姓 名」と半角の空白でつなぐ） */
function writerName(form: CheckupForm): string {
  return form.person.name.replace(/　/g, ' ');
}

function line(form: CheckupForm, course: CourseCode, date: string, agency: string): MailLine {
  return { dept: form.person.deptName, person: form.person.name, course, date, agency };
}

async function mail(form: CheckupForm, today: string, m: HealthMail): Promise<void> {
  try {
    await sendHealthMail(form.person.empId, form.checkup.year, today, m.subject, m.text);
  } catch (e) {
    // ページと同じく、メールが送れなくても登録は済んでいる
    if (__DEV__) console.warn('[健康診断] 知らせのメールを送れませんでした', e instanceof Error ? e.name : '');
  }
}

export type ReservationDraft = { course: CourseCode; dueDate: string; agencyKind: AgencyKind; agencyName: string };

/** 予約を登録する（mode 'new'）か、変える（'update'） */
export async function submitReservation(session: Session, form: CheckupForm, draft: ReservationDraft, mode: 'new' | 'update', today: string): Promise<void> {
  if (session.demo) {
    updateDemoCheckup((c) => ({ ...c, reserved: true, course: draft.course, dueDate: draft.dueDate, reserveAgencyKind: draft.agencyKind, reserveAgencyName: draft.agencyName }));
    return;
  }
  const input = {
    person: form.person,
    year: form.checkup.year,
    termId: termIdOf(today),
    acct: session.username,
    acctName: writerName(form),
    ...draft,
    today,
  };
  const after = line(form, draft.course, draft.dueDate, draft.agencyName);
  if (mode === 'new') {
    await insertReservation(input);
    await mail(form, today, healthMail('reserve', after));
  } else {
    await updateReservation(input);
    const c = form.checkup;
    await mail(form, today, healthMail('reserveUpdate', after, line(form, c.course, c.dueDate, c.reserveAgencyName)));
  }
}

export async function cancelReservation(session: Session, form: CheckupForm, today: string): Promise<void> {
  const c = form.checkup;
  if (session.demo) {
    updateDemoCheckup((d) => ({ ...d, reserved: false, dueDate: '', reserveAgencyKind: '', reserveAgencyName: '' }));
    return;
  }
  await cancelReservationOnServer(form.person.empId, c.year);
  await mail(form, today, healthMail('reserveCancel', line(form, c.course, c.dueDate, c.reserveAgencyName)));
}

export type ResultDraft = { checkupDate: string; agencyKind: AgencyKind; agencyName: string; reported: string };

/** 受診を登録する（初めてでも、やり直しでも）。日か健診機関が変わったときだけメールを送る（ページと同じ） */
export async function submitResult(session: Session, form: CheckupForm, draft: ResultDraft, today: string): Promise<void> {
  const c = form.checkup;
  if (session.demo) {
    updateDemoCheckup((d) => ({ ...d, checkedUp: true, checkupDate: draft.checkupDate, agencyKind: draft.agencyKind, agencyName: draft.agencyName }));
    return;
  }
  await saveResult({
    empId: form.person.empId,
    year: c.year,
    acct: session.username,
    acctName: writerName(form),
    checkupDate: draft.checkupDate,
    agencyKind: draft.agencyKind,
    agencyName: draft.agencyName,
    adjusted: c.adjusted,
    reported: draft.reported,
    today,
  });
  const beforeDate = c.checkedUp ? c.checkupDate : '';
  const beforeName = c.checkedUp ? c.agencyName : '';
  if (beforeDate === draft.checkupDate && beforeName === draft.agencyName) return;
  const after = line(form, c.course, draft.checkupDate, draft.agencyName);
  await mail(form, today, c.checkedUp ? healthMail('resultUpdate', after, line(form, c.course, c.checkupDate, c.agencyName)) : healthMail('result', after));
}

export async function cancelResult(session: Session, form: CheckupForm, today: string): Promise<void> {
  const c = form.checkup;
  if (session.demo) {
    updateDemoCheckup((d) => ({ ...d, checkedUp: false, checkupDate: '', agencyKind: '', agencyName: '' }));
    return;
  }
  await cancelResultOnServer(form.person.empId, c.year, session.username, today);
  await mail(form, today, healthMail('resultCancel', line(form, c.course, c.checkupDate, c.agencyName)));
}

export type SpouseDraft = { date: string; agencyKind: AgencyKind; agencyName: string; name: string };

/** 配偶者の受診を登録する（メールは送らない。ページと同じ） */
export async function submitSpouse(session: Session, form: CheckupForm, draft: SpouseDraft, today: string): Promise<void> {
  if (session.demo) {
    updateDemoCheckup((d) => ({ ...d, spouse: { ...d.spouse, registered: true, date: draft.date, agencyKind: draft.agencyKind, agencyName: draft.agencyName, name: draft.name } }));
    return;
  }
  await saveSpouse({
    empId: form.person.empId,
    year: form.checkup.year,
    acct: session.username,
    acctName: writerName(form),
    ...draft,
    adjusted: form.checkup.spouse.adjusted,
    today,
  });
}

export async function cancelSpouse(session: Session, form: CheckupForm, today: string): Promise<void> {
  if (session.demo) {
    updateDemoCheckup((d) => ({ ...d, spouse: { ...d.spouse, registered: false, date: '', agencyKind: '', agencyName: '' } }));
    return;
  }
  await cancelSpouseOnServer(form.person.empId, form.checkup.year, session.username, today);
}

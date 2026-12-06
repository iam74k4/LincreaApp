// 審査用のデモ（src/demo/）: 決まったユーザー名とパスワードでだけ入る・見本のデータへの登録・どのページも開けること・
// ページのスクリプトが、登録をアプリに知らせること（jsdom で動かす）。
import { JSDOM } from 'jsdom';

import { DEMO_PASSWORD, DEMO_USERNAME, isDemoCredentials, isDemoSession } from '../demo/demoAccount';
import { addDays, isWeekend } from '../demo/demoDates';
import { esc } from '../demo/demoHtml';
import { demoPage, demoStepsDayAllowed, type DemoEnv } from '../demo/demoPages';
import { applyAction, DEMO_APPS, DEMO_PAYSLIP_PASSWORD, initialState, payslips, recordOf, statusOf, unregisteredDays, type DemoState } from '../demo/demoStore';
import { SHORTCUTS } from '../shortcuts/shortcuts';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const NOW = new Date(2026, 10, 24, 10, 0); // 2026-11-24（火）
const ENV: DemoEnv = { health: true, healthSource: 'ヘルスケア', bottomInset: 34 };

function must(result: ReturnType<typeof applyAction>): DemoState {
  if (!result.ok) throw new Error(result.message);
  return result.state;
}

test('決まったユーザー名とパスワードのときだけ、デモで入る', () => {
  expect(isDemoCredentials(DEMO_USERNAME, DEMO_PASSWORD)).toBe(true);
  expect(isDemoCredentials(` ${DEMO_USERNAME.toUpperCase()} `, DEMO_PASSWORD)).toBe(true);
  expect(isDemoCredentials(DEMO_USERNAME, DEMO_PASSWORD.toLowerCase())).toBe(false);
  expect(isDemoCredentials(DEMO_USERNAME, '')).toBe(false);
  expect(isDemoCredentials('taro', DEMO_PASSWORD)).toBe(false);
  expect(isDemoSession({ username: DEMO_USERNAME })).toBe(false); // 名前が同じでも、デモの印がなければ本物
  expect(isDemoSession({ username: DEMO_USERNAME, demo: true })).toBe(true);
});

test('勤務表の見本: 過ぎた平日は登録済み、近い2日だけ未登録。週末は休日、今日と先の日は空', () => {
  const state = initialState(NOW);
  expect(state.today).toBe('2026-11-24');
  expect(unregisteredDays(state)).toEqual(['2026-11-23', '2026-11-20']);
  expect(statusOf(state, '2026-11-19')).toBe('registered');
  expect(statusOf(state, '2026-11-22')).toBe('holiday');
  expect(statusOf(state, '2026-11-24')).toBe('today');
  expect(statusOf(state, '2026-11-25')).toBe('future');
});

test('勤怠実績を登録すると、その日が登録済みになる。おかしな時刻・先の日は断る', () => {
  const state = initialState(NOW);
  const next = must(applyAction(state, 'attendance.save', { day: '2026-11-23', kind: '出勤', start: '09:00', end: '18:00', rest: '01:00', note: '' }));
  expect(statusOf(next, '2026-11-23')).toBe('registered');
  expect(unregisteredDays(next)).toEqual(['2026-11-20']);
  expect(applyAction(state, 'attendance.save', { day: '2026-11-23', kind: '出勤', start: '18:00', end: '09:00', rest: '01:00' }).ok).toBe(false);
  expect(applyAction(state, 'attendance.save', { day: '2026-11-30', kind: '出勤', start: '09:00', end: '18:00', rest: '01:00' }).ok).toBe(false);
  expect(applyAction(state, 'attendance.save', { day: '2026-11-23', kind: '休む', start: '', end: '' }).ok).toBe(false);
  // 有給休暇の日は、時刻を入れなくてよい
  const leave = must(applyAction(state, 'attendance.save', { day: '2026-11-20', kind: '有給休暇' }));
  expect(recordOf(leave, '2026-11-20')).toEqual({ kind: '有給休暇', start: '', end: '', rest: '', note: '' });
});

test('申請と取り下げ・健康診断の予約・歩数・明細のパスワード', () => {
  let state = initialState(NOW);
  state = must(applyAction(state, 'apply.create', { kind: 'zangyo', day: '2026-11-24', detail: '21:00', reason: '障害対応' }));
  expect(state.applications[0]).toMatchObject({ kind: 'zangyo', status: '承認待ち', detail: '21:00' });
  expect(applyAction(state, 'apply.create', { kind: 'yukyu', day: '2026-11-24', detail: '全日', reason: '私用' }).ok).toBe(false); // 今日の有給は断る
  expect(applyAction(state, 'apply.create', { kind: 'zangyo', day: '2026-11-24', detail: '21:00', reason: '' }).ok).toBe(false);
  state = must(applyAction(state, 'apply.cancel', { id: state.applications[0].id }));
  expect(state.applications[0].status).toBe('取り下げ');
  expect(applyAction(state, 'apply.cancel', { id: state.applications[0].id }).ok).toBe(false); // 2回は取り下げない

  state = must(applyAction(state, 'health.reserve', { day: '2026-12-02', time: '10:30', place: '本社 健康管理室' }));
  expect(state.reservation).toEqual({ day: '2026-12-02', time: '10:30', place: '本社 健康管理室' });
  expect(must(applyAction(state, 'health.cancel', {})).reservation).toBeNull();

  state = must(applyAction(state, 'walk.save', { day: '2026-11-24', steps: '8,421' }));
  expect(state.steps['2026-11-24']).toBe(8421);
  expect(applyAction(state, 'walk.save', { day: '2026-11-24', steps: '-1' }).ok).toBe(false);
  expect(applyAction(state, 'walk.save', { day: '2026-11-25', steps: '100' }).ok).toBe(false);

  expect(applyAction(state, 'payslip.unlock', { password: 'x' }).ok).toBe(false);
  expect(must(applyAction(state, 'payslip.unlock', { password: DEMO_PAYSLIP_PASSWORD })).payslipUnlocked).toBe(true);
  expect(applyAction(state, 'server.write', {}).ok).toBe(false); // 知らない操作
});

test('明細は、支給日が来た新しい 6 か月ぶん（12 月・6 月は賞与も）', () => {
  const slips = payslips(initialState(NOW));
  expect(slips[0].title).toBe('2026年10月 給与'); // 11 月 25 日はまだ
  expect(slips.filter((s) => s.id.startsWith('salary-'))).toHaveLength(6);
  expect(slips.map((s) => s.title)).toContain('2026年6月 賞与');
});

test('歩数を読むのは、今日から 30 日前までの日だけ', () => {
  const state = initialState(NOW);
  expect(demoStepsDayAllowed(state, '2026-11-24')).toBe(true);
  expect(demoStepsDayAllowed(state, '2026-11-25')).toBe(false);
  expect(demoStepsDayAllowed(state, addDays('2026-11-24', -31))).toBe(false);
  expect(demoStepsDayAllowed(state, 'today')).toBe(false);
});

/** ページの中のリンク（data-open）の行き先 */
function linksOf(html: string): { form: string; q: string; app: string }[] {
  const doc = new JSDOM(html).window.document;
  return Array.from(doc.querySelectorAll('[data-open]')).map((el) => ({
    form: el.getAttribute('data-open') ?? '',
    q: el.getAttribute('data-q') ?? '',
    app: el.getAttribute('data-app') ?? '',
  }));
}

test('マイアプリ・近道から、リンクをたどって開けるページは、どれも「デモでは開けません」にならない', () => {
  let state = initialState(NOW);
  state = must(applyAction(state, 'payslip.unlock', { password: DEMO_PAYSLIP_PASSWORD }));
  const start = [
    ...DEMO_APPS.map((a) => ({ app: a.logicName, form: a.formName, q: '' })),
    ...SHORTCUTS.map((s) => ({ app: s.app, form: s.direct.form, q: '' })),
  ];
  const seen = new Set<string>();
  const queue = [...start];
  while (queue.length) {
    const { app, form, q } = queue.shift()!;
    const key = `${app}/${form}?${q}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const page = demoPage(state, app, form, q, ENV);
    expect([key, page.html.includes('デモでは開けません')]).toEqual([key, false]);
    expect([key, page.title]).not.toEqual([key, '']);
    for (const link of linksOf(page.html)) queue.push({ app: link.app || app, form: link.form, q: link.q });
  }
  expect(seen.size).toBeGreaterThan(20);
});

test('勤務表の先の平日から、その日の有給休暇を申請できる（日付が入った申請の画面がシートで開く）', () => {
  let state = initialState(NOW);
  const friday = '2026-11-27';
  // 勤務表: 先の平日は開ける。先の週末は開けない
  const list = new JSDOM(demoPage(state, 'L_Tims', 'frmAttendance', '', ENV).html).window.document;
  const opens = Array.from(list.querySelectorAll('[data-open=frmAttendanceDtl]')).map((el) => el.getAttribute('data-q'));
  expect(opens).toContain(`day=${friday}`);
  expect(opens).not.toContain('day=2026-11-28'); // 土曜
  // 日の画面: 登録はできないが、「この日の有給休暇を申請する」がある
  const day = new JSDOM(demoPage(state, 'L_Tims', 'frmAttendanceDtl', `day=${friday}`, ENV).html).window.document;
  expect(day.body.textContent).toContain('先の日は、まだ登録できません');
  const link = day.querySelector('[data-open=frmApply_yukyu]')!;
  expect([link.getAttribute('data-q'), link.getAttribute('data-sheet')]).toEqual([`day=${friday}`, '1']);
  // 申請の画面: その日付が入っている
  const dateOf = (q: string) =>
    (new JSDOM(demoPage(state, 'L_Tims', 'frmApply_yukyu', q, ENV).html).window.document.querySelector('[name=day]') as HTMLInputElement).value;
  expect(dateOf(`day=${friday}`)).toBe(friday);
  // 近道から（日付なし）・今日や過ぎた日・形のおかしい日付は、これまでどおり 1 週間後
  expect(dateOf('')).toBe('2026-12-01');
  expect(dateOf('day=2026-11-24')).toBe('2026-12-01');
  expect(dateOf('day=%3Cb%3E')).toBe('2026-12-01');
  // 申請したあと: 勤務表に「申請中」と出て、日の画面のボタンは出ない（二重に申請しない）
  state = must(applyAction(state, 'apply.create', { kind: 'yukyu', day: friday, detail: '全日', reason: '私用のため' }));
  expect(demoPage(state, 'L_Tims', 'frmAttendance', '', ENV).html).toContain('有給休暇（全日）を申請中');
  const after = new JSDOM(demoPage(state, 'L_Tims', 'frmAttendanceDtl', `day=${friday}`, ENV).html).window.document;
  expect(after.querySelector('[data-open=frmApply_yukyu]')).toBeNull();
  expect(after.body.textContent).toContain('申請中です');
  // 週末と、形のおかしい日付の日の画面には、ボタンを出さない
  expect(demoPage(state, 'L_Tims', 'frmAttendanceDtl', 'day=2026-11-28', ENV).html).not.toContain('frmApply_yukyu');
  expect(demoPage(state, 'L_Tims', 'frmAttendanceDtl', 'day=zzz', ENV).html).not.toContain('frmApply_yukyu');
});

test('勤務表は、上に出した日を下でくり返さない。今日が休みの日なら、大きなボタンで登録をすすめない', () => {
  // 平日: 上に今日と未登録の日、下は「ほかの日」（同じ日を 2 回出さない）
  const weekday = new JSDOM(demoPage(initialState(NOW), 'L_Tims', 'frmAttendance', '', ENV).html).window.document;
  const days = Array.from(weekday.querySelectorAll('[data-open=frmAttendanceDtl]')).map((el) => el.getAttribute('data-q'));
  expect(days.filter((q) => q === 'day=2026-11-24')).toHaveLength(2); // 今日の行と「今日の勤怠を登録する」
  expect(days.filter((q) => q === 'day=2026-11-23')).toHaveLength(1);
  const heads = Array.from(weekday.querySelectorAll('h2')).map((h) => h.textContent);
  expect(heads).toEqual(['今日', '過ぎたのに未登録の日（2日）', 'ほかの日']);
  expect(weekday.body.textContent).toContain('今日の勤怠を登録する');
  // 日曜: 今日は「所定休日」。大きなボタンは出さない（行からは開ける）
  const sunday = initialState(new Date(2026, 11, 6, 10, 0));
  const holiday = new JSDOM(demoPage(sunday, 'L_Tims', 'frmAttendance', '', ENV).html).window.document;
  expect(holiday.body.textContent).not.toContain('今日の勤怠を登録する');
  const todayRow = holiday.querySelector('[data-q="day=2026-12-06"]')!;
  expect(todayRow.textContent).toContain('所定休日');
  expect(todayRow.textContent).toContain('今日');
});

test('申請の状況は、日付の新しい順に並ぶ', () => {
  let state = initialState(NOW);
  state = must(applyAction(state, 'apply.create', { kind: 'yukyu', day: '2026-11-26', detail: '全日', reason: '私用のため' }));
  const doc = new JSDOM(demoPage(state, 'L_Tims', 'frmApply', '', ENV).html).window.document;
  // 行の 1 つめの説明（「11月26日（木）・全日」）から、月と日を読む（見本の申請は、どれも同じ年）
  const order = Array.from(doc.querySelectorAll('h2 + .card .row'))
    .map((row) => /(\d+)月(\d+)日/.exec(row.querySelector('.sub')?.textContent ?? ''))
    .map((m) => (m ? Number(m[1]) * 100 + Number(m[2]) : 0));
  expect(order).toHaveLength(state.applications.length);
  expect(order).toContain(1126);
  expect(order).toEqual([...order].sort((a, b) => b - a));
});

test('メニューの札は、自分が出して返事を待っている申請を「申請中」と書く（本物の「承認待ち」は、自分が承認する申請のこと）', () => {
  const html = demoPage(initialState(NOW), 'L_Tims', 'frmLTiMSTop', '', ENV).html;
  expect(html).toMatch(/申請中 \d+/);
  expect(html).not.toContain('承認待ち');
});

test('Walk the Talk の今月のポイントは、日ごとのポイント（1日 1,000 歩ごとに 1）の合計', () => {
  // 1,900 歩の日が 2 日: 日ごとに数えると 1 + 1 = 2（月の歩数 3,800 から数えた 3 ではない）
  const state: DemoState = { ...initialState(NOW), steps: { '2026-11-23': 1900, '2026-11-24': 1900, '2026-10-31': 9999 } };
  const doc = new JSDOM(demoPage(state, 'YIF_walk_the_talk', 'frmWalkTop', '', ENV).html).window.document;
  const card = doc.querySelector('.card.center')?.textContent ?? '';
  expect(card).toContain('3,800');
  expect(card).toContain('2 ポイント');
  const daily = Array.from(doc.querySelectorAll('.row .sub'))
    .map((el) => /^(\d+) ポイント$/.exec(el.textContent ?? ''))
    .reduce((sum, m) => sum + (m ? Number(m[1]) : 0), 0);
  expect(daily).toBe(2);
});

test('知らない画面は「デモでは開けません」。入れた文字は HTML として読まれない', () => {
  const state = initialState(NOW);
  expect(demoPage(state, 'L_Tims', 'frmUnknown', '', ENV).html).toContain('デモでは開けません');
  const saved = must(applyAction(state, 'attendance.save', { day: '2026-11-23', kind: '出勤', start: '09:00', end: '18:00', rest: '01:00', note: '<img src=x onerror=alert(1)>' }));
  const html = demoPage(saved, 'L_Tims', 'frmAttendanceDtl', 'day=2026-11-23', ENV).html;
  expect(html).toContain(esc('<img src=x onerror=alert(1)>'));
  expect(html).not.toContain('<img src=x');
});

const opened: JSDOM[] = [];
afterEach(() => opened.splice(0).forEach((d) => d.window.close()));

/** ページを jsdom で動かし、アプリへの知らせを集める */
function run(html: string) {
  const posted: Record<string, unknown>[] = [];
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(window) {
      (window as unknown as { ReactNativeWebView: unknown }).ReactNativeWebView = {
        postMessage: (data: string) => posted.push(JSON.parse(data)),
      };
    },
  });
  opened.push(dom);
  return { window: dom.window, document: dom.window.document, posted };
}

test('ページの登録の form は、入れた値をアプリに送り、返事を受けたら閉じる', () => {
  jest.useFakeTimers();
  try {
    const page = demoPage(initialState(NOW), 'L_Tims', 'frmAttendanceDtl', 'day=2026-11-23', ENV);
    const { window, document, posted } = run(page.html);
    const form = document.querySelector('form')!;
    (form.querySelector('[name=start]') as HTMLInputElement).value = '08:30';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    expect(posted[0]).toMatchObject({
      type: 'action',
      action: 'attendance.save',
      back: true,
      data: { day: '2026-11-23', kind: expect.any(String), start: '08:30', end: '18:00', rest: '01:00', note: '' },
    });
    (window as unknown as { __demoResult: (id: string, ok: boolean, m: string) => void }).__demoResult(posted[0].id as string, true, '登録しました');
    expect(document.getElementById('demo-toast')!.textContent).toBe('登録しました');
    jest.advanceTimersByTime(1000);
    expect(posted[1]).toEqual({ type: 'back' });
  } finally {
    jest.useRealTimers();
  }
});

test('断られたら、ページにその文を出して閉じない', () => {
  const page = demoPage(initialState(NOW), 'L_Tims', 'frmApply_zangyo', '', ENV);
  const { window, document, posted } = run(page.html);
  document.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  (window as unknown as { __demoResult: (id: string, ok: boolean, m: string) => void }).__demoResult(posted[0].id as string, false, '理由を入れてください。');
  expect(document.querySelector('.error')!.textContent).toBe('理由を入れてください。');
  expect(posted).toHaveLength(1);
});

test('リンクを押すと、次の画面を開く知らせ。Walk the Talk は端末の歩数を読んで欄に入れる', () => {
  const top = run(demoPage(initialState(NOW), 'L_Tims', 'frmLTiMSTop', '', ENV).html);
  (top.document.querySelector('[data-open=frmAttendance]') as HTMLElement).click();
  expect(top.posted[0]).toEqual({ type: 'open', app: '', form: 'frmAttendance', q: '', sheet: false });

  const walk = run(demoPage(initialState(NOW), 'YIF_walk_the_talk', 'frmWalkInput', 'day=2026-11-24', ENV).html);
  (walk.document.getElementById('read') as HTMLButtonElement).click();
  expect(walk.posted[0]).toMatchObject({ type: 'steps', day: '2026-11-24' });
  (walk.window as unknown as { __demoSteps: (id: string, steps: number | null) => void }).__demoSteps(walk.posted[0].id as string, 7345);
  expect((walk.document.getElementById('steps') as HTMLInputElement).value).toBe('7345');

  // 歩数を読めない端末では、読み込みのボタンを出さない
  const manual = demoPage(initialState(NOW), 'YIF_walk_the_talk', 'frmWalkInput', 'day=2026-11-24', { ...ENV, health: false });
  expect(run(manual.html).document.getElementById('read')).toBeNull();
});

test('健康診断の予約は、1 週間より先の平日から選ぶ', () => {
  const html = demoPage(initialState(NOW), 'L_HealthCare', 'frmHealthReserve', '', ENV).html;
  const days = linksOfOptions(html);
  expect(days.length).toBe(8);
  expect(days.every((d) => d >= '2026-12-01' && !isWeekend(d))).toBe(true);
});

function linksOfOptions(html: string): string[] {
  const doc = new JSDOM(html).window.document;
  return Array.from(doc.querySelectorAll('select[name=day] option')).map((o) => o.getAttribute('value') ?? '');
}

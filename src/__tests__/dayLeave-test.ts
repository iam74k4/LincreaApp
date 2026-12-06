// 勤務表の日（勤怠実績登録）から、その日の有給休暇を申請する（src/webview/page/timsSkin.ts の DAY_LEAVE_JS）。
// ページの中で動く JavaScript を、jsdom のページでそのまま動かす。
// ページのほかの部分から使うもの（textOf・typeInto）は、timsSkin.ts と同じ動きのものを渡す。
import { JSDOM } from 'jsdom';

import { allowedFrom, parseBridgeMessage } from '../webview/bridge';
import { SHORTCUTS } from '../shortcuts/shortcuts';
import { DAY_LEAVE_JS } from '../webview/page/timsSkin';

type DayLeave = {
  dtlDate: () => string;
  dayLeaveCard: (form: Element) => void;
  prefillLeave: (form: Element) => void;
};

const opened: JSDOM[] = [];
afterEach(() => {
  opened.splice(0).forEach((d) => d.window.close());
  jest.useRealTimers();
});

/** ページを作り、DAY_LEAVE_JS を入れる。posted は、アプリへの知らせ */
function page(body: string, prefill?: Record<string, string>) {
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`);
  opened.push(dom);
  const { window } = dom;
  const { document } = window;
  const posted: string[] = [];
  const w = window as unknown as { ReactNativeWebView: unknown; __myappPrefill?: Record<string, string> };
  w.ReactNativeWebView = { postMessage: (data: string) => posted.push(data) };
  if (prefill) w.__myappPrefill = prefill;
  const textOf = (id: string) => (document.getElementById(id)?.textContent ?? '').trim();
  const typed: string[] = [];
  const typeInto = (input: HTMLInputElement | null, value: string) => {
    if (!input) return;
    input.value = value;
    typed.push(`${input.parentElement?.id}=${value}`);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const js = new Function(
    'window',
    'document',
    'textOf',
    'typeInto',
    'setTimeout',
    `${DAY_LEAVE_JS}\nreturn { dtlDate: dtlDate, dayLeaveCard: dayLeaveCard, prefillLeave: prefillLeave };`,
  )(window, document, textOf, typeInto, setTimeout) as DayLeave;
  return { window, document, posted, typed, js };
}

/** 勤怠実績登録（frmAttendanceDtl）の骨組み。copy は「ほかの日の入力をこの日にコピー」のカードがあるか。times は出勤と退勤の時刻 */
function dayPage(date: string, workType: string, copy = true, times: [string, string] = ['', '']) {
  return `<div id="frmAttendanceDtl"><div id="host">
  <div id="frmAttendanceDtl_R2"><span id="frmAttendanceDtl_lblDt">${date}</span><span id="frmAttendanceDtl_work_tp">${workType}</span>
    <div id="frmAttendanceDtl_work_stt_tm"><input value="${times[0]}"></div><div id="frmAttendanceDtl_work_end_tm"><input value="${times[1]}"></div></div>
  ${copy ? '<div class="myapp-copy"></div>' : ''}
  <div id="frmAttendanceDtl_R3"></div>
</div></div>`;
}

describe('日の画面のカード（dayLeaveCard）', () => {
  test('平日には「有給休暇を申請」を、コピーのカードの下に出す', () => {
    const { document, js } = page(dayPage('2026/12/8(火)', '一般・平日'));
    const form = document.getElementById('frmAttendanceDtl')!;
    js.dayLeaveCard(form);
    const card = document.querySelector('.myapp-leave') as HTMLElement;
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain('有給休暇を申請');
    expect(card.previousElementSibling?.className).toBe('myapp-copy');
    expect(card.nextElementSibling?.id).toBe('frmAttendanceDtl_R3');
  });

  test('何度呼んでも、カードは1枚（ページが変わるたびに呼ばれる）', () => {
    const { document, js } = page(dayPage('2026/12/08', '一般・平日'));
    const form = document.getElementById('frmAttendanceDtl')!;
    js.dayLeaveCard(form);
    js.dayLeaveCard(form);
    expect(document.querySelectorAll('.myapp-leave')).toHaveLength(1);
  });

  test('コピーのカードがなければ、勤怠日のカードのすぐ下に出す', () => {
    const { document, js } = page(dayPage('2026/12/08', '一般・平日', false));
    js.dayLeaveCard(document.getElementById('frmAttendanceDtl')!);
    expect(document.querySelector('.myapp-leave')?.previousElementSibling?.id).toBe('frmAttendanceDtl_R2');
  });

  test.each(['法定休日', '所定休日'])('休みの日（%s）には出さない', (workType) => {
    const { document, js } = page(dayPage('2026/12/06', workType));
    js.dayLeaveCard(document.getElementById('frmAttendanceDtl')!);
    expect((document.querySelector('.myapp-leave') as HTMLElement).hidden).toBe(true);
  });

  test('過ぎた日でも、時刻が入っている日（もう働いた日）には出さない。今日・先の日・時刻が空の過ぎた日には出す', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 6, 10, 0)); // 2026-12-06
    const hidden = (date: string, times: [string, string]) => {
      const { document, js } = page(dayPage(date, '一般・平日', true, times));
      js.dayLeaveCard(document.getElementById('frmAttendanceDtl')!);
      return (document.querySelector('.myapp-leave') as HTMLElement).hidden;
    };
    expect(hidden('2026/12/04', ['09:00', '17:30'])).toBe(true); // 過ぎた日・働いた
    expect(hidden('2026/12/04', ['', ''])).toBe(false); // 過ぎた日・時刻が空
    expect(hidden('2026/12/04', ['09:00', ''])).toBe(false); // 退勤がまだ空
    expect(hidden('2026/12/06', ['09:00', '17:30'])).toBe(false); // 今日
    expect(hidden('2026/12/08', ['09:00', '17:30'])).toBe(false); // 先の日
  });

  test('日付がまだ読めないあいだは出さず、読めたら出す', () => {
    const { document, js } = page(dayPage('', ''));
    const form = document.getElementById('frmAttendanceDtl')!;
    js.dayLeaveCard(form);
    const card = document.querySelector('.myapp-leave') as HTMLElement;
    expect(card.hidden).toBe(true);
    card.querySelector('button')!.click();
    document.getElementById('frmAttendanceDtl_lblDt')!.textContent = '2026/12/08';
    document.getElementById('frmAttendanceDtl_work_tp')!.textContent = '一般・平日';
    js.dayLeaveCard(form);
    expect(card.hidden).toBe(false);
  });

  test('押すと、その日付を入れた有給休暇申請を開くようアプリに知らせる（近道にある画面で、アプリが受け付ける形）', () => {
    const { document, posted, js } = page(dayPage('2026/12/8(火)', '一般・平日'));
    js.dayLeaveCard(document.getElementById('frmAttendanceDtl')!);
    (document.querySelector('.myapp-leave button') as HTMLElement).click();
    expect(posted).toHaveLength(1);
    const message = parseBridgeMessage(posted[0]);
    expect(message).toEqual({ type: 'apply', form: 'frmApply_yukyu', prefill: { date: '2026/12/08' }, auto: false });
    expect(message && allowedFrom(message, 'L_Tims')).toBe(true);
    // アプリは、近道にある申請の画面だけを開く（src/shortcuts/openShortcut.ts の openApplication）
    expect(SHORTCUTS.some((s) => s.direct.form === 'frmApply_yukyu')).toBe(true);
  });

  test('別の日を開き直したら、その日の日付で知らせる', () => {
    const { document, posted, js } = page(dayPage('2026/12/08', '一般・平日'));
    const form = document.getElementById('frmAttendanceDtl')!;
    js.dayLeaveCard(form);
    document.getElementById('frmAttendanceDtl_lblDt')!.textContent = '2026/12/09';
    js.dayLeaveCard(form);
    (document.querySelector('.myapp-leave button') as HTMLElement).click();
    expect(JSON.parse(posted[0]).prefill).toEqual({ date: '2026/12/09' });
  });
});

/** 有給休暇申請（frmApply_yukyu）の日付の欄 */
const LEAVE_FORM = `<div id="frmApply_yukyu">
  <div id="frmApply_yukyu_dt_from"><input></div>
  <div id="frmApply_yukyu_dt_to"><input></div>
</div>`;

describe('有給休暇申請に日付を入れておく（prefillLeave）', () => {
  test('日の画面から開いたときは、開始と終了にその日付を入れる', () => {
    jest.useFakeTimers();
    const { document, js } = page(LEAVE_FORM, { date: '2026/12/08' });
    js.prefillLeave(document.getElementById('frmApply_yukyu')!);
    expect((document.querySelector('#frmApply_yukyu_dt_from input') as HTMLInputElement).value).toBe('2026/12/08');
    expect((document.querySelector('#frmApply_yukyu_dt_to input') as HTMLInputElement).value).toBe('2026/12/08');
  });

  test('近道から開いたとき（入れておく値がない）は、何も入れない', () => {
    const { document, typed, js } = page(LEAVE_FORM);
    js.prefillLeave(document.getElementById('frmApply_yukyu')!);
    expect(typed).toEqual([]);
  });

  test('入れるのは1回だけ（使う人が開始を直したあと、元に戻さない）', () => {
    jest.useFakeTimers();
    const { document, js } = page(LEAVE_FORM, { date: '2026/12/08' });
    const form = document.getElementById('frmApply_yukyu')!;
    js.prefillLeave(form);
    jest.advanceTimersByTime(2000);
    const from = document.querySelector('#frmApply_yukyu_dt_from input') as HTMLInputElement;
    const to = document.querySelector('#frmApply_yukyu_dt_to input') as HTMLInputElement;
    from.value = '2026/12/10';
    to.value = '2026/12/11';
    js.prefillLeave(form);
    jest.advanceTimersByTime(2000);
    expect([from.value, to.value]).toEqual(['2026/12/10', '2026/12/11']);
  });

  test('開いてすぐ EZCraft が終了を入れ直しても、少し待ってから入れ直す', () => {
    jest.useFakeTimers();
    const { document, js } = page(LEAVE_FORM, { date: '2026/12/08' });
    js.prefillLeave(document.getElementById('frmApply_yukyu')!);
    const to = document.querySelector('#frmApply_yukyu_dt_to input') as HTMLInputElement;
    to.value = '';
    jest.advanceTimersByTime(400);
    expect(to.value).toBe('2026/12/08');
  });

  test('日付の欄がまだないときは待ち、欄ができてから入れる', () => {
    jest.useFakeTimers();
    const { document, js } = page('<div id="frmApply_yukyu"></div>', { date: '2026/12/08' });
    const form = document.getElementById('frmApply_yukyu')!;
    js.prefillLeave(form);
    form.innerHTML = '<div id="frmApply_yukyu_dt_from"><input></div><div id="frmApply_yukyu_dt_to"><input></div>';
    js.prefillLeave(form);
    expect((document.querySelector('#frmApply_yukyu_dt_from input') as HTMLInputElement).value).toBe('2026/12/08');
  });
});

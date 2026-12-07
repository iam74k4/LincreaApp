// 日の画面（勤怠実績登録）の、時刻の欄と「勤務時間」の札（src/webview/page/timsSkin.ts）。
//   - 空の時刻の欄に、何を入れる欄かを出す（出勤・退勤・開始・終了。休憩の2組目には見出しがなく、どの箱が何か分からなかった）
//   - 空の「勤務時間」に「—」を出すための印。EZCraft が空の札に空白の字を入れることがあり、CSS の :empty だけでは出なかった
// （どちらも 2026-12-07）。勤怠の見た目の直しを、そのまま jsdom で動かす（bottomBar-test.ts と同じ）。
import { JSDOM, VirtualConsole } from 'jsdom';

import { buildSkinScript } from '../webview/page/ezcraftSkin';

let dom: JSDOM;
let doc: Document;

function open(workTime: string) {
  const field = (name: string) => `<div id="frmAttendanceDtl_${name}" class="tcc-component time"><input type="text" value=""></div>`;
  dom = new JSDOM(
    `<!doctype html><html><head></head><body>
      <div id="frmAttendanceDtl" class="tcc-form form-content">
        ${['work_stt_tm', 'work_end_tm', 'break_tm_from1', 'break_tm_to1', 'break_tm_from2', 'break_tm_to2', 'leave_tm_from1', 'leave_tm_to1'].map(field).join('')}
        <div id="frmAttendanceDtl_work_tm" class="tcc-component label"><span class="tcc-label-text">${workTime}</span></div>
      </div>
    </body></html>`,
    { runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: new VirtualConsole() },
  );
  doc = dom.window.document;
  const w = dom.window as unknown as Record<string, unknown> & { eval: (js: string) => unknown };
  w.ReactNativeWebView = { postMessage: () => {} };
  w.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  w.eval(buildSkinScript('L_Tims'));
  (dom.window as unknown as { __myappRestyleNow: () => void }).__myappRestyleNow();
}
afterEach(() => dom.window.close());

const hint = (name: string) => doc.querySelector<HTMLInputElement>(`#frmAttendanceDtl_${name} input`)!.placeholder;
const workTime = () => doc.querySelector('#frmAttendanceDtl_work_tm .tcc-label-text')!;

test('空の時刻の欄に、何を入れる欄かを出す（実績は 出勤・退勤、休憩と休暇は 開始・終了）', () => {
  open('');
  expect([hint('work_stt_tm'), hint('work_end_tm')]).toEqual(['出勤', '退勤']);
  expect([hint('break_tm_from1'), hint('break_tm_to1'), hint('break_tm_from2'), hint('break_tm_to2')]).toEqual(['開始', '終了', '開始', '終了']);
  expect([hint('leave_tm_from1'), hint('leave_tm_to1')]).toEqual(['開始', '終了']);
});

test('「勤務時間」の札が空白の字だけでも、空の印を付ける（CSS が「—」を出す）', () => {
  open(' \n ');
  expect(workTime().hasAttribute('data-myapp-blank')).toBe(true);
});

test('「勤務時間」に時間が入っているときは、空の印を付けない（頭の 0 を取った形で見せる）', () => {
  open('08:00');
  expect(workTime().hasAttribute('data-myapp-blank')).toBe(false);
  expect(workTime().getAttribute('data-myapp-time')).toBe('8:00');
});

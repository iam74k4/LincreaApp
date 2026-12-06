// Walk the Talk の「目標歩数の設定」: 変更の期限を過ぎた週に印を付ける（src/webview/page/appStyles.ts の GOAL_LOCK_JS）。
// ページの中で動く JavaScript を、jsdom のページでそのまま動かす。
import { JSDOM } from 'jsdom';

import { GOAL_LOCK_JS } from '../webview/page/appStyles';

const opened: JSDOM[] = [];
afterEach(() => {
  opened.splice(0).forEach((d) => d.window.close());
  jest.useRealTimers();
});

const G = (id: string) => `stepGoalSet_id_2026Walk_${id}`;
// 週・入力欄・「歩」・期限（EZCraft の部品の名前。appStyles.ts の GOAL_WEEKS と同じ並び）
const WEEKS = [
  ['lbl45', 'numTargetSteps1', 'lbl16', 'lbl49'],
  ['lbl39', 'numTargetSteps2', 'lbl38', 'lbl50'],
  ['lbl42', 'numTargetSteps3', 'lbl41', 'lbl51'],
  ['lbl47', 'numTargetSteps4', 'lbl46', 'lbl52'],
];

/** 目標歩数の設定のページ。untils は、週ごとの期限の文 */
function page(untils: string[], form = true) {
  const rows = WEEKS.map(
    ([week, input, unit, until], i) =>
      `<div id="${G(week)}">週</div><div id="${G(input)}"><input value="10000"></div><div id="${G(unit)}">歩</div><div id="${G(until)}"><span class="tcc-label-text">${untils[i] ?? ''}</span></div>`,
  ).join('');
  const dom = new JSDOM(`<!doctype html><html><body>${form ? `<div id="stepGoalSet_id_2026Walk">${rows}</div>` : rows}</body></html>`);
  opened.push(dom);
  const { document } = dom.window;
  const goalLocks = new Function('document', `${GOAL_LOCK_JS}\nreturn goalLocks;`)(document) as () => void;
  /** 週ごとに、印の付いた部品の数（0 = 付いていない・4 = 週・欄・歩・期限のどれにも） */
  const locked = () => WEEKS.map((ids) => ids.filter((id) => document.getElementById(G(id))!.hasAttribute('data-myapp-locked')).length);
  return { document, goalLocks, locked };
}

describe('目標歩数の設定: 期限を過ぎた週（goalLocks）', () => {
  test('期限を過ぎた週の、週・欄・歩・期限に印を付ける。期限の日と、先の期限の週には付けない', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 6, 22, 0)); // 2026-12-06
    const { goalLocks, locked } = page(['※変更期限は11/17まで', '※変更期限は11/24まで', '※変更期限は12/6まで', '※変更期限は12/7まで']);
    goalLocks();
    expect(locked()).toEqual([4, 4, 0, 0]);
  });

  test('日が変わって期限を過ぎたら、次に呼ばれたときに印を付ける。何度呼んでも同じ', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 7, 9, 0));
    const { goalLocks, locked } = page(['※変更期限は11/24まで', '※変更期限は11/30まで', '※変更期限は12/7まで', '※変更期限は12/14まで']);
    goalLocks();
    goalLocks();
    expect(locked()).toEqual([4, 4, 0, 0]);
    jest.setSystemTime(new Date(2026, 11, 8, 0, 5));
    goalLocks();
    expect(locked()).toEqual([4, 4, 4, 0]);
  });

  test('年をまたぐ週: 12月の期限は、1月に見ると過ぎている。1月の期限は、12月に見るとまだ先', () => {
    jest.useFakeTimers().setSystemTime(new Date(2027, 0, 3, 12, 0)); // 2027-01-03
    const a = page(['※変更期限は12/21まで', '※変更期限は12/28まで', '※変更期限は1/4まで', '※変更期限は1/11まで']);
    a.goalLocks();
    expect(a.locked()).toEqual([4, 4, 0, 0]);
    jest.setSystemTime(new Date(2026, 11, 30, 12, 0)); // 2026-12-30
    const b = page(['※変更期限は12/14まで', '※変更期限は12/21まで', '※変更期限は12/28まで', '※変更期限は1/4まで']);
    b.goalLocks();
    expect(b.locked()).toEqual([4, 4, 4, 0]);
  });

  test('期限が読めない週には付けない。EZCraft が期限を書き換えたら、印も決め直す', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 6, 22, 0));
    const { document, goalLocks, locked } = page(['', '期限なし', '※変更期限は11/30まで', '※変更期限は12/7まで']);
    goalLocks();
    expect(locked()).toEqual([0, 0, 4, 0]);
    document.querySelector(`#${G('lbl51')} .tcc-label-text`)!.textContent = '※変更期限は12/14まで';
    goalLocks();
    expect(locked()).toEqual([0, 0, 0, 0]);
  });

  test('目標歩数の設定の画面でなければ、何もしない', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 6, 22, 0));
    const { goalLocks, locked } = page(['※変更期限は11/17まで', '', '', ''], false);
    goalLocks();
    expect(locked()).toEqual([0, 0, 0, 0]);
  });
});

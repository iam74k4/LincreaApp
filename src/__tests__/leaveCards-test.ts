// 休暇照会のカード（src/webview/page/timsSkin.ts の LEAVE_CARDS_JS）。
// ページの中で動く JavaScript を、jsdom のページでそのまま動かす。
import { JSDOM } from 'jsdom';

import { LEAVE_CARDS_JS } from '../webview/page/timsSkin';

const opened: JSDOM[] = [];
afterEach(() => {
  opened.splice(0).forEach((d) => d.window.close());
});

/** 休暇照会の表の1行。months は 4月分〜3月分（列 3〜14）の値。total は合計（列 15） */
function row(name: string, kind: string, months: Record<number, string>, total = '') {
  const cell = (col: number, text: string) => `<td class="frmApply_grdLeave_tdCol${col}"><div>${text}</div></td>`;
  const cols = Array.from({ length: 12 }, (_, i) => cell(3 + i, months[3 + i] ?? '')).join('');
  return `<tr>${cell(1, name)}${cell(2, kind)}${cols}${cell(15, total)}</tr>`;
}

/** ページを作り、LEAVE_CARDS_JS を入れて leaveCards を返す */
function page(rows: string) {
  const dom = new JSDOM(
    `<!doctype html><html><body><div id="frmApply_grdLeave"><div class="TccGridBodyScroll"><table><tbody>${rows}</tbody></table></div></div></body></html>`,
  );
  opened.push(dom);
  const { document } = dom.window;
  const leaveCards = new Function('document', `${LEAVE_CARDS_JS}\nreturn leaveCards;`)(document) as () => void;
  const heads = () =>
    Array.from(document.querySelectorAll('td.frmApply_grdLeave_tdCol1')).map((td) => ({
      head: td.getAttribute('data-myapp-head'),
      now: td.getAttribute('data-myapp-now'),
    }));
  return { document, leaveCards, heads };
}

// EZCraft の表: 休暇の名前は真ん中の行（使用数）にだけある。4月分 = 列 3、8月分 = 列 7、11月分 = 列 10
const PAID = [
  row('', '付与数', { 3: '27日 6時間' }, '27日 6時間'),
  row('有休', '使用数', { 3: '1日', 7: '5日 1時間', 10: '1日' }, '7日 1時間'),
  row('', '残数', { 3: '26日 6時間', 7: '21日 5時間', 10: '19日 5時間' }, '----'),
].join('');

describe('休暇照会のカード（leaveCards）', () => {
  test('どのカードにも「有休・付与数」のような見出しを付け、種類の列は隠す', () => {
    const { document, leaveCards, heads } = page(PAID);
    leaveCards();
    expect(heads().map((h) => h.head)).toEqual(['有休・付与数', '有休・使用数', '有休・残数']);
    expect(document.querySelectorAll('td.frmApply_grdLeave_tdCol2[data-myapp-dup]')).toHaveLength(3);
  });

  test('残数のカードには、いちばん新しい月の残りを出す。付与数・使用数には出さない', () => {
    const { leaveCards, heads } = page(PAID);
    leaveCards();
    expect(heads().map((h) => h.now)).toEqual([null, null, '19日 5時間（11月分）']);
  });

  test('先の月の値（申請した分を引いた予定の残り）があれば、その月を書いて出す', () => {
    const { leaveCards, heads } = page(
      [row('', '付与数', { 3: '20日' }), row('有休', '使用数', { 12: '2日' }), row('', '残数', { 3: '20日', 12: '18日', 14: '----' })].join(''),
    );
    leaveCards();
    expect(heads()[2].now).toBe('18日（1月分）');
  });

  test('残数にどの月の値もなければ、出さない（「----」と空は値なし）', () => {
    const { leaveCards, heads } = page([row('', '付与数', {}), row('代休', '使用数', {}), row('', '残数', { 3: '----', 5: ' ' })].join(''));
    leaveCards();
    expect(heads()[2]).toEqual({ head: '代休・残数', now: null });
  });

  test('休暇が2つ並んでも、それぞれの残りを出す', () => {
    const second = [row('', '付与数', { 3: '2日' }), row('代休', '使用数', {}), row('', '残数', { 3: '2日' })].join('');
    const { leaveCards, heads } = page(PAID + second);
    leaveCards();
    expect(heads().map((h) => h.head)).toEqual(['有休・付与数', '有休・使用数', '有休・残数', '代休・付与数', '代休・使用数', '代休・残数']);
    expect(heads().map((h) => h.now)).toEqual([null, null, '19日 5時間（11月分）', null, null, '2日（4月分）']);
  });

  test('値が変わったら出し直し、何度呼んでも同じ（ページが変わるたびに呼ばれる）', () => {
    const { document, leaveCards, heads } = page(PAID);
    leaveCards();
    leaveCards();
    expect(heads()[2].now).toBe('19日 5時間（11月分）');
    // 12月分（列 11）に値が入った
    document.querySelectorAll('tr')[2].querySelector('td.frmApply_grdLeave_tdCol11 div')!.textContent = '18日 5時間';
    leaveCards();
    expect(heads()[2].now).toBe('18日 5時間（12月分）');
  });
});

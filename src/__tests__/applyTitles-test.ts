// 申請検索・承認待ちのカードの題名（src/webview/page/timsSkin.ts の APPLY_TITLES_JS）。
// 同じことを2回出さない: 題名の頭の日付と同じ「対象」の列、どのカードにも出ていた自分の名前（2026-12-07）。
// ページの中で動く JavaScript を、jsdom のページでそのまま動かす。
import { JSDOM } from 'jsdom';

import { APPLY_TITLES_JS } from '../webview/page/timsSkin';

const opened: JSDOM[] = [];
afterEach(() => {
  opened.splice(0).forEach((d) => d.window.close());
});

/** 申請検索の1行: 題名（列 4）・種類（列 7）・状況（列 3）・対象（列 6）・申請した日（列 2） */
function searchRow(title: string, kind: string, state: string, target: string, applied: string) {
  const cell = (col: number, text: string) => `<td class="frmApply_grdSearch_tdCol${col}"><div>${text}</div></td>`;
  return `<tr>${cell(4, title)}${cell(7, kind)}${cell(3, state)}${cell(6, target)}${cell(2, applied)}</tr>`;
}
/** 承認待ちの1行: 題名（列 4）・対象（列 13） */
function approveRow(title: string, target: string) {
  const cell = (col: number, text: string) => `<td class="frmApply_grdApprove_tdCol${col}"><div>${text}</div></td>`;
  return `<tr>${cell(4, title)}${cell(13, target)}</tr>`;
}

function page(search: string[], approve: string[] = []) {
  const grid = (id: string, rows: string[]) =>
    `<div id="${id}"><div class="TccGridBodyScroll"><table><tbody>${rows.join('')}</tbody></table></div></div>`;
  const dom = new JSDOM(
    `<!doctype html><html><body>${grid('frmApply_grdSearch', search)}${grid('frmApply_grdApprove', approve)}</body></html>`,
  );
  opened.push(dom);
  const { document } = dom.window;
  const applyTitles = new Function('document', `${APPLY_TITLES_JS}\nreturn applyTitles;`)(document) as () => void;
  const cells = (g: string, col: number) => Array.from(document.querySelectorAll(`td.frmApply_${g}_tdCol${col}`));
  const titles = (g = 'grdSearch') => cells(g, 4).map((td) => td.getAttribute('data-myapp-title'));
  const hidden = (g: string, col: number) => cells(g, col).map((td) => td.hasAttribute('data-myapp-dup'));
  const who = (g = 'grdSearch') => document.getElementById(`frmApply_${g}`)!.getAttribute('data-myapp-who');
  return { document, applyTitles, cells, titles, hidden, who };
}

describe('申請検索・承認待ちのカードの題名（applyTitles）', () => {
  test('どの題名も同じ人なら、名前は一覧の上に1回だけ出して、題名からは外す', () => {
    const p = page([
      searchRow('2026/11/27_山田　太郎_有休', '有休', '承認済', '2026/11/27', '2026/11/20'),
      searchRow('202610_山田　太郎_勤務表', '勤務表', '申請中', '2026/10', '2026/11/02'),
    ]);
    p.applyTitles();
    expect(p.who()).toBe('山田 太郎');
    expect(p.titles()).toEqual(['2026/11/27・有休', '2026/10・勤務表']);
  });

  test('ちがう人がまじっているときは、どの題名にも名前を残す', () => {
    const p = page([
      searchRow('2026/11/27_山田　太郎_有休', '有休', '承認済', '2026/11/27', '2026/11/20'),
      searchRow('2026/11/28_鈴木　花子_有休', '有休', '承認済', '2026/11/28', '2026/11/20'),
    ]);
    p.applyTitles();
    expect(p.who()).toBeNull();
    expect(p.titles()).toEqual(['2026/11/27・山田 太郎・有休', '2026/11/28・鈴木 花子・有休']);
  });

  test('1件だけのときは、名前を残す（だれのものかを、上に分けて出すほどではない）', () => {
    const p = page([searchRow('2026/11/27_山田　太郎_有休', '有休', '承認済', '2026/11/27', '2026/11/20')]);
    p.applyTitles();
    expect(p.who()).toBeNull();
    expect(p.titles()).toEqual(['2026/11/27・山田 太郎・有休']);
  });

  test('結果が変わって、ちがう人がまじったら、名前を題名に戻す', () => {
    const p = page([
      searchRow('2026/11/27_山田　太郎_有休', '有休', '承認済', '2026/11/27', '2026/11/20'),
      searchRow('2026/11/28_山田　太郎_有休', '有休', '承認済', '2026/11/28', '2026/11/20'),
    ]);
    p.applyTitles();
    expect(p.who()).toBe('山田 太郎');
    p.document
      .querySelector('#frmApply_grdSearch tbody')!
      .insertAdjacentHTML('beforeend', searchRow('2026/11/29_鈴木　花子_代休', '代休', '申請中', '2026/11/29', '2026/11/21'));
    p.applyTitles();
    expect(p.who()).toBeNull();
    expect(p.titles()[0]).toBe('2026/11/27・山田 太郎・有休');
  });

  test('「対象」が題名の頭の日付と同じなら出さない。書き方が違っても同じ日なら同じ（202610 と 2026/10、11/9 と 11/09）', () => {
    const p = page([
      searchRow('2026/11/27_山田　太郎_有休', '有休', '承認済', '2026/11/27', '2026/11/20'),
      searchRow('202610_山田　太郎_勤務表', '勤務表', '申請中', '2026/10', '2026/11/02'),
      searchRow('2026/11/09_山田　太郎_残業', '残業', '承認済', '2026/11/9', '2026/11/09'),
    ]);
    p.applyTitles();
    expect(p.hidden('grdSearch', 6)).toEqual([true, true, true]);
  });

  test('「対象」が題名の日付と違う（期間など）ときは出す。申請した日は、題名と同じ日付でも出す', () => {
    const p = page([
      searchRow('2026/11/27_山田　太郎_有休', '有休', '承認済', '2026/11/27〜2026/11/28', '2026/11/27'),
      searchRow('2026/11/09_山田　太郎_残業', '残業', '承認済', '2026/11/10', '2026/11/09'),
    ]);
    p.applyTitles();
    expect(p.hidden('grdSearch', 6)).toEqual([false, false]);
    expect(p.hidden('grdSearch', 2)).toEqual([false, false]);
  });

  test('題名の最後と同じ言葉の列は出さず、状況は色の札にする（これまでどおり）', () => {
    const p = page([
      searchRow('2026/11/27_山田　太郎_有休', '有休', '承認済', '2026/11/27', '2026/11/20'),
      searchRow('2026/11/28_山田　太郎_有休', '半休', '差戻', '2026/11/28', '2026/11/20'),
    ]);
    p.applyTitles();
    expect(p.hidden('grdSearch', 7)).toEqual([true, false]);
    expect(p.cells('grdSearch', 3).map((td) => td.getAttribute('data-myapp-state'))).toEqual(['ok', 'ng']);
  });

  test('承認待ちは、どのカードも同じ人でも名前を外さない。対象の日付のくり返しは出さない', () => {
    const p = page(
      [],
      [approveRow('2026/11/27_鈴木　花子_有休', '2026/11/27'), approveRow('2026/11/28_鈴木　花子_残業', '2026/11/28')],
    );
    p.applyTitles();
    expect(p.who('grdApprove')).toBeNull();
    expect(p.titles('grdApprove')).toEqual(['2026/11/27・鈴木 花子・有休', '2026/11/28・鈴木 花子・残業']);
    expect(p.hidden('grdApprove', 13)).toEqual([true, true]);
  });

  test('「_」のない題名は、そのまま（題名を作らない・名前も外さない）', () => {
    const p = page([
      searchRow('有休の申請', '有休', '承認済', '2026/11/27', '2026/11/20'),
      searchRow('有休の申請', '有休', '承認済', '2026/11/28', '2026/11/20'),
    ]);
    p.applyTitles();
    expect(p.titles()).toEqual([null, null]);
    expect(p.who()).toBeNull();
    expect(p.hidden('grdSearch', 6)).toEqual([false, false]);
  });
});

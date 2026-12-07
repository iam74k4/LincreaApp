// 閉じている「検索の条件」の見出しの右に出す手がかり（src/webview/page/timsSkin.ts の SEARCH_SUMMARY_JS）。
// 年月のある画面は年月、休暇照会は年度が出ていたが、申請検索だけ何も出ず、何でしぼった結果かが開くまで分からなかった（2026-12-07）。
// ページの中で動く JavaScript を、jsdom のページでそのまま動かす。
import { JSDOM } from 'jsdom';

import { SEARCH_SUMMARY_JS } from '../webview/page/timsSkin';

const opened: JSDOM[] = [];
afterEach(() => {
  opened.splice(0).forEach((d) => d.window.close());
});

const input = (value: string, extra = '') => `<div class="tcc-component" ${extra}><input value="${value}"></div>`;
const select = (options: string[], selected = 0) =>
  `<div class="tcc-component"><select>${options.map((o, i) => `<option${i === selected ? ' selected' : ''}>${o}</option>`).join('')}</select></div>`;
const row = (inner: string, cls = '') => `<div class="myapp-row ${cls}">${inner}</div>`;

/** 条件の行を並べたページを作り、要約（見出しの右の字）を返す */
function summary(rows: string) {
  const dom = new JSDOM(
    `<!doctype html><html><body><div id="pane">
      <div class="myapp-search myapp-collapsible">
        <button class="myapp-search-toggle"><span>検索の条件</span><span class="myapp-search-toggle-value"></span></button>
        ${rows}
      </div>
    </div></body></html>`,
  );
  opened.push(dom);
  const { document } = dom.window;
  const toggleSummary = new Function('document', `${SEARCH_SUMMARY_JS}\nreturn toggleSummary;`)(document) as (pane: Element) => void;
  toggleSummary(document.getElementById('pane')!);
  return document.querySelector('.myapp-search-toggle-value')!.textContent;
}

describe('閉じている「検索の条件」の手がかり（toggleSummary）', () => {
  test('年月のある画面は、年月（これまでどおり）', () => {
    expect(summary(row(`<div id="frmAttendance_yrmTotal" class="tcc-component"><input value="2026/11"></div>`) + row(select(['すべて', '有休'], 1)))).toBe(
      '2026/11',
    );
  });

  test('年度を選ぶ画面（休暇照会）は、年度（これまでどおり）', () => {
    expect(summary(row(select(['2025年度', '2026年度'], 1)))).toBe('2026年度');
  });

  test('日付の範囲は「2026/11/01〜11/30」。年をまたぐときは、終わりにも年を書く', () => {
    expect(summary(row(input('2026/11/01') + input('2026/11/30')))).toBe('2026/11/01〜11/30');
    expect(summary(row(input('2026/12/15') + input('2027/01/15')))).toBe('2026/12/15〜2027/01/15');
  });

  test('範囲の片方だけなら、「〜」を空いている側に付ける', () => {
    expect(summary(row(input('2026/11/01') + input('')))).toBe('2026/11/01〜');
    expect(summary(row(input('') + input('2026/11/30')))).toBe('〜2026/11/30');
    expect(summary(row(input('2026/11/27')))).toBe('2026/11/27');
  });

  test('日付のあとに、選んである言葉・打った言葉を2つまで。「すべて」や空の欄は出さない', () => {
    const rows =
      row(input('2026/11/01') + input('2026/11/30')) +
      row(select(['すべて', '有休', '残業'], 0)) +
      row(select(['', '承認済', '申請中'], 2)) +
      row(input('')) +
      row(input('A-102')) +
      row(select(['東京', '大阪'], 1));
    expect(summary(rows)).toBe('2026/11/01〜11/30・申請中・A-102');
  });

  test('日付の範囲が2つあるときは、はじめの1つだけ', () => {
    expect(summary(row(input('2026/11/01') + input('2026/11/30')) + row(input('2026/10/01') + input('2026/10/31')))).toBe('2026/11/01〜11/30');
  });

  test('チェックボックス・隠した欄・管理する人だけの条件（隠した行）は見ない', () => {
    const rows =
      row(`<div class="tcc-component"><input type="checkbox" value="on" checked><input type="checkbox" value="on"></div>`) +
      row(input('見えない欄', 'style="visibility: hidden;"')) +
      row(select(['営業部', '開発部'], 1), 'myapp-manager-only myapp-hidden') +
      row(select(['すべて', '有休'], 1));
    expect(summary(rows)).toBe('有休');
  });

  test('何も入れていない（しぼっていない）ときは「すべて」。条件の欄がなければ、何も出さない', () => {
    expect(summary(row(input('') + input('')) + row(select(['すべて', '有休'], 0)))).toBe('すべて');
    expect(summary('')).toBe('');
  });

  test('状況のチェックボックスは、外したものがあるときだけ、付いているものの名前を出す', () => {
    const box = (name: string, checked: boolean) =>
      `<div class="tcc-component chkbox"><input type="checkbox"${checked ? ' checked' : ''}><label>${name}</label></div>`;
    const all = row(box('申請中', true) + box('承認済', true) + box('差戻', true));
    expect(summary(row(input('')) + all)).toBe('すべて');
    const some = row(box('申請中', true) + box('承認済', false) + box('差戻', true));
    expect(summary(row(input('2026/11/01') + input('2026/11/30')) + some)).toBe('2026/11/01〜11/30・申請中・差戻');
  });
});

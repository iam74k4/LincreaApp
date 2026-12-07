// 勤務表の上のカード「今月の総労働」（src/webview/page/timsSkin.ts の KENKO_JS）。
// EZCraft の帯にある3つの数（健康管理時間 177・237・257）は、どれも月の日数で決まる目安で、自分の時間ではない。
// 前は1つめ（177）を実績として棒にしていて、出勤 4 日・総労働 30:00 の月でも「177 / 237 時間」と出ていた（2026-12-07）。
// 実績は、月の集計の表の「総労働」から読む。ページの中で動く JavaScript を、jsdom のページでそのまま動かす。
import { JSDOM } from 'jsdom';

import { KENKO_JS } from '../webview/page/timsSkin';

const opened: JSDOM[] = [];
beforeEach(() => {
  // 今日は 2026/12/07（見ている月が今月か、これからの月かを決める）
  jest.useFakeTimers().setSystemTime(new Date(2026, 11, 7, 9, 0, 0));
});
afterEach(() => {
  opened.splice(0).forEach((d) => d.window.close());
  jest.useRealTimers();
});

type Page = {
  /** 見ている月（勤務年月） */
  month?: string;
  /** EZCraft の3つの数（null は、その札がない） */
  frame?: string | null;
  goal?: string | null;
  limit?: string | null;
  /** 月の集計の「総労働」（undefined は行がない。null は表そのものがない） */
  total?: string | null;
};

function page({ month = '2026/12', frame = '177', goal = '237', limit = '257', total }: Page = {}) {
  const label = (id: string, text: string | null) => (text === null ? '' : `<div id="frmAttendance_${id}"><span>${text}</span></div>`);
  const G = 'frmAttendance_grdWorkTotal';
  const totalRow = (text: string) => `<tr><td class="${G}_tdCol1">4</td><td class="${G}_tdCol2">${text}</td><td class="${G}_tdCol3">2:00</td></tr>`;
  const grid =
    total === null
      ? ''
      : `<div id="${G}">
          <div class="TccGridHeadScroll"><table><tr>
            <th class="${G}_tdCol1">出勤(日)</th><th class="${G}_tdCol2">総労働(時間)</th><th class="${G}_tdCol3">残業(時間)</th>
          </tr></table></div>
          <div class="TccGridBodyScroll"><table><tbody>${total === undefined ? '' : totalRow(total)}</tbody></table></div>
        </div>`;
  const dom = new JSDOM(
    `<!doctype html><html><body>
      <div id="frmAttendance_yrmWork"><input value="${month}"></div>
      <div id="frmAttendance_blank3_body">
        ${label('lbl_kenko_hour', frame)}${label('lbl_kenko_hour2', goal)}${label('lbl_kenko_hour1', limit)}
      </div>
      ${grid}
    </body></html>`,
  );
  opened.push(dom);
  const { document } = dom.window;
  const kenkoCard = new Function('document', `${KENKO_JS}\nreturn kenkoCard;`)(document) as () => void;
  const card = () => document.querySelector<HTMLElement>('.myapp-kenko');
  const text = (selector: string) => (card()?.querySelector(selector)?.textContent ?? '').trim();
  const width = () => parseFloat(card()?.querySelector<HTMLElement>('.myapp-kenko-fill')?.style.width ?? 'NaN');
  const marks = () => Array.from(card()?.querySelectorAll<HTMLElement>('.myapp-kenko-mark') ?? []).map((m) => parseFloat(m.style.left));
  /** 月の集計の行が、あとから届いた */
  const arrive = (value: string) => {
    document.querySelector(`#${G} .TccGridBodyScroll tbody`)!.innerHTML = totalRow(value);
  };
  return { document, kenkoCard, card, text, width, marks, arrive };
}

describe('勤務表の「今月の総労働」のカード（kenkoCard）', () => {
  test('数は、月の集計の総労働（30:00）。EZCraft の 177 を実績にしない', () => {
    const p = page({ total: '30:00' });
    p.kenkoCard();
    expect(p.text('.myapp-kenko-top')).toBe('今月の総労働30:00');
    expect(p.text('.myapp-kenko-top b')).toBe('30:00');
    // 棒は、いちばん大きい目安（257）を右端にして、総労働のぶんだけ伸ばす
    expect(p.width()).toBeCloseTo((30 / 257) * 100, 3);
    expect(p.card()!.getAttribute('data-level')).toBe('ok');
  });

  test('目安の3つは、棒の印（法定・目標）と、下の言葉で見せる。1つめが月の法定の時間なら「法定」と呼ぶ', () => {
    const p = page({ total: '30:00' });
    p.kenkoCard();
    expect(p.marks()).toEqual([(177 / 257) * 100, (237 / 257) * 100]);
    expect(p.card()!.querySelector('.myapp-kenko-mark')!.getAttribute('data-kind')).toBe('frame');
    // 12月は 31 日: 31 × 40 ÷ 7 = 177.1… → 177
    expect(p.text('.myapp-kenko-note')).toBe('法定 177 時間・目標 237 時間以内・257 時間超は厳禁');
  });

  test('1つめが法定の時間と違う数なら、ページの言葉（健康管理時間）のまま', () => {
    const p = page({ frame: '180', total: '30:00' });
    p.kenkoCard();
    expect(p.text('.myapp-kenko-note')).toBe('健康管理時間 180 時間・目標 237 時間以内・257 時間超は厳禁');
  });

  test('今月でない月は「11月の総労働」。分は時間に直して棒にする（165:30 → 165.5 時間）', () => {
    const p = page({ month: '2026/11', frame: '171', goal: '231', limit: '251', total: '165:30' });
    p.kenkoCard();
    expect(p.text('.myapp-kenko-top')).toBe('11月の総労働165:30');
    expect(p.width()).toBeCloseTo((165.5 / 251) * 100, 3);
    // 11月は 30 日: 30 × 40 ÷ 7 = 171.4… → 171
    expect(p.text('.myapp-kenko-note')).toBe('法定 171 時間・目標 231 時間以内・251 時間超は厳禁');
  });

  test('色は、総労働が目標・上限をこえたかで決める（法定をこえただけでは変えない）', () => {
    const level = (total: string) => {
      const p = page({ total });
      p.kenkoCard();
      return p.card()!.getAttribute('data-level');
    };
    expect(level('200:00')).toBe('ok');
    expect(level('237:00')).toBe('ok');
    expect(level('237:30')).toBe('over');
    expect(level('257:30')).toBe('limit');
  });

  test('上限をこえても、棒は右端まで', () => {
    const p = page({ total: '300:00' });
    p.kenkoCard();
    expect(p.width()).toBe(100);
  });

  test('月の集計の行がまだないあいだは 0:00。届いたら、その数に替える', () => {
    const p = page();
    p.kenkoCard();
    expect(p.text('.myapp-kenko-top b')).toBe('0:00');
    expect(p.width()).toBe(0);
    p.arrive('30:00');
    p.kenkoCard();
    expect(p.text('.myapp-kenko-top b')).toBe('30:00');
    expect(p.document.querySelectorAll('.myapp-kenko').length).toBe(1);
  });

  test('月の集計の表がない画面では、数を「—」にして、棒は伸ばさない（0:00 と言わない）', () => {
    const p = page({ total: null });
    p.kenkoCard();
    expect(p.text('.myapp-kenko-top b')).toBe('—');
    expect(p.width()).toBe(0);
  });

  test('これからの月は「まだありません」。目安の数も出さない（EZCraft が前に見た月の数を残すことがある）', () => {
    const p = page({ month: '2027/01', total: '30:00' });
    p.kenkoCard();
    expect(p.text('.myapp-kenko-top')).toBe('1月の総労働まだありません');
    expect(p.text('.myapp-kenko-note')).toBe('');
    expect(p.card()!.querySelector('.myapp-kenko-fill')).toBeNull();
  });

  test('目標・上限の札がないときは、ある数だけで作る', () => {
    const p = page({ goal: null, limit: null, total: '30:00' });
    p.kenkoCard();
    expect(p.width()).toBeCloseTo((30 / 177) * 100, 3);
    expect(p.marks()).toEqual([]);
    expect(p.text('.myapp-kenko-note')).toBe('法定 177 時間');
  });

  test('EZCraft の数がまだないあいだは、カードを作らない', () => {
    const p = page({ frame: null });
    p.kenkoCard();
    expect(p.card()).toBeNull();
  });
});

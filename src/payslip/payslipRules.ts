// 明細の升目（R01_C01 の形）と源泉徴収票の列を、画面に出す組（見出しと値）に直す。値の書式はページの帳票と同じ。
//
// 升目は、平文の行が項目の名前（CSV から入る。例の形: 「基本給」）、その下の行が値（2026-12-09 に自分の明細で並びを確かめた）:
//   給与: R01 の項目に R02（日数など）と R03（時間）／ R04→R05・R06→R07 が支給 ／ R08→R09・R10→R11 が控除 ／
//         R12→R13 が合計 ／ R14→R15 が年間の累計
//   賞与・SAP: R01→R02 が支給 ／ R03→R04 が控除 ／ R05→R06 が合計 ／ R07→R08 が年間の累計
// 項目の名前が空の列は出さない。値が空の項目も出さない（ページの帳票では空欄）。
import { tidyText } from '../core/text';
import type { PayslipCells, PayslipItem, PayslipKind, PayslipSection, WithholdingFields } from '../models/payslip';

/** ページの toNum → toStr('0,0'): 数に直し、小数は四捨五入して、3 桁ごとにカンマ。数でなければ字のまま */
export function money(text: string): string {
  const t = text.trim().replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return text;
  const n = Math.round(Number(t));
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 ? `-${digits}` : digits;
}

/** 源泉徴収票の帳票の addComma（字の長さで 3 桁ごとにカンマ。7 桁を超えても 2 つまで。ページと同じ） */
export function addComma(text: string): string {
  const num = text.length;
  if (num > 6) {
    const once = `${text.slice(0, num - 6)},${text.slice(-6)}`;
    return `${once.slice(0, num + 1 - 3)},${once.slice(-3)}`;
  }
  if (num > 3) return `${text.slice(0, num - 3)},${text.slice(-3)}`;
  return text;
}

const cell = (row: number, col: number) => `R${String(row).padStart(2, '0')}_C${String(col).padStart(2, '0')}`;

/** 見出しの行と値の行から、項目を作る。format は列ごとの書式 */
function pairs(cells: PayslipCells, labelRow: number, valueRow: number, cols: number, format: (value: string, col: number) => string): PayslipItem[] {
  const items: PayslipItem[] = [];
  for (let c = 1; c <= cols; c++) {
    // 項目の名前は、半角カナ（ﾗｲﾌﾌﾟﾗﾝ手当）を全角にして出す（帳票の PDF は会社の字のまま）
    const label = tidyText((cells[cell(labelRow, c)] ?? '').trim());
    const value = (cells[cell(valueRow, c)] ?? '').trim();
    if (label && value) items.push({ label, value: format(value, c) });
  }
  return items;
}

const asMoney = (v: string) => money(v);

/** 給与の明細 */
export function kyuyoSections(cells: PayslipCells): PayslipSection[] {
  // 勤怠: R02 は字のまま。R03 は C01〜C06 が字のまま（時間）、C07〜C12 が数（ページと同じ）
  const work: PayslipItem[] = [];
  for (let c = 1; c <= 12; c++) {
    const label = tidyText((cells[cell(1, c)] ?? '').trim());
    // R02 は日数の行。数だけのときは「日」を付ける（帳票は升の見出しで分かるが、画面は 1 行に並べるので）
    const rawDays = (cells[cell(2, c)] ?? '').trim();
    const days = /^\d+(\.\d+)?$/.test(rawDays) ? `${rawDays}日` : rawDays;
    const raw = (cells[cell(3, c)] ?? '').trim();
    const time = raw && c >= 7 ? money(raw) : raw;
    const value = [days, time].filter(Boolean).join(' ／ ');
    if (label && value) work.push({ label, value });
  }
  return [
    { title: '勤怠', items: work },
    { title: '支給', items: [...pairs(cells, 4, 5, 12, asMoney), ...pairs(cells, 6, 7, 12, asMoney)] },
    { title: '控除', items: [...pairs(cells, 8, 9, 12, asMoney), ...pairs(cells, 10, 11, 12, asMoney)] },
    { title: '合計', items: pairs(cells, 12, 13, 12, asMoney) },
    { title: '年間の累計', items: pairs(cells, 14, 15, 4, asMoney) },
  ].filter((s) => s.items.length > 0);
}

/** 賞与・SAP の明細 */
export function syoyoSections(cells: PayslipCells): PayslipSection[] {
  return [
    { title: '支給', items: pairs(cells, 1, 2, 12, asMoney) },
    { title: '控除', items: pairs(cells, 3, 4, 12, asMoney) },
    { title: '合計', items: pairs(cells, 5, 6, 12, asMoney) },
    { title: '年間の累計', items: pairs(cells, 7, 8, 4, asMoney) },
  ].filter((s) => s.items.length > 0);
}

/**
 * 一覧の行の名前（「2026年11月 給与」→「11月 給与」）。年は上で選んでいるので外し、月の頭の 0 も外す。
 * 選んだ年と違う年（12 月の明細が翌年に払われるときなど）は、年を残す
 */
export function listTitle(title: string, year: number): string {
  return title
    .replace(new RegExp(`^${year}年\\s*`), '')
    .replace(/(^|年\s*)0(\d月)/, '$1$2')
    .trim();
}

/**
 * 住民税の通知書のファイルの名前（「14207_…_20260515_2026特徴税額通知(通知書).zip」）を、読める名前
 * （「特別徴収税額通知（通知書）」）にする。年度は見出しに出すので外す。形が違うときは、拡張子だけ外す
 */
export function taxNoticeTitle(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, '');
  const tail = base.includes('_') ? base.slice(base.lastIndexOf('_') + 1) : base;
  const title = tail
    .replace(/^\d{4}(年度?)?\s*/, '')
    .replace(/^特徴/, '特別徴収')
    .replace(/\(/g, '（')
    .replace(/\)/g, '）')
    .trim();
  return title || base;
}

/** 差引支給額（一覧や見出しで大きく出す）。なければ null */
export function netPay(sections: readonly PayslipSection[]): string | null {
  for (const s of sections) for (const i of s.items) if (i.label === '差引支給額') return i.value;
  return null;
}

type Field = readonly [key: string, label: string, kind?: 'money'];

/** 源泉徴収票の組（帳票の欄の名前。2025 年分で足した特定親族の欄を含む。空の欄は出さない） */
const WITHHOLDING: readonly { title: string; fields: readonly Field[] }[] = [
  {
    title: '支払と税額',
    fields: [
      ['sikyu', '支払金額', 'money'],
      ['kojogo', '給与所得控除後の金額', 'money'],
      ['kojo', '所得控除の額の合計額', 'money'],
      ['gensen', '源泉徴収税額', 'money'],
    ],
  },
  {
    title: '控除の額',
    fields: [
      ['shaho', '社会保険料等の金額', 'money'],
      ['shaho_uchi', '社会保険料等の金額（内）', 'money'],
      ['seiho', '生命保険料の控除額', 'money'],
      ['jisin', '地震保険料の控除額', 'money'],
      ['loan', '住宅借入金等特別控除の額', 'money'],
      ['haigu_kojo', '配偶者（特別）控除の額', 'money'],
      ['tokushin', '特定親族特別控除の額', 'money'],
      ['kisokojo', '基礎控除の額', 'money'],
      ['choseikojo', '所得金額調整控除額', 'money'],
    ],
  },
  {
    title: '保険料の内訳',
    fields: [
      ['shin_seiho', '新生命保険料の金額', 'money'],
      ['kyu_seiho', '旧生命保険料の金額', 'money'],
      ['kaiho', '介護医療保険料の金額', 'money'],
      ['shin_nenkin', '新個人年金保険料の金額', 'money'],
      ['kyu_nenkin', '旧個人年金保険料の金額', 'money'],
      ['kokuho', '国民年金保険料等の金額', 'money'],
      ['chokisongai', '旧長期損害保険料の金額', 'money'],
    ],
  },
  {
    title: '配偶者',
    fields: [
      ['kojo_haigu', '控除対象配偶者の有無等'],
      ['kojo_haigu_ju', '控除対象配偶者（従有）'],
      ['kojo_haigu_rou', '老人控除対象配偶者'],
      ['haigu_nm', '氏名'],
      ['haigu_kana', 'フリガナ'],
      ['haigu_kubun', '区分'],
      ['haigu_shotoku', '配偶者の合計所得', 'money'],
    ],
  },
  {
    title: '扶養親族の数',
    fields: [
      ['fuyo_toku', '特定'],
      ['fuyo_toku_ju', '特定（従人）'],
      ['fuyo_rou_uchi', '老人（内）'],
      ['fuyo_rou', '老人'],
      ['fuyo_rou_ju', '老人（従人）'],
      ['fuyo_tokushin', '特定親族'],
      ['fuyo_tokushin_ju', '特定親族（従人）'],
      ['fuyo_sonota', 'その他'],
      ['fuyo_sonota_ju', 'その他（従人）'],
      ['fuyo_nensho', '16歳未満扶養親族'],
      ['fuyo_tokusho_uchi', '特別障害者（内）'],
      ['fuyo_tokusho', '特別障害者'],
      ['fuyo_shogai', 'その他の障害者'],
      ['hikyoju', '非居住者である親族'],
    ],
  },
  {
    title: '住宅借入金等特別控除',
    fields: [
      ['jutaku_su', '適用数'],
      ['jutaku_kojokano', '控除可能額', 'money'],
      ['jutaku_kubun_1', '区分（1回目）'],
      ['jutaku_zan_1', '年末残高（1回目）', 'money'],
      ['jutaku_kubun_2', '区分（2回目）'],
      ['jutaku_zan_2', '年末残高（2回目）', 'money'],
    ],
  },
  {
    title: '本人の区分',
    fields: [
      ['miseinen', '未成年者'],
      ['gaikokujin', '外国人'],
      ['sibou', '死亡退職'],
      ['saigaisha', '災害者'],
      ['otsuran', '乙欄'],
      ['tokusho', '本人が障害者（特別）'],
      ['shogai', '本人が障害者（その他）'],
      ['kafu', '寡婦'],
      ['hitori', 'ひとり親'],
      ['kinro', '勤労学生'],
      ['shushoku', '中途就職'],
      ['taishoku', '中途退職'],
    ],
  },
  {
    title: '摘要',
    fields: [
      ['tekiyo_1', '前職の会社名'],
      ['tekiyo_2', '前職の会社の住所'],
      ['tekiyo_3', '摘要'],
      ['tekiyo_4', '摘要'],
      ['tekiyo_5', '摘要'],
      ['tekiyo_6', '摘要'],
    ],
  },
];

/**
 * 源泉徴収票。year はその票の年（西暦）。中途就職・退職の日は、元号の列がなく和暦の年だけなので、
 * その年の中の日として元号を決めて付ける（令和6年分の票の「6年4月1日」は令和6年）
 */
export function withholdingSections(f: WithholdingFields, year?: number): PayslipSection[] {
  const v = (key: string) => (f[key] ?? '').trim();
  const sections: PayslipSection[] = [];
  const address = [v('jusho_1'), v('jusho_2'), v('jusho_3')].join('');
  const person: PayslipItem[] = [
    { label: '住所', value: address },
    { label: '生年月日', value: dateOf(v('umare_gengo'), v('umare_nen'), v('umare_tsuki'), v('umare_hi')) },
    { label: '就職・退職の年月日', value: dateOf(eraOf(year, v('shoku_nen')), v('shoku_nen'), v('shoku_tsuki'), v('shoku_hi')) },
  ].filter((i) => i.value);
  if (person.length) sections.push({ title: '受給者', items: person });
  for (const group of WITHHOLDING) {
    const items = group.fields.flatMap(([key, label, kind]) => (v(key) ? [{ label, value: kind === 'money' ? addComma(v(key)) : v(key) }] : []));
    if (items.length) sections.push({ title: group.title, items });
    // 扶養親族の名前（4 人まで）は、扶養親族の数の組のあとに
    if (group.title === '扶養親族の数') {
      const family = [
        ...[1, 2, 3, 4].map((n) => ({ label: `控除対象扶養親族 ${n}`, value: personOf(v(`kojo_name_${n}`), v(`kojo_kana_${n}`), v(`kojo_kubun_${n}`)) })),
        ...[1, 2, 3, 4].map((n) => ({ label: `16歳未満の扶養親族 ${n}`, value: personOf(v(`u16_name_${n}`), v(`u16_kana_${n}`), v(`u16_kubun_${n}`)) })),
      ].filter((i) => i.value);
      if (family.length) sections.push({ title: '扶養親族', items: family });
    }
  }
  return sections;
}

function personOf(name: string, kana: string, kubun: string): string {
  return [name, kana ? `（${kana}）` : '', kubun ? ` ${kubun}` : ''].join('').trim();
}

/** 和暦の年が、その西暦の年のどの元号か（令和は 2019 年＝元年から、平成は 2019 年＝31 年まで）。合わなければ ''（元号を付けない） */
export function eraOf(year: number | undefined, eraYear: string): string {
  const n = Number(eraYear);
  if (!year || !Number.isInteger(n) || n < 1) return '';
  if (n + 2018 === year) return '令和';
  if (n + 1988 === year) return '平成';
  return '';
}

function dateOf(era: string, y: string, m: string, d: string): string {
  if (!y && !m && !d) return '';
  return `${era}${y}年${m}月${d}日`;
}

/** 明細の種類に合う組 */
export function sectionsOf(kind: PayslipKind, cells: PayslipCells): PayslipSection[] {
  return kind === '給与' ? kyuyoSections(cells) : syoyoSections(cells);
}

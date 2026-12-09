import { secretsOf } from '../server/ezcraft/payslip/pageSecrets';
import { taxNoticeYear } from '../server/ezcraft/payslip/juminzei';
import { addComma, eraOf, kyuyoSections, listTitle, money, netPay, syoyoSections, taxNoticeTitle, withholdingSections } from '../payslip/payslipRules';
import { tidyText } from '../core/text';

jest.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0 }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const cells = (rows: Record<number, string[]>) => {
  const out: Record<string, string> = {};
  for (const [r, vs] of Object.entries(rows)) vs.forEach((v, i) => (out[`R${String(r).padStart(2, '0')}_C${String(i + 1).padStart(2, '0')}`] = v));
  return out;
};

describe('明細の値の書式（ページの toStr("0,0") と addComma）', () => {
  it('money: 3 桁ごとにカンマ。小数は四捨五入。数でなければ字のまま', () => {
    expect(money('280000')).toBe('280,000');
    expect(money('1234567')).toBe('1,234,567');
    expect(money('-15200')).toBe('-15,200');
    expect(money('12.5')).toBe('13');
    expect(money('0')).toBe('0');
    expect(money('160:00')).toBe('160:00');
  });

  it('addComma: 字の長さで入れる（7 桁を超えても 2 つまで）', () => {
    expect(addComma('123')).toBe('123');
    expect(addComma('4800000')).toBe('4,800,000');
    expect(addComma('12345')).toBe('12,345');
    expect(addComma('1234567890')).toBe('1234,567,890');
  });
});

describe('給与の明細の組', () => {
  const c = cells({
    1: ['出勤日数/時間', '有休/特休日数', '', '', '有休残', '', '時間外60h超'],
    2: ['20', '', '', '', '12'],
    3: ['160:00', '', '', '', '', '', '1500'],
    4: ['基本給', 'ランク給', '役職手当'],
    5: ['280000', '', '0'],
    10: ['健康保険料', '', '', '', '', '所得税'],
    11: ['14350', '', '', '', '', '7840'],
    12: ['総支給額', '控除合計額', '', '差引支給額'],
    13: ['292000', '22190', '', '269810'],
    14: ['給与', '賞与', 'SAP賞与', '年間支給額'],
    15: ['3000000', '', '', '3000000'],
  });

  it('項目の名前と値が両方ある所だけを出し、勤怠は日数と時間を並べる', () => {
    const s = kyuyoSections(c);
    expect(s.map((x) => x.title)).toEqual(['勤怠', '支給', '控除', '合計', '年間の累計']);
    expect(s[0].items).toEqual([
      { label: '出勤日数/時間', value: '20日 ／ 160:00' },
      { label: '有休残', value: '12日' },
      { label: '時間外60h超', value: '1,500' },
    ]);
    expect(s[1].items).toEqual([
      { label: '基本給', value: '280,000' },
      { label: '役職手当', value: '0' },
    ]);
    expect(netPay(s)).toBe('269,810');
  });

  it('賞与は R01→R02・R03→R04・R05→R06・R07→R08', () => {
    const s = syoyoSections(cells({ 1: ['賞与支給額'], 2: ['600000'], 3: ['所得税'], 4: ['41200'], 5: ['', '', '', '差引支給額'], 6: ['', '', '', '470600'] }));
    expect(s.map((x) => x.title)).toEqual(['支給', '控除', '合計']);
    expect(netPay(s)).toBe('470,600');
  });
});

describe('源泉徴収票の組', () => {
  it('空の欄は出さず、金額はカンマ、住所はつなぐ', () => {
    const s = withholdingSections({ jusho_1: '東京都', jusho_2: '千代田区', sikyu: '4800000', gensen: '98000', fuyo_toku: '1', kojo_name_1: '見本 花子', kojo_kana_1: 'ミホン ハナコ' });
    expect(s[0]).toEqual({ title: '受給者', items: [{ label: '住所', value: '東京都千代田区' }] });
    expect(s[1]).toEqual({
      title: '支払と税額',
      items: [
        { label: '支払金額', value: '4,800,000' },
        { label: '源泉徴収税額', value: '98,000' },
      ],
    });
    expect(s.find((x) => x.title === '扶養親族')?.items).toEqual([{ label: '控除対象扶養親族 1', value: '見本 花子（ミホン ハナコ）' }]);
  });

  it('中途就職・退職の日には、票の年から元号を付ける（元号の列はない）', () => {
    const s = withholdingSections({ umare_gengo: '平成', umare_nen: '12', umare_tsuki: '12', umare_hi: '31', shoku_nen: '6', shoku_tsuki: '4', shoku_hi: '1' }, 2024);
    expect(s[0].items).toEqual([
      { label: '生年月日', value: '平成12年12月31日' },
      { label: '就職・退職の年月日', value: '令和6年4月1日' },
    ]);
  });

  it('元号は、和暦の年がその西暦の年に合うときだけ', () => {
    expect(eraOf(2024, '6')).toBe('令和');
    expect(eraOf(2019, '1')).toBe('令和');
    expect(eraOf(2019, '31')).toBe('平成');
    expect(eraOf(2024, '5')).toBe('');
    expect(eraOf(undefined, '6')).toBe('');
    expect(eraOf(2024, '')).toBe('');
  });
});

describe('ページの JS から鍵と確かめ先を取り出す', () => {
  const page = (key: string, appids: string[]) =>
    `function Blowfish() { var config = '${key}';\n` +
    appids.map((a) => `var api_key = '${a}';\n$.ajax({ url: 'https://intra.example.test:443/x/check.asmx/GetEmpCD?appid=' + api_key });`).join('\n');

  it('鍵と、すべて同じ appid と、確かめ先の URL', () => {
    expect(secretsOf(page('k3y', ['A1', 'A1']))).toEqual({ key: 'k3y', check: { url: 'https://intra.example.test:443/x/check.asmx/GetEmpCD', appid: 'A1' } });
  });

  it('appid が食い違えば、確かめ先は使わない。鍵がなければ null', () => {
    expect(secretsOf(page('k3y', ['A1', 'B2']))?.check).toBeNull();
    expect(secretsOf('var x = 1;')).toBeNull();
  });
});

describe('住民税の年度', () => {
  it('6 月より前は前の年', () => {
    expect(taxNoticeYear('2026-05-31')).toBe(2025);
    expect(taxNoticeYear('2026-06-01')).toBe(2026);
  });
});

describe('画面に出す名前', () => {
  it('一覧の行の名前: 選んだ年と月の頭の 0 を外す（違う年は残す）', () => {
    expect(listTitle('2026年09月 給与', 2026)).toBe('9月 給与');
    expect(listTitle('2026年12月 冬季賞与', 2026)).toBe('12月 冬季賞与');
    expect(listTitle('2025年12月 給与', 2026)).toBe('2025年12月 給与');
    expect(listTitle('源泉徴収票', 2026)).toBe('源泉徴収票');
  });

  it('住民税の通知書: ファイルの名前から、読める名前にする', () => {
    expect(taxNoticeTitle('14207_000_20260515_2026特徴税額通知(通知書).zip')).toBe('特別徴収税額通知（通知書）');
    expect(taxNoticeTitle('通知書.pdf')).toBe('通知書');
  });

  it('半角カナを全角に、全角の英数字を半角にする（○付き数字はそのまま）', () => {
    expect(tidyText('ﾗｲﾌﾌﾟﾗﾝ手当')).toBe('ライフプラン手当');
    expect(tidyText('ＩＴパスポート①')).toBe('ITパスポート①');
  });

  it('給与の項目の名前の半角カナは、全角にして出す', () => {
    expect(kyuyoSections(cells({ 4: ['ﾗｲﾌﾌﾟﾗﾝ'], 5: ['100'] }))[0].items).toEqual([{ label: 'ライフプラン', value: '100' }]);
  });
});

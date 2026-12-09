// 審査用のデモで見せる給与・賞与の明細と住民税の通知書（サーバーには聞かない。src/demo/demoAccount.ts）。
// 升目の並びは本物の明細と同じ（src/payslip/payslipRules.ts）。値は見本。
import type { PayslipCells, PayslipEntry, PayslipHeader } from '../models/payslip';
import { DEMO_PERSON } from './demoAccount';

/** 今日までに支給日の来た見本（給与は毎月 25 日、賞与は 6 月と 12 月の 1 日）。year の分だけ、新しい順 */
export function demoPayslipList(year: number, today: string): PayslipEntry[] {
  const out: PayslipEntry[] = [];
  for (let m = 12; m >= 1; m--) {
    const mm = String(m).padStart(2, '0');
    const salary = `${year}-${mm}-25`;
    if (salary <= today) out.push({ kind: '給与', title: `${year}年${mm}月 給与`, payDate: salary, payDateRaw: `${year}/${mm}/25` });
    const bonus = `${year}-${mm}-01`;
    if ((m === 6 || m === 12) && bonus <= today) {
      out.push({ kind: '賞与', title: `${year}年${mm}月 ${m === 6 ? '夏季' : '冬季'}賞与`, payDate: bonus, payDateRaw: `${year}/${mm}/01` });
    }
  }
  return out;
}

export const DEMO_PAYSLIP_HEADER: PayslipHeader = { name: DEMO_PERSON, dept: 'デモ部 見本課', post: '' };

function row(cells: Record<string, string>, r: number, values: readonly string[]) {
  values.forEach((v, i) => {
    cells[`R${String(r).padStart(2, '0')}_C${String(i + 1).padStart(2, '0')}`] = v;
  });
}

/** 給与の見本の升目（月で時間外を少し変える） */
export function demoKyuyoCells(payDate: string): PayslipCells {
  const month = Number(payDate.slice(5, 7));
  const overtime = 10 + ((month * 7) % 15);
  const overtimePay = overtime * 2400;
  const gross = 280000 + 12000 + overtimePay;
  const deductions = 14350 + 27450 + 1860 + 7840 + 15200;
  const c: Record<string, string> = {};
  row(c, 1, ['出勤日数/時間', '有休/特休日数', '欠勤日数', '', '有休残', '時間外勤務']);
  row(c, 2, ['20', '1', '', '', '12', '']);
  row(c, 3, ['160:00', '', '', '', '', `${overtime}:00`]);
  row(c, 4, ['基本給', '時間外手当', '定期代']);
  row(c, 5, ['280000', String(overtimePay), '12000']);
  row(c, 10, ['健康保険料', '厚生年金保険', '雇用保険料', '所得税', '住民税']);
  row(c, 11, ['14350', '27450', '1860', '7840', '15200']);
  row(c, 12, ['総支給額', '控除合計額', '', '差引支給額']);
  row(c, 13, [String(gross), String(deductions), '', String(gross - deductions)]);
  return c;
}

/** 賞与の見本の升目 */
export function demoSyoyoCells(): PayslipCells {
  const c: Record<string, string> = {};
  row(c, 1, ['賞与支給額']);
  row(c, 2, ['600000']);
  row(c, 3, ['健康保険', '厚生年金保険', '雇用保険料', '所得税']);
  row(c, 4, ['29700', '54900', '3600', '41200']);
  row(c, 5, ['総支給額', '控除合計額', '', '差引支給額']);
  row(c, 6, ['600000', '129400', '', '470600']);
  return c;
}

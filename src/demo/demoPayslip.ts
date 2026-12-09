// 審査用のデモで見せる給与・賞与の明細と住民税の通知書（サーバーには聞かない。src/demo/demoAccount.ts）。
// 升目の並びは本物の明細と同じ（src/payslip/payslipRules.ts）。値は見本。
import type { PayslipCells, PayslipEntry, PayslipHeader, TaxNoticeFile } from '../models/payslip';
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

/**
 * 見本の住民税の通知書（1 ページの PDF。字は英数だけ）。端末のプレビューで開ける形を、審査で見せるため。
 * year は年度（src/payslip/payslipRules.ts の taxNoticeYear）
 */
export function demoTaxNotice(year: number): TaxNoticeFile[] {
  const lines = [
    `Resident tax notice FY${year} (DEMO SAMPLE)`,
    'Special collection: deducted from monthly salary',
    `June ${year}: 15,800 yen`,
    `July ${year} - May ${year + 1}: 15,200 yen each`,
    'Annual total: 183,000 yen',
    'This is sample data for the demo account.',
  ];
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 16 : 12} Tf 56 ${780 - i * 28} Td (${l}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return [{ name: `住民税の通知書_${year}年度（見本）.pdf`, mimeType: 'application/pdf', base64: btoa(pdf) }];
}

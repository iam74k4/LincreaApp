// 明細の PDF: 帳票の選び方・ファイル名・ページからの知らせ・パスワードの扱い
import { lockPayslips, payslipLockStamp, payslipPdfRequest, unlockPayslips } from '../payslip/payslipSource';
import { payslipPdfJs, payslipPdfMessageOf, payslipPdfName, payslipReportName } from '../server/ezcraft/payslip/payslipPdf';
import type { PayslipEntry } from '../models/payslip';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const me = { username: 'bs000001' };
const kyuyo: PayslipEntry = { kind: '給与', title: '2026年11月 給与', payDate: '2026-11-25', payDateRaw: '2026/11/25' };

afterEach(() => lockPayslips());

test('帳票はページと同じ選び方（源泉は一覧の年）', () => {
  expect(payslipReportName('給与', 2026)).toBe('LP_kyuyo');
  expect(payslipReportName('賞与', 2026)).toBe('LP_syoyo');
  expect(payslipReportName('SAP', 2026)).toBe('LP_syoyo');
  expect(payslipReportName('源泉', 2025)).toBe('LP_gensen_2025');
});

test('ファイル名は前の版と同じ', () => {
  expect(payslipPdfName('給与', '2026-11-25')).toBe('給与明細_2026-11-25.pdf');
  expect(payslipPdfName('SAP', '2026-06-01')).toBe('賞与明細_2026-06-01.pdf');
  expect(payslipPdfName('源泉', '2025-12-31')).toBe('源泉徴収票_2025.pdf');
});

test('ページからの知らせを読む（ほかの知らせ・壊れた字は null）', () => {
  expect(payslipPdfMessageOf(JSON.stringify({ type: 'pdf', base64: 'JVBERi0=' }))).toEqual({ type: 'pdf', base64: 'JVBERi0=' });
  expect(payslipPdfMessageOf(JSON.stringify({ type: 'pdf', base64: '' }))).toBeNull();
  expect(payslipPdfMessageOf(JSON.stringify({ type: 'pdfError', message: 'パスワードが違います！' }))).toEqual({ type: 'pdfError', message: 'パスワードが違います！' });
  expect(payslipPdfMessageOf(JSON.stringify({ type: 'scroll' }))).toBeNull();
  expect(payslipPdfMessageOf('not json')).toBeNull();
});

test('パスワードは JS の字として閉じ込める（引用符・改行・</script> で外に出ない）', () => {
  const pw = `a"b'c\\d\n</script>`;
  const js = payslipPdfJs('給与', '2026/11/25', 2026, pw);
  const json = js.slice(js.indexOf('var a = ') + 8, js.indexOf(';\n  var post'));
  expect(JSON.parse(json)).toEqual({ kind: '給与', payDate: '2026/11/25', report: 'LP_kyuyo', pw });
  expect(js).not.toContain('\n</script>');
});

test('鍵が開いているあいだだけ PDF を頼める。鍵をかけたらパスワードも忘れる', () => {
  expect(payslipPdfRequest(me, kyuyo, 2026)).toBeNull();
  unlockPayslips(me, payslipLockStamp(), 'secret');
  const req = payslipPdfRequest(me, kyuyo, 2026);
  expect(req?.uri).toMatch(/\/runapp\/L_Payslip\/LP_main\/$/);
  expect(req?.fileName).toBe('給与明細_2026-11-25.pdf');
  expect(req?.script).toContain('"pw":"secret"');
  expect(payslipPdfRequest({ username: 'bs000002' }, kyuyo, 2026)).toBeNull();
  lockPayslips();
  expect(payslipPdfRequest(me, kyuyo, 2026)).toBeNull();
});

test('デモは頼まない（サーバーにつながない）', () => {
  const demo = { username: 'appreview', demo: true };
  unlockPayslips(demo, payslipLockStamp(), 'x');
  expect(payslipPdfRequest(demo, kyuyo, 2026)).toBeNull();
});

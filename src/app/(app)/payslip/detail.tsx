// 明細の中身（kind: 給与・賞与・SAP・源泉 / date: 'YYYY-MM-DD' / raw: サーバーの支給日の字 / title: 明細の名前 /
// year: 一覧で選んでいた年。源泉徴収票の PDF の帳票を選ぶのに使う。なければ支給日の年）
import { Stack, useLocalSearchParams } from 'expo-router';

import { Empty } from '../../../components/ui/kit';
import { isPayslipKind, type PayslipEntry } from '../../../models/payslip';
import { PayslipDetailScreen } from '../../../screens/payslip/PayslipDetailScreen';

const TITLES: Record<string, string> = { 給与: '給与明細', 賞与: '賞与明細', SAP: 'SAP賞与明細', 源泉: '源泉徴収票' };

export default function PayslipDetailRoute() {
  const { kind, date, raw, title, year } = useLocalSearchParams<{ kind: string; date: string; raw: string; title?: string; year?: string }>();
  const k = String(kind);
  const ok = isPayslipKind(k) && /^\d{4}-\d{2}-\d{2}$/.test(String(date)) && /^\d{4}[/-]\d{1,2}[/-]\d{1,2}(?:[ T][\d:.]+)?$/.test(String(raw));
  const entry: PayslipEntry | null = ok ? { kind: k, payDate: String(date), payDateRaw: String(raw), title: String(title ?? '') } : null;
  return (
    <>
      <Stack.Screen options={{ title: TITLES[k] ?? '明細' }} />
      {entry ? <PayslipDetailScreen entry={entry} listYear={/^\d{4}$/.test(String(year)) ? Number(year) : Number(entry.payDate.slice(0, 4))} /> : <Empty text="この明細を開けませんでした。一覧から開き直してください。" />}
    </>
  );
}

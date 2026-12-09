// 明細の中身（kind: 給与・賞与・SAP・源泉 / date: 'YYYY-MM-DD' / raw: サーバーの支給日の字 / title: 明細の名前）
import { Stack, useLocalSearchParams } from 'expo-router';

import { Empty } from '../../../components/ui/kit';
import type { PayslipEntry, PayslipKind } from '../../../models/payslip';
import { PayslipDetailScreen } from '../../../screens/payslip/PayslipDetailScreen';

const KINDS: readonly string[] = ['給与', '賞与', 'SAP', '源泉'];

export default function PayslipDetailRoute() {
  const { kind, date, raw, title } = useLocalSearchParams<{ kind: string; date: string; raw: string; title?: string }>();
  const ok = KINDS.includes(String(kind)) && /^\d{4}-\d{2}-\d{2}$/.test(String(date)) && /^\d{4}[/-]\d{1,2}[/-]\d{1,2}(?:[ T][\d:.]+)?$/.test(String(raw));
  const entry: PayslipEntry | null = ok ? { kind: String(kind) as PayslipKind, payDate: String(date), payDateRaw: String(raw), title: String(title ?? '') } : null;
  return (
    <>
      <Stack.Screen options={{ title: kind === '源泉' ? '源泉徴収票' : '明細' }} />
      {entry ? <PayslipDetailScreen entry={entry} /> : <Empty text="この明細を開けませんでした。一覧から開き直してください。" />}
    </>
  );
}

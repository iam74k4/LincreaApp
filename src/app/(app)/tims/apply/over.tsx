// まとめて残業申請（dates: 勤務表で選んだ日。'YYYY-MM-DD' をカンマでつなぐ。同じ月の日だけ）
import { Stack, useLocalSearchParams } from 'expo-router';

import { Empty } from '../../../../components/ui/kit';
import { OverApplyScreen } from '../../../../screens/tims/OverApplyScreen';

export default function Route() {
  const { dates } = useLocalSearchParams<{ dates?: string }>();
  const list = String(dates ?? '')
    .split(',')
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  const sameMonth = list.length > 0 && list.every((d) => d.slice(0, 7) === list[0].slice(0, 7));
  return (
    <>
      <Stack.Screen options={{ title: '残業一括申請' }} />
      {sameMonth ? <OverApplyScreen dates={list} /> : <Empty text="申請する日付がありません。勤務表から選択してください。" />}
    </>
  );
}

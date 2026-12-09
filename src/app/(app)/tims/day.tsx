// 日の登録（date: 'YYYY-MM-DD'。emp は、承認する人がほかの人の日を見るとき）
import { Stack, useLocalSearchParams } from 'expo-router';

import { DayScreen } from '../../../screens/tims/DayScreen';

export default function Route() {
  const { date, emp } = useLocalSearchParams<{ date: string; emp?: string }>();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date ?? '')) ? String(date) : '';
  return (
    <>
      <Stack.Screen options={{ title: '勤怠実績登録' }} />
      {day ? <DayScreen date={day} empNo={emp ? String(emp) : undefined} /> : null}
    </>
  );
}

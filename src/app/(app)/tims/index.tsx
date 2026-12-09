// 勤怠 TiMS の最初の画面: 勤務表（month: 'YYYY-MM'。emp と applyNo は、承認する人が勤務表の申請を開いたとき）
import { Stack, useLocalSearchParams } from 'expo-router';

import { AttendanceScreen } from '../../../screens/tims/AttendanceScreen';

export default function Route() {
  const { month, emp, applyNo } = useLocalSearchParams<{ month?: string; emp?: string; applyNo?: string }>();
  const no = Number(applyNo);
  return (
    <>
      <Stack.Screen options={{ title: emp ? '勤務表の承認' : '勤務表' }} />
      <AttendanceScreen month={month ? String(month) : undefined} empNo={emp ? String(emp) : undefined} applyNo={Number.isInteger(no) && no > 0 ? no : undefined} />
    </>
  );
}

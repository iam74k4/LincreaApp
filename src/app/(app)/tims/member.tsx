// ほかの人の勤務表（承認する人が勤務表の申請を開いたとき。month: 'YYYY-MM'、emp: 社員番号、applyNo: 申請No）
import { Stack, useLocalSearchParams } from 'expo-router';

import { AttendanceScreen } from '../../../screens/tims/AttendanceScreen';

export default function Route() {
  const { month, emp, applyNo } = useLocalSearchParams<{ month?: string; emp: string; applyNo?: string }>();
  const no = Number(applyNo);
  return (
    <>
      <Stack.Screen options={{ title: '勤務表の承認' }} />
      {emp ? <AttendanceScreen month={month ? String(month) : undefined} empNo={String(emp)} applyNo={Number.isInteger(no) && no > 0 ? no : undefined} /> : null}
    </>
  );
}

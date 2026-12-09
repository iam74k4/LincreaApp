// 健康診断の予約登録（year: 受診年度）
import { Stack, useLocalSearchParams } from 'expo-router';

import { ReservationScreen } from '../../../screens/health/CheckupFormScreens';

export default function Route() {
  const { year } = useLocalSearchParams<{ year: string }>();
  return (
    <>
      <Stack.Screen options={{ title: '予約登録' }} />
      <ReservationScreen year={String(year ?? '')} />
    </>
  );
}

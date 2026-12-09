// 健康診断の配偶者受診登録（year: 受診年度）
import { Stack, useLocalSearchParams } from 'expo-router';

import { SpouseScreen } from '../../../screens/health/CheckupFormScreens';

export default function Route() {
  const { year } = useLocalSearchParams<{ year: string }>();
  return (
    <>
      <Stack.Screen options={{ title: '配偶者受診登録' }} />
      <SpouseScreen year={String(year ?? '')} />
    </>
  );
}

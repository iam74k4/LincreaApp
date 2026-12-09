// 健康診断の受診登録（year: 受診年度）
import { Stack, useLocalSearchParams } from 'expo-router';

import { ResultScreen } from '../../../screens/health/CheckupFormScreens';

export default function Route() {
  const { year } = useLocalSearchParams<{ year: string }>();
  return (
    <>
      <Stack.Screen options={{ title: '受診登録' }} />
      <ResultScreen year={String(year ?? '')} />
    </>
  );
}

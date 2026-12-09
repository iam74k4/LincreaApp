// 健康診断（予約・受診・配偶者の受診）
import { Stack } from 'expo-router';

import { HealthScreen } from '../../../screens/health/HealthScreen';

export default function HealthRoute() {
  return (
    <>
      <Stack.Screen options={{ title: '健康診断' }} />
      <HealthScreen />
    </>
  );
}

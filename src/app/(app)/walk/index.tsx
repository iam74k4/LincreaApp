// Walk the Talk（ポイント・目標・累計・いまいる所）
import { Stack } from 'expo-router';

import { WalkHomeScreen } from '../../../screens/walk/WalkHomeScreen';

export default function WalkRoute() {
  return (
    <>
      <Stack.Screen options={{ title: 'Walk the Talk' }} />
      <WalkHomeScreen />
    </>
  );
}

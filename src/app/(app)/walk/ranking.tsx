// Walk the Talk のランキング（個人・団体）
import { Stack } from 'expo-router';

import { WalkRankingScreen } from '../../../screens/walk/WalkRankingScreen';

export default function WalkRankingRoute() {
  return (
    <>
      <Stack.Screen options={{ title: 'ランキング' }} />
      <WalkRankingScreen />
    </>
  );
}

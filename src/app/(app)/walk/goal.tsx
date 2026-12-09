// Walk the Talk の目標歩数の設定
import { Stack } from 'expo-router';

import { WalkGoalScreen } from '../../../screens/walk/WalkGoalScreen';

export default function WalkGoalRoute() {
  return (
    <>
      <Stack.Screen options={{ title: '目標歩数の設定' }} />
      <WalkGoalScreen />
    </>
  );
}

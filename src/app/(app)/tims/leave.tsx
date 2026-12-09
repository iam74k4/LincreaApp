// 休暇の残り
import { Stack } from 'expo-router';

import { LeaveScreen } from '../../../screens/tims/ApplyScreens';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: '休暇の残り' }} />
      <LeaveScreen />
    </>
  );
}

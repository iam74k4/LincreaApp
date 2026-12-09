// Walk the Talk の歩数の記録（4 週）
import { Stack } from 'expo-router';

import { WalkCalendarScreen } from '../../../screens/walk/WalkCalendarScreen';

export default function WalkStepsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: '歩数の記録' }} />
      <WalkCalendarScreen />
    </>
  );
}

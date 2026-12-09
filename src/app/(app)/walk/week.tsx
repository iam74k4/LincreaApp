// Walk the Talk の歩数入力（week: 1〜4）
import { Stack, useLocalSearchParams } from 'expo-router';

import { WalkWeekScreen } from '../../../screens/walk/WalkWeekScreen';
import { WALK_WEEKS } from '../../../walk/walkRules';

export default function WalkWeekRoute() {
  const { week } = useLocalSearchParams<{ week: string }>();
  const found = WALK_WEEKS.find((w) => String(w.week) === String(week));
  return (
    <>
      <Stack.Screen options={{ title: '歩数入力' }} />
      {found ? <WalkWeekScreen week={found} /> : null}
    </>
  );
}

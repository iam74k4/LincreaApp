// 申請の詳細（no: 申請No）
import { Stack, useLocalSearchParams } from 'expo-router';

import { ApplyDetailScreen } from '../../../../screens/tims/ApplyScreens';

export default function Route() {
  const { no } = useLocalSearchParams<{ no: string }>();
  const n = Number(no);
  return (
    <>
      <Stack.Screen options={{ title: '申請の詳細' }} />
      {Number.isInteger(n) && n > 0 ? <ApplyDetailScreen applyNo={n} /> : null}
    </>
  );
}

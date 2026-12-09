// 勤怠の申請: 新規申請の 7 種類と、自分の申請の一覧
import { Stack } from 'expo-router';

import { ApplyHomeScreen } from '../../../../screens/tims/ApplyScreens';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: '各種申請' }} />
      <ApplyHomeScreen />
    </>
  );
}

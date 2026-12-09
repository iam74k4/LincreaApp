// 承認待ち
import { Stack } from 'expo-router';

import { ApprovalScreen } from '../../../screens/tims/ApprovalScreen';

export default function Route() {
  return (
    <>
      <Stack.Screen options={{ title: '承認待ち' }} />
      <ApprovalScreen />
    </>
  );
}

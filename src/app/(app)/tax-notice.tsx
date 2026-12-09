// 住民税の通知書
import { Stack } from 'expo-router';

import { TaxNoticeScreen } from '../../screens/payslip/TaxNoticeScreen';

export default function TaxNoticeRoute() {
  return (
    <>
      <Stack.Screen options={{ title: '住民税の通知書' }} />
      <TaxNoticeScreen />
    </>
  );
}

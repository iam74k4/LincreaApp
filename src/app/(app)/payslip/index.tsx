// 給与・賞与明細の一覧
import { Stack } from 'expo-router';

import { PayslipListScreen } from '../../../screens/payslip/PayslipListScreen';

export default function PayslipRoute() {
  return (
    <>
      <Stack.Screen options={{ title: '給与・賞与明細' }} />
      <PayslipListScreen />
    </>
  );
}

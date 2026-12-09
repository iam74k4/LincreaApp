// 資格取得者の検索
import { Stack } from 'expo-router';

import { QualificationsScreen } from '../../../screens/qualifications/QualificationsScreen';

export default function QualificationsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: '資格取得者の検索' }} />
      <QualificationsScreen />
    </>
  );
}

// 勤怠 TiMS: 下のタブ（tab: sheet 勤務表・kosu 工数・apply 申請・approval 承認。month: 'YYYY-MM'）。見出しはタブの側で決める。
// ほかの人の勤務表（承認する人が開く）は member.tsx
import { router, useLocalSearchParams } from 'expo-router';

import { timsTabOf, TimsTabs } from '../../../screens/tims/TimsTabs';

export default function Route() {
  const { month, tab } = useLocalSearchParams<{ month?: string; tab?: string }>();
  return <TimsTabs tab={timsTabOf(tab ? String(tab) : undefined)} onTab={(t) => router.setParams({ tab: t })} month={month ? String(month) : undefined} />;
}

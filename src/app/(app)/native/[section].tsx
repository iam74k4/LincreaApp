// 新しいホームの入口の先のルート。中身は src/screens/SectionScreen.tsx。
import { useLocalSearchParams } from 'expo-router';

import { SectionScreen } from '../../../screens/SectionScreen';

export default function SectionRoute() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  return <SectionScreen sectionKey={section} />;
}

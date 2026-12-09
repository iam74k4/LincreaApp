// ログイン後の画面の組。マイアプリ一覧 → アプリ と重ねていく。
// ヘッダーの色は、_layout.tsx のテーマ（ライト / ダーク）に任せる。
import { useCallback, useEffect, useRef } from 'react';
import { router, Stack, usePathname } from 'expo-router';

import { useAttendanceReminders } from '../../attendance/attendanceReminder';

export default function AppLayout() {
  // 勤怠登録の通知（src/attendance/attendanceReminder.ts）: アプリを開くたびに予約し直し、通知を押して開いたら勤務表を開く
  // （いま勤務表を見ているなら、もう1枚は重ねない）
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  const openTimesheet = useCallback(() => {
    if (pathnameRef.current !== '/tims') router.push('/tims');
  }, []);
  useAttendanceReminders(openTimesheet);
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
      {/* 大きな見出し。下に引っぱると縮んで、上のバーに収まる（iOS 標準の動き）。いちばん下の画面なので、戻る操作はない */}
      <Stack.Screen name="index" options={{ title: 'マイアプリ', headerLargeTitle: true, headerBackVisible: false, gestureEnabled: false }} />
    </Stack>
  );
}

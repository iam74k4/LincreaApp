// ログイン後の画面の組。マイアプリ一覧 → アプリ と重ねていく。
// ヘッダーの色は、_layout.tsx のテーマ（ライト / ダーク）に任せる。
import { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, Stack, usePathname } from 'expo-router';

import { REMINDER_SHORTCUT, useAttendanceReminders } from '../../attendance/attendanceReminder';
import { BackgroundSaveBanner } from '../../components/BackgroundSaveBanner';
import { Icon } from '../../platform/icons';
import { openShortcut } from '../../shortcuts/openShortcut';
import { SHORTCUTS } from '../../shortcuts/shortcuts';
import { SavePark, SaveParkProvider } from '../../components/SavePark';
import { useColors } from '../../core/theme';
import { afterForegroundSave } from '../../webview/backgroundSaves';

export default function AppLayout() {
  const c = useColors();
  // 勤怠登録の通知（src/attendance/attendanceReminder.ts）: アプリを開くたびに予約し直し、通知を押して開いたら勤務表を開く
  // （いま勤務表を見ているなら、もう1枚は重ねない）
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  // 見えている画面で保存しているあいだは、終わってから開く（保存している画面の上に重ねると、保存が途中で切れる。
  // src/webview/backgroundSaves.ts の afterForegroundSave）
  const openTimesheet = useCallback(() => {
    afterForegroundSave(() => {
      const shortcut = SHORTCUTS.find((s) => s.key === REMINDER_SHORTCUT);
      if (shortcut && !pathnameRef.current.endsWith(`/${shortcut.direct.form}`)) openShortcut(shortcut);
    });
  }, []);
  useAttendanceReminders(openTimesheet);
  // アプリの画面（WebView）は、ヘッダーを地の色で塗る。
  // iOS 26 のヘッダーは透けていて、スクロールした中身がぼかされずに時刻や戻るボタンと重なって見えるため
  // （ぼかしは画面の ScrollView にしか効かず、WebView の中のスクロールには効かない）
  const webScreen = { title: '', headerTransparent: false, headerStyle: { backgroundColor: c.background }, headerShadowVisible: false };
  return (
    <SaveParkProvider>
      <View style={styles.fill}>
        {/* 保存中のページの置き場。画面の組の後ろに置いて、ほかの画面を見ているあいだも保存を続けさせる（src/components/SavePark.tsx） */}
        <SavePark />
        <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
          {/* 大きな見出し。下に引っぱると縮んで、上のバーに収まる（iOS 標準の動き）。
              いちばん下の画面なので、戻る操作はない。保存を裏で続けている画面は、この下に置く（src/webview/backgroundSaves.ts）。
              そのあいだも ‹ やスワイプで、その画面が出てこないようにする */}
          <Stack.Screen name="index" options={{ title: 'マイアプリ', headerLargeTitle: true, headerBackVisible: false, gestureEnabled: false }} />
          {/* WebView を使わない新しい画面（docs/native-architecture.md）。段階 10 まで、マイアプリから開発中だけ開ける */}
          <Stack.Screen name="native/index" options={{ title: 'ホーム', headerLargeTitle: true }} />
          <Stack.Screen name="native/[section]" options={{ title: '' }} />
          <Stack.Screen name="run/[app]/[form]" options={webScreen} />
          <Stack.Screen name="page" options={webScreen} />
          {/* ページから受け取った PDF（左上で戻る・右上で保存・共有） */}
          <Stack.Screen name="file" options={webScreen} />
          {/* その場で開く申請などは、シートで重ねる（iOS 26 ではガラスの縁のシート）。左上の × で閉じる
              （まとめて申請の途中なら、残りもやめる。やめるのは、シートが本当に閉じたとき。
              ダイアログが開いていれば、× はダイアログだけを閉じる。src/components/EzcraftWebView/EzcraftWebView.tsx） */}
          <Stack.Screen
            name="sheet/[app]/[form]"
            options={{
              ...webScreen,
              presentation: 'modal',
              headerLeft: () => (
                <Pressable
                  onPress={() => router.back()}
                  accessibilityRole="button"
                  accessibilityLabel="閉じる"
                  hitSlop={8}
                >
                  <Icon name="close" size={17} weight="semibold" tintColor={c.text} />
                </Pressable>
              ),
            }}
          />
        </Stack>
        {/* 裏で続けている保存の知らせ（どの画面の上にも出す） */}
        <BackgroundSaveBanner />
      </View>
    </SaveParkProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

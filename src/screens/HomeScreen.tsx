// 新しいホーム（WebView を使わない画面の入口。docs/native-architecture.md の段階 2）。ルートは src/app/(app)/native/index.tsx。
//
// 上から: 自分（名前・部署・社員番号）、今日（日付・会社の休日か・次の休日）、やること（段階 3〜6 で中身を入れる枠）、
// 入口（勤怠・申請・明細・健康・その他）。読めなかったときは、中身の代わりに「いま使えません」と読み直すボタンを出す。
// 自分と休日は、内部の口から並べて読む（src/employee/employeeSource.ts・src/attendance/calendarSource.ts）。
// 一度に替える決まり（WebView の画面と混ぜない）なので、段階 10 まではマイアプリから開発中だけ開ける。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { describeError, NetworkError, SessionExpiredError } from '../api/http';
import { fetchHolidays, nextHoliday } from '../attendance/calendarSource';
import { UnavailableView } from '../components/UnavailableView';
import { dayLabel, localDay } from '../core/calendarDay';
import { versionLabel } from '../core/appVersion';
import { sizes, useColors, type Colors } from '../core/theme';
import { assignmentOn } from '../employee/assignment';
import { fetchMe } from '../employee/employeeSource';
import type { Employee } from '../models/employee';
import type { Holiday } from '../models/holiday';
import { Icon } from '../platform/icons';
import { useSession } from '../session/SessionContext';
import { HOME_SECTIONS, type HomeSection } from './homeSections';

type HomeData = { today: string; me: Employee; holidays: Holiday[] };
type Failure = { kind: 'offline' | 'server'; message: string };

export function HomeScreen() {
  const { session, signOut, reauthenticate } = useSession();
  const c = useColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const demo = session?.demo === true;

  const [data, setData] = useState<HomeData | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // 読み込みが重ならないように（読み込み中に頼まれたら、その読み込みが終わるのを待つ）
  const loading = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback((): Promise<void> => {
    if (!session) return Promise.resolve();
    if (loading.current) return loading.current;
    const run = (async () => {
      const today = localDay();
      const at = Date.now();
      const read = () => Promise.all([fetchMe(session, today), fetchHolidays(session, today)]);
      try {
        let me: Employee;
        let holidays: Holiday[];
        try {
          [me, holidays] = await read();
        } catch (e) {
          // ログインが切れていても、Face ID で入り直せたら、もう一度読む（マイアプリと同じ）
          if (!(e instanceof SessionExpiredError)) throw e;
          const again = await reauthenticate();
          if (again === 'offline') throw new NetworkError();
          if (again !== 'ok') throw e;
          [me, holidays] = await read();
        }
        if (__DEV__) console.log(`[ホーム] 読み込み ${((Date.now() - at) / 1000).toFixed(2)}秒`);
        if (!mounted.current) return;
        setData({ today, me, holidays });
        setFailure(null);
      } catch (e) {
        if (!mounted.current) return;
        if (e instanceof SessionExpiredError) {
          Alert.alert('ログインが切れました', e.message);
          signOut(); // 守り役がログイン画面へ戻す
          return;
        }
        setFailure({ kind: e instanceof NetworkError ? 'offline' : 'server', message: describeError(e) });
      }
    })().finally(() => {
      loading.current = null;
    });
    loading.current = run;
    return run;
  }, [session, reauthenticate, signOut]);

  // 開いたとき・このアプリに戻ってきたとき（日付が変わっているかもしれない）に読む
  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });
    return () => sub.remove();
  }, [load]);

  const reload = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openSection = (section: HomeSection) => {
    router.push({ pathname: '/native/[section]', params: { section: section.key } });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}
    >
      {demo && (
        <Text style={styles.note}>
          デモ: 見本のデータです。サーバーにはつないでいません。{'\n'}Demo mode: sample data only. Nothing is sent to the server.
        </Text>
      )}
      {data === null && failure === null && <ActivityIndicator style={styles.loading} color={c.textSecondary} />}
      {data === null && failure !== null && <UnavailableView kind={failure.kind} message={failure.message} onRetry={reload} retrying={refreshing} />}
      {data !== null && (
        <>
          {failure !== null && <Text style={styles.note}>読み直せませんでした。{failure.message}</Text>}
          <MeCard data={data} styles={styles} />
          <Text style={styles.sectionTitle}>今日</Text>
          <TodayCard data={data} styles={styles} />
          <Text style={styles.sectionTitle}>やること</Text>
          <View style={styles.card}>
            <Text style={styles.secondary}>勤怠と申請の画面ができたら、まだ登録していない日と、承認を待っている申請をここに出します。</Text>
          </View>
          <View style={styles.sections}>
            {HOME_SECTIONS.map((section) => (
              <Pressable
                key={section.key}
                onPress={() => openSection(section)}
                style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={section.title}
                accessibilityHint={section.summary}
              >
                <View style={styles.tileIcon}>
                  <Icon name={section.icon} size={24} weight="medium" tintColor={c.iconGlyph} />
                </View>
                <Text style={styles.tileTitle} numberOfLines={1}>
                  {section.title}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      <Text style={styles.version}>{versionLabel()}</Text>
    </ScrollView>
  );
}

// ---- この画面の中だけで使う小さな部品 ----

function MeCard({ data, styles }: { data: HomeData; styles: ReturnType<typeof createStyles> }) {
  const assignment = assignmentOn(data.me, data.today);
  return (
    <View style={styles.card} accessibilityRole="summary">
      <Text style={styles.name}>{data.me.name || data.me.empNo}</Text>
      {assignment.deptName !== '' && <Text style={styles.secondary}>{assignment.deptName}</Text>}
      <Text style={styles.small}>
        社員番号 {data.me.empNo}
        {data.me.isApprover ? '・承認者' : ''}
      </Text>
    </View>
  );
}

function TodayCard({ data, styles }: { data: HomeData; styles: ReturnType<typeof createStyles> }) {
  const isHoliday = data.holidays.some((h) => h.date === data.today);
  const next = nextHoliday(data.holidays, data.today);
  return (
    <View style={styles.card}>
      <Text style={styles.today}>{dayLabel(data.today)}</Text>
      {isHoliday && <Text style={styles.holiday}>会社の休日</Text>}
      <Text style={styles.small}>{next ? `次の会社の休日: ${dayLabel(next.date)}` : '次の会社の休日は、まだ決まっていません'}</Text>
    </View>
  );
}

function createStyles(c: Colors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 16, paddingBottom: 32, gap: 8 },
    loading: { marginTop: 48 },
    note: { color: c.textSecondary, fontSize: 13, lineHeight: 18, marginBottom: 4 },
    card: { backgroundColor: c.card, borderRadius: sizes.cardRadius, paddingHorizontal: 18, paddingVertical: 16, gap: 4 },
    name: { color: c.text, fontSize: 22, fontWeight: '700' },
    secondary: { color: c.textSecondary, fontSize: 15, lineHeight: 21 },
    small: { color: c.textSecondary, fontSize: 13, marginTop: 2 },
    sectionTitle: { color: c.textSecondary, fontSize: 15, fontWeight: '600', marginTop: 16, marginLeft: 6 },
    today: { color: c.text, fontSize: 20, fontWeight: '600' },
    holiday: { color: c.danger, fontSize: 15, fontWeight: '600' },
    sections: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      marginTop: 20,
    },
    tile: {
      flexBasis: '30%',
      flexGrow: 1,
      backgroundColor: c.card,
      borderRadius: sizes.cardRadius,
      paddingVertical: 16,
      alignItems: 'center',
      gap: 8,
    },
    tileIcon: {
      width: 48,
      height: 48,
      borderRadius: 14,
      backgroundColor: c.iconTile,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileTitle: { color: c.text, fontSize: 15, fontWeight: '500' },
    pressed: { backgroundColor: c.pressed },
    version: { color: c.textSecondary, fontSize: 12, textAlign: 'center', marginTop: 24 },
  });
}

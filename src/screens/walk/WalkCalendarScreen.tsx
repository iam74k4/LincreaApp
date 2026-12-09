// Walk the Talk の歩数の記録: 今週の合計・これまでの合計・1日の平均・今週の目標と進み具合、4 週の日ごとの歩数。
// 週を押すと、その週の歩数入力へ。開けるのは今の週まで（ページと同じく端末の今日で決める。期間の外はどの週も開けない）。
// 日ごとの歩数は日付で合わせて出す（ページは行の順に入れるので、週を飛ばした人はずれる）。
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Loaded, Row, Screen, Section } from '../../components/ui/kit';
import { useReloadOnFocus, useServerData } from '../../components/ui/useServerData';
import { todayString } from '../../core/clock';
import { useColors } from '../../core/theme';
import { useSession } from '../../session/SessionContext';
import { comma, currentWalkWeek, daysOfWeek, progressOf, stepTotals, WALK_WEEKS } from '../../walk/walkRules';
import { loadWalkCalendar } from '../../walk/walkSource';
import { ProgressBar } from './ProgressBar';

const WEEKDAYS = ['月', '火', '水', '木', '金', '土', '日'];

/** 'YYYY-MM-DD' → 'M/D' */
export function shortDate(day: string): string {
  return `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
}

export function WalkCalendarScreen() {
  const { session } = useSession();
  const c = useColors();
  const today = todayString();
  const data = useServerData((signal) => loadWalkCalendar(session!, today, { signal }), [session]);
  useReloadOnFocus(data.reload);
  const week = currentWalkWeek(today);

  return (
    <Screen refreshing={data.refreshing} onRefresh={data.refresh}>
      <Loaded data={data.data} failure={data.failure} loading={data.loading} onRetry={data.reload}>
        {({ steps, goals }) => {
          const totals = stepTotals(steps, week);
          const goal = goals.find((g) => g.week === week)?.stepsGoal ?? 0;
          const byDate = new Map(steps.map((s) => [s.date, s.steps]));
          return (
            <>
              <Section>
                <Row first label="今週の合計" value={week ? `${comma(totals.week)}歩` : '—'} />
                <Row label="これまでの合計" value={`${comma(totals.all)}歩`} />
                <Row label="1日の平均" value={`${comma(totals.average)}歩`} />
                <Row label="今週の目標（1日）" value={week ? `${comma(goal)}歩` : '—'} />
                {week ? <ProgressBar percent={progressOf(totals.week, goal)} /> : null}
              </Section>
              {WALK_WEEKS.map((w) => {
                const days = daysOfWeek(w);
                const open = week > 0 && w.week <= week;
                const sum = days.reduce((s, d) => s + (byDate.get(d) ?? 0), 0);
                return (
                  <Section key={w.week} title={`第${w.week}週 ${shortDate(w.from)}〜${shortDate(w.to)}`}>
                    <View style={styles.grid}>
                      {days.map((d, i) => {
                        // まだ来ていない日は 0 歩でなく「—」（ページは 0 の行を返す）
                        const n = d > today ? null : (byDate.get(d) ?? null);
                        return (
                          <View key={d} style={styles.cell} accessible accessibilityLabel={`${shortDate(d)}（${WEEKDAYS[i]}）${n === null ? '記録なし' : `${comma(n)}歩`}`}>
                            <Text style={[styles.weekday, { color: i >= 5 ? c.danger : c.textSecondary }]}>{WEEKDAYS[i]}</Text>
                            <Text style={[styles.date, { color: c.textSecondary }]}>{shortDate(d)}</Text>
                            <Text style={[styles.steps, { color: n === null ? c.textSecondary : c.text }]} numberOfLines={1} adjustsFontSizeToFit>
                              {n === null ? '—' : comma(n)}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                    <Row
                      label={open ? 'この週の歩数を入力' : 'まだ入力できません'}
                      value={`${comma(sum)}歩`}
                      disabled={!open}
                      onPress={open ? () => router.push({ pathname: '/walk/week', params: { week: String(w.week) } }) : undefined}
                    />
                  </Section>
                );
              })}
              <Button title="目標を設定する" kind="secondary" onPress={() => router.push('/walk/goal')} />
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', paddingHorizontal: 6, paddingVertical: 10 },
  // 5 桁の歩数が隣とくっつかないよう、少し空けて縮める
  cell: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 2 },
  weekday: { fontSize: 12, fontWeight: '600' },
  date: { fontSize: 11, fontVariant: ['tabular-nums'] },
  steps: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
});

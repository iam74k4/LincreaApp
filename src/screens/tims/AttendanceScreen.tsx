// 勤怠 TiMS の最初の画面: 勤務表（月）。日を押すと日の登録へ。月の集計・お知らせ・勤務表の申請と、申請・承認・休暇の残りへの入口。
// empNo を渡すと、承認する人として、その人の勤務表を読むだけで見る（承認はこの画面の下のボタン。applyNo があるとき）。
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { noteAttendanceDays } from '../../attendance/attendanceReminder';
import { applyMonth, loadMonth, loadTimsMe } from '../../attendance/timsSource';
import { hm, leaveAmount, shiftMonth } from '../../attendance/timsRules';
import { decideMonth, loadMonthApply } from '../../approval/approvalSource';
import { Badge, Button, Loaded, Note, Row, Screen, Section } from '../../components/ui/kit';
import { dateLabel } from '../../components/ui/pickers';
import { useServerData } from '../../components/ui/useServerData';
import { confirm, notify, useWrite } from '../../components/ui/useWrite';
import { todayString } from '../../core/clock';
import { assignmentOn } from '../../employee/assignment';
import { useColors, type Colors } from '../../core/theme';
import type { AttendanceMonth, CalendarDay, DayTone, TimsPerson } from '../../models/attendance';
import { useSession } from '../../session/SessionContext';
import { ApproverSheet } from './ApproverSheet';

/** 戻ってきたら読み直す（日の登録・申請のあと） */
export function useReloadOnFocus(reload: () => void) {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      reload();
    }, [reload]),
  );
}

export function statusTone(status: string): 'ok' | 'wait' | 'stop' | 'plain' {
  if (status === '承認済') return 'ok';
  if (status === '申請中') return 'wait';
  if (status === '却下' || status === '取消') return 'stop';
  return 'plain';
}

function toneColor(tone: DayTone, c: Colors): string {
  switch (tone) {
    case 'none':
      return c.danger;
    case 'leave':
      return c.available.text;
    case 'over':
    case 'holidayWork':
      return c.developing.text;
    case 'special':
      return c.accent;
    default:
      return c.textSecondary;
  }
}

export function AttendanceScreen({ month: initialMonth, empNo, applyNo }: { month?: string; empNo?: string; applyNo?: number }) {
  const { session } = useSession();
  const today = todayString();
  const [month, setMonth] = useState(initialMonth && /^\d{4}-\d{2}$/.test(initialMonth) ? initialMonth : today.slice(0, 7));
  const state = useServerData(
    async (signal) => {
      const me = await loadTimsMe(session!, today, { signal });
      const target = empNo ?? me.empNo;
      const viewer = { empNo: me.empNo, empClass: assignmentOn(me, today).empClass };
      const [data, monthApply] = await Promise.all([
        loadMonth(session!, target, month, today, viewer, { signal }),
        applyNo ? loadMonthApply(session!, applyNo, me, { signal }) : Promise.resolve(null),
      ]);
      // 自分の勤務表なら、勤怠登録の通知に日ごとの状態を知らせる（src/attendance/attendanceReminder.ts）
      // u: 未登録の勤務日、o: 休日、r: 登録した日、-: 分からない（退職後など）
      if (target === me.empNo) noteAttendanceDays(month, data.days.map((d) => (d.registered ? 'r' : d.label.includes('未登録') ? 'u' : d.offDay || d.spOffDay ? 'o' : '-')).join(''));
      return { me, data, monthApply };
    },
    [session, month, today, empNo, applyNo],
  );
  useReloadOnFocus(state.reload);
  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {({ me, data, monthApply }) => (
          <MonthBody
            me={me}
            data={data}
            month={month}
            setMonth={setMonth}
            approving={monthApply && monthApply.month === month ? { applyNo: applyNo!, canDecide: monthApply.canDecide } : null}
            onChanged={state.reload}
          />
        )}
      </Loaded>
    </Screen>
  );
}

function MonthBody({
  me,
  data,
  month,
  setMonth,
  approving,
  onChanged,
}: {
  me: TimsPerson;
  data: AttendanceMonth;
  month: string;
  setMonth: (m: string) => void;
  approving: { applyNo: number; canDecide: boolean } | null;
  onChanged: () => void;
}) {
  const c = useColors();
  const { session } = useSession();
  const { busy, run } = useWrite();
  const [sheet, setSheet] = useState(false);
  const [comment, setComment] = useState('');
  const isSelf = data.person.empNo === me.empNo;
  const s = data.summary;
  const n = s.numbers;
  // 今日までの未登録の日（先の日は数えない）
  const today = todayString();
  const unregistered = data.days.filter((d) => d.date <= today && d.label.includes('未登録')).length;

  const submit = async (first: { empNo: string; name: string }, second: { empNo: string; name: string } | null) => {
    let result: { applyNo: number; mailed: boolean } | null = null;
    const ok = await run('勤務表申請', async () => {
      result = await applyMonth(session!, data, first, second);
    });
    if (!ok || !result) return;
    setSheet(false);
    const r: { applyNo: number; mailed: boolean } = result;
    await notify('勤務表申請', r.mailed ? '申請しました。承認までお待ちください。' : '申請しました。ただし、承認者へのメールを送れませんでした。承認者に知らせてください。');
    onChanged();
  };

  const decide = async (reject: boolean) => {
    if (!approving) return;
    if (reject && !comment.trim()) {
      await notify('勤務表', '却下理由を記述してください');
      return;
    }
    if (!(await confirm('勤務表', reject ? '勤務表を却下します。よろしいですか？' : '勤務表を承認します。よろしいですか？', reject ? '却下' : '承認', reject))) return;
    const ok = await run('勤務表', () => decideMonth(session!, approving.applyNo, me, reject, comment));
    if (!ok) return;
    await notify('勤務表', reject ? '勤務表を却下しました' : '勤務表を承認しました');
    router.back();
  };

  return (
    <>
      <View style={styles.monthBar}>
        <Pressable onPress={() => setMonth(shiftMonth(month, -1))} accessibilityRole="button" accessibilityLabel="前の月" hitSlop={10} style={styles.monthArrow}>
          <Text style={[styles.arrow, { color: c.accent }]}>‹</Text>
        </Pressable>
        <Text style={[styles.monthTitle, { color: c.text }]} accessibilityRole="header">
          {`${month.slice(0, 4)}年${Number(month.slice(5))}月`}
        </Text>
        <Pressable onPress={() => setMonth(shiftMonth(month, 1))} accessibilityRole="button" accessibilityLabel="次の月" hitSlop={10} style={styles.monthArrow}>
          <Text style={[styles.arrow, { color: c.accent }]}>›</Text>
        </Pressable>
      </View>

      {data.notices.map((x, i) => (
        <Note key={`${x.kind}-${i}`} text={`${x.kind}  ${x.text}`} />
      ))}

      <Section title={isSelf ? '勤務表' : `${data.person.name} さんの勤務表`}>
        <Row first label="状態" trailing={<Badge text={s.status || '未申請'} tone={statusTone(s.status)} />} />
        {s.status === '却下' && s.comment ? <Row label="却下の理由" detail={s.comment} /> : null}
        {unregistered > 0 ? <Row label="今日までの未登録" value={`${unregistered}日`} tint={c.danger} /> : null}
        <Row label="出勤日数" value={`${n.work_days ?? 0}日`} />
        <Row label="総労働時間" value={hm(n.work_tm ?? 0) || '0:00'} detail={`健康管理時間 ${data.healthHours}時間`} />
        <Row label="時間外" value={hm((n.over_tm ?? 0) + (n.holiday_work1 ?? 0) + (n.holiday_work2 ?? 0)) || '0:00'} />
        <Row label="有休の残り" value={leaveAmount(n.paid_leave_remaining ?? 0, n.paid_leave_remaining_tm ?? 0)} />
      </Section>

      <Section title="日ごと">
        {data.days.map((d, i) => (
          <DayRow
            key={d.date}
            day={d}
            first={i === 0}
            onPress={d.openable ? () => router.push({ pathname: '/tims/day', params: { date: d.date, ...(isSelf ? {} : { emp: data.person.empNo }) } }) : undefined}
          />
        ))}
      </Section>

      {isSelf ? (
        <>
          {data.canApply ? <Button title="勤務表を申請する" onPress={() => setSheet(true)} busy={busy} /> : null}
          <Section title="申請・承認">
            <Row first label="各種申請" detail="残業・休暇・振休などの申請と、自分の申請の一覧" onPress={() => router.push('/tims/apply')} />
            {me.isApprover ? <Row label="承認待ち" detail="あなたが承認する申請と勤務表" onPress={() => router.push('/tims/approval')} /> : null}
            <Row label="休暇の残り" onPress={() => router.push('/tims/leave')} />
          </Section>
          <ApproverSheet visible={sheet} applicant={data.person} viewer={me} date={`${month}-01`} forMonth busy={busy} onSubmit={submit} onClose={() => setSheet(false)} />
        </>
      ) : null}

      {approving?.canDecide ? (
        <Section title="承認" footer="却下するときは、理由を書いてください。">
          <View style={[styles.commentBox, { backgroundColor: c.card }]}>
            <TextInput
              value={comment}
              onChangeText={setComment}
              placeholder="承認コメント、却下理由"
              placeholderTextColor={c.textSecondary}
              multiline
              maxLength={255}
              accessibilityLabel="コメント"
              style={[styles.comment, { color: c.text }]}
            />
          </View>
          <View style={styles.buttons}>
            <Button title="却下" kind="destructive" onPress={() => decide(true)} disabled={busy} />
            <Button title="承認" onPress={() => decide(false)} busy={busy} />
          </View>
        </Section>
      ) : null}
    </>
  );
}

function DayRow({ day, first, onPress }: { day: CalendarDay; first: boolean; onPress?: () => void }) {
  const c = useColors();
  const label = dateLabel(day.date).slice(5);
  // 申請は、状態の文（「残業 01:00」など）に出ていないときか、まだ申請中のときだけ書く
  const applyNote = (d: typeof day) => (!d.apply ? '' : !d.apply.approved ? `${d.apply.kind}（申請中）` : d.label.startsWith(d.apply.kind) ? '' : d.apply.kind);
  // 勤務体系は、平日でなく、状態の文と違うときだけ出す（休日の行は状態の文が「所定休日」など）
  const type = day.workType.replace(/^(一般|監督)・/, '');
  const detail = [type === '平日' || day.label.startsWith(type) ? '' : type, day.hint, applyNote(day), day.telework ? 'テレワーク' : ''].filter(Boolean).join('  ');
  return (
    <Row
      first={first}
      label={label}
      detail={detail}
      value={day.label}
      tint={toneColor(day.tone, c)}
      onPress={onPress}
      accessory={<View style={[styles.dot, { backgroundColor: day.offDay || day.spOffDay ? c.danger : 'transparent' }]} />}
    />
  );
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthArrow: { paddingHorizontal: 16, paddingVertical: 4 },
  arrow: { fontSize: 30, fontWeight: '300' },
  monthTitle: { fontSize: 20, fontWeight: '700' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  commentBox: { borderRadius: 12, padding: 12 },
  comment: { fontSize: 17, minHeight: 72, textAlignVertical: 'top' },
  buttons: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end', marginTop: 8 },
});

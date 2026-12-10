// 勤怠 TiMS の最初の画面: 勤務表（月）。日を押すと日の登録へ。月の集計・お知らせ・勤務表の申請と、申請・承認・休暇の残りへの入口。
// empNo を渡すと、承認する人として、その人の勤務表を読むだけで見る（承認はこの画面の下のボタン。applyNo があるとき）。
// 自分の勤務表では「まとめてコピー」で、コピー元の日を 1 つ選び、コピー先の日（登録済みの日は上書き）をいくつか選んで、まとめて登録できる。
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { noteAttendanceDays } from '../../attendance/attendanceReminder';
import { applyMonth, loadMonth, loadTimsMe, pasteDays, type PasteResult, type Viewer } from '../../attendance/timsSource';
import { canCopyFrom, canPasteTo, dayRowText, hm, leaveAmount, shiftMonth } from '../../attendance/timsRules';
import { decideMonth, loadMonthApply } from '../../approval/approvalSource';
import { Badge, Button, Loaded, Note, Row, Screen, Section, TextArea } from '../../components/ui/kit';
import { dateLabel } from '../../components/ui/pickers';
import { useReloadOnFocus, useServerData, useWithSession } from '../../components/ui/useServerData';
import { confirm, notify, useWrite } from '../../components/ui/useWrite';
import { todayString } from '../../core/clock';
import { assignmentOn } from '../../employee/assignment';
import { useColors, type Colors } from '../../core/theme';
import type { AttendanceMonth, CalendarDay, DayTone, TimsPerson } from '../../models/attendance';
import { Icon } from '../../platform/icons';
import { useSession } from '../../session/SessionContext';
import { statusTone } from './ApplyList';
import { ApproverSheet } from './ApproverSheet';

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
    case 'normal':
      return c.text;
    default:
      return c.textSecondary;
  }
}

/** まとめてコピーときの選び途中（from が null のあいだは、コピー元を選んでいる） */
type Paste = { from: string | null; picked: string[] };

/** 'YYYY-MM-DD' → 「12/08(火)」 */
const shortDate = (date: string) => dateLabel(date).slice(5);

export function AttendanceScreen({ month: initialMonth, empNo, applyNo }: { month?: string; empNo?: string; applyNo?: number }) {
  const { session } = useSession();
  const today = todayString();
  const [month, setMonthState] = useState(initialMonth && /^\d{4}-\d{2}$/.test(initialMonth) ? initialMonth : today.slice(0, 7));
  const [paste, setPaste] = useState<Paste | null>(null);
  const setMonth = (m: string) => {
    setPaste(null);
    setMonthState(m);
  };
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
      // 審査用のデモは、通知を予約しない（見本の未登録の日で、審査の端末に通知が届かないように）
      if (target === me.empNo && !session!.demo) noteAttendanceDays(month, data.days.map((d) => (d.registered ? 'r' : d.label.includes('未登録') ? 'u' : d.offDay || d.spOffDay ? 'o' : '-')).join(''));
      return { me, viewer, data, monthApply };
    },
    [session, month, today, empNo, applyNo],
  );
  useReloadOnFocus(state.reload);
  const loaded = state.data && !state.loading ? state.data : null;
  return (
    <Screen
      refreshing={state.refreshing}
      onRefresh={state.refresh}
      footer={paste && loaded ? <PasteBar paste={paste} data={loaded.data} viewer={loaded.viewer} today={today} onCancel={() => setPaste(null)} onDone={() => {
              setPaste(null);
              state.reload();
            }} /> : undefined}
    >
      {/* 月の切り替えは、読み込み中も出しておく（読み終わるまで、‹ › が消えないように） */}
      <MonthBar month={month} setMonth={setMonth} status={loaded ? loaded.data.summary.status || '未申請' : null} />
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {({ me, data, monthApply }) => (
          <MonthBody
            me={me}
            data={data}
            month={month}
            approving={monthApply && monthApply.month === month ? { applyNo: applyNo!, canDecide: monthApply.canDecide } : null}
            onChanged={state.reload}
            paste={paste}
            setPaste={setPaste}
          />
        )}
      </Loaded>
    </Screen>
  );
}

/** 月の見出しと、前の月・次の月。読み終えたら、勤務表の申請の状態を横に出す */
function MonthBar({ month, setMonth, status }: { month: string; setMonth: (m: string) => void; status: string | null }) {
  const c = useColors();
  return (
    <View style={styles.monthBar}>
      <Pressable onPress={() => setMonth(shiftMonth(month, -1))} accessibilityRole="button" accessibilityLabel="前の月" hitSlop={10} style={styles.monthArrow}>
        <Text style={[styles.arrow, { color: c.accent }]}>‹</Text>
      </Pressable>
      <View style={styles.monthTitleBox} accessible accessibilityRole="header" accessibilityLabel={`${month.slice(0, 4)}年${Number(month.slice(5))}月${status ? `、${status}` : ''}`}>
        <Text style={[styles.monthTitle, { color: c.text }]}>{`${month.slice(0, 4)}年${Number(month.slice(5))}月`}</Text>
        {status ? <Badge text={status} tone={statusTone(status)} /> : null}
      </View>
      <Pressable onPress={() => setMonth(shiftMonth(month, 1))} accessibilityRole="button" accessibilityLabel="次の月" hitSlop={10} style={styles.monthArrow}>
        <Text style={[styles.arrow, { color: c.accent }]}>›</Text>
      </Pressable>
    </View>
  );
}

function MonthBody({
  me,
  data,
  month,
  approving,
  onChanged,
  paste,
  setPaste,
}: {
  me: TimsPerson;
  data: AttendanceMonth;
  month: string;
  approving: { applyNo: number; canDecide: boolean } | null;
  onChanged: () => void;
  paste: Paste | null;
  setPaste: (p: Paste | null) => void;
}) {
  const c = useColors();
  const { session } = useSession();
  const { busy, run, guard } = useWrite();
  const [sheet, setSheet] = useState(false);
  const [comment, setComment] = useState('');
  const isSelf = data.person.empNo === me.empNo;
  const s = data.summary;
  const n = s.totals;
  // 今日までの未登録の日（先の日は数えない）
  const today = todayString();
  const unregistered = data.days.filter((d) => d.date <= today && d.label.includes('未登録')).length;
  // まとめて写せるのは、自分の、まだ申請していない月だけ。コピー元かコピー先になる日がなければ出さない
  const canPaste = isSelf && !data.readOnly && data.days.some(canCopyFrom) && data.days.some((d) => canPasteTo(d, ''));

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

  /** 日の行を押したとき: ふだんはその日を開く。まとめてコピーあいだは、コピー元を決めるか、コピー先を選ぶ・外す */
  const pressOf = (d: CalendarDay): (() => void) | undefined => {
    if (paste) {
      if (paste.from === null) return canCopyFrom(d) ? () => setPaste({ from: d.date, picked: [] }) : undefined;
      // コピー元をもう一度押したら、コピー元を選び直す
      if (d.date === paste.from) return () => setPaste({ from: null, picked: [] });
      if (!canPasteTo(d, paste.from)) return undefined;
      return () => setPaste({ ...paste, picked: paste.picked.includes(d.date) ? paste.picked.filter((x) => x !== d.date) : [...paste.picked, d.date].sort() });
    }
    if (!d.openable) return undefined;
    return () => router.push({ pathname: '/tims/day', params: { date: d.date, ...(isSelf ? {} : { emp: data.person.empNo }) } });
  };

  return (
    <>
      {data.notices.map((x, i) => (
        <Note key={`${x.kind}-${i}`} text={`${x.kind}  ${x.text}`} />
      ))}

      <Section title={isSelf ? undefined : `${data.person.name} さんの勤務表`}>
        <View style={styles.totals}>
          <Total label="未登録" value={`${unregistered}日`} tint={unregistered > 0 ? c.danger : undefined} spoken="今日までの未登録" />
          <Total label="出勤" value={`${n.workDays}日`} spoken="出勤日数" />
          <Total label="総労働" value={hm(n.workMinutes) || '0:00'} spoken="総労働時間" />
          <Total label="時間外" value={hm(n.overMinutes + n.holidayWork1 + n.holidayWork2) || '0:00'} />
        </View>
        <Text style={[styles.totalsNote, { color: c.textSecondary, borderTopColor: c.separator }]}>
          {`有休の残り ${leaveAmount(s.paidLeaveRemaining.days, s.paidLeaveRemaining.minutes)}　健康管理時間 ${data.healthHours}時間`}
        </Text>
        {s.status === '却下' && s.comment ? <Text style={[styles.totalsNote, { color: c.danger, borderTopColor: c.separator }]}>{`却下の理由: ${s.comment}`}</Text> : null}
      </Section>

      <Section
        title="日ごと"
        trailing={
          canPaste && !paste ? (
            <Pressable onPress={() => setPaste({ from: null, picked: [] })} accessibilityRole="button" hitSlop={10}>
              <Text style={[styles.headAction, { color: c.accent }]}>まとめてコピー</Text>
            </Pressable>
          ) : undefined
        }
      >
        {data.days.map((d, i) => (
          <DayRow key={d.date} day={d} today={today} first={i === 0} onPress={pressOf(d)} paste={paste} />
        ))}
      </Section>

      {isSelf ? (
        <>
          {data.canApply && !paste ? <Button title="勤務表を申請する" onPress={() => setSheet(true)} busy={busy} /> : null}
          <Section title={me.isApprover ? '申請・承認' : '申請'}>
            <Row first label="各種申請" detail="残業・休暇・振休などの申請と、自分の申請の一覧" onPress={() => router.push('/tims/apply')} />
            {me.isApprover ? <Row label="承認待ち" detail="あなたが承認する申請と勤務表" onPress={() => router.push('/tims/approval')} /> : null}
            <Row label="休暇の残り" onPress={() => router.push('/tims/leave')} />
          </Section>
          <ApproverSheet visible={sheet} applicant={data.person} viewer={me} date={`${month}-01`} forMonth busy={busy} onSubmit={submit} onClose={() => setSheet(false)} />
        </>
      ) : null}

      {approving?.canDecide ? (
        <Section title="承認" footer="却下するときは、理由を書いてください。">
          <TextArea label="コメント" value={comment} onChangeText={setComment} placeholder="入力" />
          <View style={styles.buttons}>
            <Button title="却下" kind="destructive" onPress={guard(() => decide(true))} disabled={busy} />
            <Button title="承認" onPress={guard(() => decide(false))} busy={busy} />
          </View>
        </Section>
      ) : null}
    </>
  );
}

/** 月の集計の 1 つ（名前を小さく、数を大きく） */
function Total({ label, value, tint, spoken }: { label: string; value: string; tint?: string; spoken?: string }) {
  const c = useColors();
  return (
    <View style={styles.total} accessible accessibilityLabel={`${spoken ?? label}、${value}`}>
      <Text style={[styles.totalLabel, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[styles.totalValue, { color: tint ?? c.text }]}>{value}</Text>
    </View>
  );
}

/**
 * 日の行: 日付・出勤〜退勤・右に状態（通常は実働、残業・休暇・未登録）。休日は低く控えめに、今日は地を青く。
 * まとめてコピーあいだは、選べない行を薄くし、コピー先の行の左に選んだかの丸を出す
 */
function DayRow({ day, today, first, onPress, paste }: { day: CalendarDay; today: string; first: boolean; onPress?: () => void; paste: Paste | null }) {
  const c = useColors();
  const label = shortDate(day.date);
  const { time, value } = dayRowText(day);
  // 申請は、状態の文（「残業 1:00」など）に出ていないときか、まだ申請中のときだけ書く
  const applyNote = !day.apply ? '' : !day.apply.approved ? `${day.apply.kind}（申請中）` : day.label.startsWith(day.apply.kind) ? '' : day.apply.kind;
  // 勤務体系は、平日でなく、状態の文と違うときだけ出す（休日の行は状態の文が「所定休日」など）
  const type = day.workType.replace(/^(一般|監督)・/, '');
  const detail = [type === '平日' || day.label.startsWith(type) ? '' : type, day.hint, applyNote].filter(Boolean).join('  ');
  // まだ来ていない日は、登録がなくても「未登録」と赤くしない（上の「今日までの未登録」と同じく、先の日は数えない）
  const notYet = day.date > today && day.label === '未登録';
  const missing = day.label === '未登録' && !notYet;
  const isToday = day.date === today;
  // 登録のない休日は、低く控えめな行にする（働く日を見つけやすく）
  const quiet = (day.offDay || day.spOffDay) && !day.registered && day.tone !== 'none';
  const source = paste?.from === day.date;
  const picking = paste !== null && paste.from !== null;
  const checked = picking && paste.picked.includes(day.date);
  const dimmed = paste !== null && !onPress && !source;
  const spoken = [
    label,
    isToday ? '今日' : '',
    time,
    notYet ? 'まだ来ていない日' : value,
    day.telework ? 'テレワーク' : '',
    day.overApplyMissing ? '残業の申請が必要' : '',
    detail,
    source ? 'コピー元' : '',
  ]
    .filter(Boolean)
    .join('、');
  const body = (
    <View
      style={[
        quiet ? styles.quietRow : styles.dayRow,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator },
        quiet && { backgroundColor: c.background },
        isToday && { backgroundColor: `${c.accent}1F` },
        dimmed && styles.dimmed,
      ]}
    >
      {picking && onPress && !source ? <Icon name={checked ? 'check-filled' : 'circle-empty'} size={20} tintColor={checked ? c.accent : c.textSecondary} /> : null}
      <Text style={[quiet ? styles.quietDate : styles.dayDate, { color: isToday ? c.accent : quiet || (notYet && !(picking && onPress)) ? c.textSecondary : c.text }, isToday && styles.bold]}>{label}</Text>
      <View style={styles.grow}>
        {quiet ? (
          <Text style={[styles.quietText, { color: c.textSecondary }]}>{value}</Text>
        ) : time || day.telework ? (
          <View style={styles.timeLine}>
            {time ? <Text style={[styles.dayTime, { color: c.textSecondary }]}>{time}</Text> : null}
            {day.telework ? <Icon name="home" size={14} tintColor={c.textSecondary} /> : null}
          </View>
        ) : null}
        {detail && !quiet ? <Text style={[styles.detail, { color: c.textSecondary }]}>{detail}</Text> : null}
      </View>
      {quiet ? null : (
        <View style={styles.dayRight}>
          {/* コピー元の行は、右の欄に印だけを出す（時刻を 2 行に折らない） */}
          {source ? (
            <Badge text="コピー元" tone="ok" />
          ) : missing ? (
            <Badge text={value} tone="stop" />
          ) : (
            <Text style={[styles.dayValue, { color: notYet ? c.textSecondary : toneColor(day.tone, c) }]} numberOfLines={1}>
              {notYet ? '—' : value}
            </Text>
          )}
          {day.overApplyMissing && !source ? <Text style={[styles.dayWarn, { color: c.developing.text }]}>要申請</Text> : null}
        </View>
      )}
      {onPress && !paste && !quiet ? <Icon name="chevron-forward" size={13} weight="semibold" tintColor={c.textSecondary} /> : null}
    </View>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={spoken} accessibilityState={paste ? { disabled: !source } : undefined}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={picking && !source ? 'checkbox' : 'button'}
      accessibilityState={picking && !source ? { checked } : undefined}
      accessibilityHint={source ? '押すとコピー元を選び直します' : undefined}
      accessibilityLabel={spoken}
      style={({ pressed }) => pressed && { backgroundColor: c.pressed }}
    >
      {body}
    </Pressable>
  );
}

/** まとめてコピーあいだ、画面の下に出す帯: いまの段（コピー元を選ぶ・コピー先を選ぶ）と、やめる・登録する */
function PasteBar({ paste, data, viewer, today, onCancel, onDone }: { paste: Paste; data: AttendanceMonth; viewer: Viewer; today: string; onCancel: () => void; onDone: () => void }) {
  const c = useColors();
  const { session } = useSession();
  const withSession = useWithSession();
  const { busy, run, guard } = useWrite();
  const count = paste.picked.length;
  const register = async () => {
    const from = paste.from;
    if (!from || count === 0) return;
    const list = paste.picked.map(shortDate).join('、');
    const overwrite = data.days.filter((d) => d.registered && paste.picked.includes(d.date)).length;
    const note = overwrite > 0 ? `\n登録済みの${overwrite}日は上書きします（備考は残します）。` : '';
    if (!(await confirm('まとめてコピー', `${shortDate(from)} の内容を、${list} に登録します。${note}`, '登録する'))) return;
    let results: PasteResult[] = [];
    const ok = await run('まとめてコピー', async () => {
      results = await pasteDays(session!, data.person.empNo, from, paste.picked, today, viewer, (work) => withSession(work));
    });
    if (!ok) return;
    const failed = results.filter((r) => r.error);
    const done = results.length - failed.length;
    await notify(
      'まとめてコピー',
      failed.length === 0
        ? `${done}日を登録しました。`
        : [done > 0 ? `${done}日を登録しました。` : '', '登録できなかった日:', ...failed.map((r) => `${shortDate(r.date)}  ${r.error}`)].filter(Boolean).join('\n'),
    );
    onDone();
  };
  return (
    <View style={styles.pasteBar}>
      <Text style={[styles.pasteText, { color: c.text, backgroundColor: c.card, borderColor: c.separator }]} accessibilityLiveRegion="polite">
        {paste.from === null ? 'コピー元の日を選択' : 'コピー先の日を選択'}
      </Text>
      <View style={styles.pasteButtons}>
        <Button title="やめる" kind="secondary" onPress={onCancel} disabled={busy} />
        {paste.from !== null ? (
          <View style={styles.grow}>
            <Button title={count > 0 ? `${count}日を登録` : '登録'} onPress={guard(register)} busy={busy} disabled={count === 0} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthArrow: { paddingHorizontal: 16, paddingVertical: 4 },
  arrow: { fontSize: 30, fontWeight: '300' },
  monthTitleBox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  monthTitle: { fontSize: 20, fontWeight: '700' },
  totals: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
  total: { flex: 1, gap: 2 },
  totalLabel: { fontSize: 12 },
  totalValue: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  totalsNote: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  headAction: { fontSize: 15, fontWeight: '600' },
  dayRow: { minHeight: 50, paddingLeft: 16, paddingRight: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  quietRow: { minHeight: 34, paddingLeft: 16, paddingRight: 12, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 10 },
  dimmed: { opacity: 0.35 },
  dayDate: { width: 84, fontSize: 16, fontVariant: ['tabular-nums'] },
  quietDate: { width: 84, fontSize: 13, fontVariant: ['tabular-nums'] },
  quietText: { fontSize: 13 },
  bold: { fontWeight: '700' },
  grow: { flex: 1, gap: 2 },
  timeLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dayTime: { fontSize: 14, fontVariant: ['tabular-nums'] },
  detail: { fontSize: 12, lineHeight: 16 },
  dayRight: { alignItems: 'flex-end', gap: 2, maxWidth: '45%' },
  dayValue: { fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  dayWarn: { fontSize: 11 },
  buttons: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end', marginTop: 8 },
  pasteBar: { gap: 8 },
  // 帯は一覧の上に浮くので、文は地を敷いて読めるようにする
  pasteText: {
    alignSelf: 'center',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pasteButtons: { flexDirection: 'row', gap: 12, alignItems: 'center' },
});

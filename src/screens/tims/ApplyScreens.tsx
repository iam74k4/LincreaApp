// 勤怠の申請の画面: 入口（新規申請の 7 種類と、自分の申請の一覧）・新規申請・申請の詳細（承認・却下・取消）・休暇の残り。
// 確かめの文と書く値は今のページ（frmApply・frmApply_*）と同じ（src/apply/applySource.ts）。
import { router } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { approveApply, balanceKindsOf, cancelApply, loadApply, loadBalances, loadCompGrant, loadKinds, loadMyApplies, loadWorkType, rejectApply, submitApply } from '../../apply/applySource';
import { APPLY_FORMS, fieldsOf, formLabel, hm, statusRows, type ApplyDraft, type ApplyForm } from '../../apply/applyRules';
import { loadTimsMe } from '../../attendance/timsSource';
import { hhmm, leaveAmount, minutesOf } from '../../attendance/timsRules';
import { Badge, Button, Empty, Field, Loaded, Note, Row, Screen, Section, Segmented } from '../../components/ui/kit';
import { dateLabel, DateField, SelectField, TimeField } from '../../components/ui/pickers';
import { useReloadOnFocus, useServerData } from '../../components/ui/useServerData';
import { confirm, notify, useWrite } from '../../components/ui/useWrite';
import { todayString } from '../../core/clock';
import { useColors } from '../../core/theme';
import type { LeaveBalance, PendingItem, TimsPerson } from '../../models/attendance';
import type { Approver } from '../../models/employee';
import { useSession } from '../../session/SessionContext';
import { ApproverSheet } from './ApproverSheet';
import { statusTone } from './AttendanceScreen';
import { useUnsavedGuard } from '../../components/ui/useUnsavedGuard';

const timeText = (m: number) => (m ? hhmm(m) : '');

// ---------------------------------------------------------------- 入口

const FILTERS = [
  { key: 'open', label: '申請中' },
  { key: 'done', label: '承認済' },
  { key: 'all', label: 'すべて' },
] as const;

type Filter = (typeof FILTERS)[number]['key'];

export function ApplyHomeScreen() {
  const { session } = useSession();
  const today = todayString();
  const [filter, setFilter] = useState<Filter>('open');
  const state = useServerData(
    async (signal) => {
      const me = await loadTimsMe(session!, today, { signal });
      const statuses = filter === 'open' ? ['申請中', '却下'] : filter === 'done' ? ['承認済'] : [];
      return loadMyApplies(session!, me.empNo, statuses, { signal });
    },
    [session, today, filter],
  );
  useReloadOnFocus(state.reload);
  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <Section title="新規申請">
        {APPLY_FORMS.map((f, i) => (
          <Row key={f.form} first={i === 0} label={f.label} detail={f.note} onPress={() => router.push({ pathname: '/tims/apply/new', params: { form: f.form } })} />
        ))}
      </Section>
      <Section title="自分の申請">
        <Segmented items={FILTERS} value={filter} onChange={setFilter} />
      </Section>
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {(items) => (items.length === 0 ? <Empty text="申請はありません" /> : <ApplyList items={items} mine />)}
      </Loaded>
    </Screen>
  );
}

/** 申請の一覧（勤務表の申請は、その月の勤務表を開く） */
/** 申請の一覧。mine のときは自分の申請なので、申請者の名前を出さない */
export function ApplyList({ items, accessory, mine = false }: { items: readonly PendingItem[]; accessory?: (item: PendingItem) => ReactNode; mine?: boolean }) {
  const c = useColors();
  return (
    <Section>
      {items.map((it, i) => (
        <Row
          key={`${it.isMonth ? 'm' : 'a'}${it.applyNo}`}
          first={i === 0}
          label={it.isMonth ? `勤務表 ${it.target}` : `${it.kind} ${it.target}`}
          detail={[mine ? '' : it.empName, it.time, it.reason, `申請 ${it.applyDateTime}`].filter(Boolean).join('\n')}
          trailing={<Badge text={it.status} tone={statusTone(it.status)} />}
          accessory={accessory?.(it)}
          tint={c.textSecondary}
          onPress={() =>
            it.isMonth
              ? router.push({ pathname: '/tims', params: { month: it.target.replace('/', '-'), emp: it.empNo, applyNo: String(it.applyNo) } })
              : router.push({ pathname: '/tims/apply/[no]', params: { no: String(it.applyNo) } })
          }
        />
      ))}
    </Section>
  );
}

// ---------------------------------------------------------------- 新規申請

export function NewApplyScreen({ form, date }: { form: ApplyForm; date?: string }) {
  const { session } = useSession();
  const today = todayString();
  const state = useServerData(
    async (signal) => {
      const [me, kinds] = await Promise.all([loadTimsMe(session!, today, { signal }), loadKinds(session!, form, { signal })]);
      return { me, kinds };
    },
    [session, today, form],
  );
  if (state.data) return <NewApplyForm me={state.data.me} kinds={state.data.kinds} form={form} date={date ?? ''} />;
  return (
    <Screen>
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {() => null}
      </Loaded>
    </Screen>
  );
}

function NewApplyForm({ me, kinds, form, date }: { me: TimsPerson; kinds: string[]; form: ApplyForm; date: string }) {
  const c = useColors();
  const { session } = useSession();
  const { busy, run } = useWrite();
  const [initial] = useState<ApplyDraft>({ form, kind: kinds[0] ?? '', from: date, to: date, transferDate: '', tmFrom: 0, tmTo: 0, reason: '', remarks: '' });
  const [d, setD] = useState<ApplyDraft>(initial);
  const { leave } = useUnsavedGuard(JSON.stringify(d) !== JSON.stringify(initial));
  // 日付ごとの勤務体系（選んだ日のものだけを出す）
  const [types, setTypes] = useState<Record<string, string>>({});
  const [balances, setBalances] = useState<LeaveBalance[] | null>(null);
  const [comp, setComp] = useState<{ grantDays: number; numUse: number; remaining: number } | null>(null);
  const [sheet, setSheet] = useState(false);
  const f = fieldsOf(form, d.kind);
  const set = (patch: Partial<ApplyDraft>) => setD((x) => ({ ...x, ...patch }));
  const today = todayString();

  // 日付を選んだら勤務体系を出す（ページの dt_from_onChange）
  useEffect(() => {
    if (!d.from) return;
    let live = true;
    loadWorkType(session!, me, d.from).then(
      (t) => live && setTypes((x) => ({ ...x, [d.from]: t })),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [session, me, d.from]);
  useEffect(() => {
    if (!f.transfer || !d.transferDate) return;
    let live = true;
    // 休日出勤日は、承認済の振休を考えない勤務体系（ページの getWorkTP(…, true)）
    loadWorkType(session!, me, d.transferDate, true).then(
      (t) => live && setTypes((x) => ({ ...x, [`t${d.transferDate}`]: t })),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [session, me, d.transferDate, f.transfer]);
  const workType = d.from ? (types[d.from] ?? '') : '';
  const transferType = f.transfer && d.transferDate ? (types[`t${d.transferDate}`] ?? '') : '';
  // 残り（有給・特別休暇は日付の日で、代休は休日出勤日に付いた代休）
  const kinds4 = balanceKindsOf(form);
  const base = d.from || today;
  useEffect(() => {
    if (kinds4.length === 0) return;
    let live = true;
    loadBalances(session!, me, kinds4, base).then(
      (b) => live && setBalances(b),
      () => live && setBalances(null),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- kinds4 は form で決まる
  }, [session, me, form, base]);
  useEffect(() => {
    if (form !== 'frmApply_daikyu') return;
    let live = true;
    loadCompGrant(session!, me.empNo, d.from || today).then(
      (x) => live && setComp(x),
      () => live && setComp(null),
    );
    return () => {
      live = false;
    };
  }, [session, me, form, d.from, today]);

  const submit = useCallback(
    async (first: Approver, second: Approver | null) => {
      const ok = await run(formLabel(form), async () => {
        await submitApply(session!, me, d, first, second);
      });
      if (!ok) return;
      setSheet(false);
      await notify('申請しました', '承認までお待ちください');
      leave();
    },
    [run, form, session, me, d, leave],
  );

  const tmLabels = form === 'frmApply_chikokuSotai' ? [d.kind === '早退' ? '退勤' : '出勤'] : form === 'frmApply_zangyo' || form === 'frmApply_kyuzitu' ? ['開始', '終了'] : ['休暇 開始', '休暇 終了'];

  return (
    <Screen footer={<Button title="申請へ進む" onPress={() => (d.reason.trim() ? setSheet(true) : notify('入力項目エラー', '理由を入れてください'))} busy={busy} />}>
      {form === 'frmApply_daikyu' ? <Note text="代休を取ると、給与から控除されます。" /> : null}
      <Section title={formLabel(form)}>
        <Row first label="申請者" value={me.name} />
        {f.kindChoice ? <SelectField label="種類" value={d.kind} options={kinds.map((k) => ({ value: k, label: k }))} onChange={(k) => set({ kind: k, tmFrom: 0, tmTo: 0, to: d.from })} /> : null}
        {f.transfer ? <DateField label="休日出勤日" value={d.transferDate} onChange={(t) => set({ transferDate: t })} /> : null}
        {f.transfer && transferType ? <Row label="休日出勤日の勤務" value={transferType} /> : null}
        <DateField
          label={form === 'frmApply_hurikyu' ? '振替休日' : f.kindChoice && form !== 'frmApply_chikokuSotai' ? '休暇取得日' : form === 'frmApply_daikyu' ? '休暇取得日' : '日付'}
          value={d.from}
          onChange={(t) => set({ from: t, to: !d.to || d.to < t ? t : d.to })}
        />
        {f.to ? <DateField label="終わりの日" value={d.to} min={d.from || undefined} onChange={(t) => set({ to: t })} /> : null}
        {workType ? <Row label="勤務体系" value={workType} /> : null}
        {f.tmFrom ? <TimeField label={tmLabels[0]} value={timeText(d.tmFrom)} onChange={(t) => set({ tmFrom: minutesOf(t) })} /> : null}
        {f.tmTo ? <TimeField label={tmLabels[1]} value={timeText(d.tmTo)} onChange={(t) => set({ tmTo: minutesOf(t) })} /> : null}
      </Section>

      <Section title="理由（必須）">
        <View style={[styles.textBox, { backgroundColor: c.card }]}>
          <TextInput
            value={d.reason}
            onChangeText={(t) => set({ reason: t })}
            multiline
            maxLength={255}
            placeholder="理由"
            placeholderTextColor={c.textSecondary}
            accessibilityLabel="理由"
            style={[styles.text, { color: c.text }]}
          />
        </View>
      </Section>
      <Section title="備考">
        <Field first label="備考" value={d.remarks} onChangeText={(t) => set({ remarks: t })} maxLength={255} />
      </Section>

      {balances ? (
        <Section title={`残り（${dateLabel(base)} 時点）`}>
          {balances.map((b, i) => (
            <Row
              key={b.kind}
              first={i === 0}
              label={b.kind}
              value={leaveAmount(b.remainingDays, b.remainingMinutes)}
              detail={`付与 ${leaveAmount(b.grantDays, b.grantHours * 60)} ／ 使用 ${leaveAmount(b.useDays, b.useHours * 60)}`}
            />
          ))}
        </Section>
      ) : null}
      {comp ? (
        <Section title="代休">
          <Row first label="残り" value={`${comp.remaining}日`} detail={`付与 ${comp.grantDays}日 ／ 使用 ${comp.numUse}日`} />
        </Section>
      ) : null}

      <ApproverSheet visible={sheet} applicant={me} viewer={me} date={d.from || today} forMonth={false} busy={busy} onSubmit={submit} onClose={() => setSheet(false)} />
    </Screen>
  );
}

// ---------------------------------------------------------------- 申請の詳細

export function ApplyDetailScreen({ applyNo }: { applyNo: number }) {
  const { session } = useSession();
  const today = todayString();
  const state = useServerData(
    async (signal) => {
      const me = await loadTimsMe(session!, today, { signal });
      return { me, detail: await loadApply(session!, applyNo, me, { signal }) };
    },
    [session, today, applyNo],
  );
  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {({ me, detail }) => (detail ? <ApplyDetail me={me} detail={detail} /> : <Empty text="この申請は見られません（見つからないか、権限がありません）" />)}
      </Loaded>
    </Screen>
  );
}

function ApplyDetail({ me, detail }: { me: TimsPerson; detail: NonNullable<Awaited<ReturnType<typeof loadApply>>> }) {
  const c = useColors();
  const { session } = useSession();
  const { busy, run, guard } = useWrite();
  const [comment, setComment] = useState('');
  const a = detail.apply;
  const { approve, reject, cancel } = detail.actions;
  const time = a.tmFrom || a.tmTo ? [a.tmFrom ? hm(a.tmFrom) : '', a.tmTo ? hm(a.tmTo) : ''].filter(Boolean).join('〜') : '';

  const act = async (kind: '承認' | '却下' | '取消') => {
    if ((kind === '却下' || kind === '取消') && !comment.trim()) {
      return notify('入力項目エラー', kind === '却下' ? '却下理由を記述してください' : '取消の理由を入れてください');
    }
    const message = kind === '取消' ? '申請を取消します。よろしいですか？\n取り消した申請は元に戻せません' : `申請を${kind}します。よろしいですか？`;
    if (!(await confirm(`${a.kind}申請`, message, kind, kind !== '承認'))) return;
    const work = kind === '承認' ? approveApply : kind === '却下' ? rejectApply : cancelApply;
    const ok = await run(`${a.kind}申請`, () => work(session!, a.applyNo, me, comment));
    if (!ok) return;
    await notify(`${a.kind}申請`, kind === '取消' ? '申請を取り消しました' : kind === '却下' ? '申請を却下しました' : '承認しました');
    router.back();
  };

  return (
    <>
      <Section title={`${a.kind}申請`}>
        <Row first label="状態" trailing={<Badge text={a.status} tone={statusTone(a.status)} />} />
        <Row label="申請No" value={String(a.applyNo)} />
        <Row label="申請者" value={a.empName} detail={a.deptName} />
        <Row label="申請日時" value={`${dateLabel(a.applyDate)} ${a.applyTime}`} />
        {a.transferDate ? <Row label="休日出勤日" value={dateLabel(a.transferDate)} /> : null}
        <Row label={a.kind === '振休' ? '振替休日' : '日付'} value={a.to && a.to !== a.from ? `${dateLabel(a.from)}\n〜${dateLabel(a.to)}` : dateLabel(a.from)} />
        {time ? <Row label="時刻" value={time} /> : null}
        {a.workType ? <Row label="勤務体系" value={a.workType} /> : null}
        <Row label="理由" detail={a.reason} />
        {a.remarks ? <Row label="備考" detail={a.remarks} /> : null}
        {a.comment ? <Row label="コメント" detail={a.comment} /> : null}
      </Section>
      <Section title="承認の状況">
        {statusRows(a).map((s, i) => (
          <Row key={s.step} first={i === 0} label={s.step} detail={s.approver} value={[s.state, s.date ? dateLabel(s.date) : ''].filter(Boolean).join('\n')} />
        ))}
      </Section>
      {approve || reject || cancel ? (
        <Section title="コメント" footer={reject || cancel ? '却下・取消のときは、理由を書いてください。' : undefined}>
          <View style={[styles.textBox, { backgroundColor: c.card }]}>
            <TextInput
              value={comment}
              onChangeText={setComment}
              multiline
              maxLength={255}
              placeholder="承認コメント、却下理由、取消理由等"
              placeholderTextColor={c.textSecondary}
              accessibilityLabel="コメント"
              style={[styles.text, { color: c.text }]}
            />
          </View>
        </Section>
      ) : null}
      {approve || reject || cancel ? (
        <View style={styles.buttons}>
          {cancel ? <Button title="取消" kind="destructive" onPress={guard(() => act('取消'))} disabled={busy} /> : null}
          {reject ? <Button title="却下" kind="destructive" onPress={guard(() => act('却下'))} disabled={busy} /> : null}
          {approve ? <Button title="承認" onPress={guard(() => act('承認'))} busy={busy} /> : null}
        </View>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- 休暇の残り

const LEAVE_KINDS = ['有休', 'リフレッシュ休暇', '介護休暇', '看護休暇'];

export function LeaveScreen() {
  const { session } = useSession();
  const today = todayString();
  const state = useServerData(
    async (signal) => {
      const me = await loadTimsMe(session!, today, { signal });
      return loadBalances(session!, me, LEAVE_KINDS, today, { signal });
    },
    [session, today],
  );
  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {(list) => (
          <>
            {/* 有休はいつも出す。ほかは、付与か使用があるものだけ（付与のない休暇を並べない） */}
            {list.filter((b) => b.kind === '有休' || b.grantDays || b.grantHours || b.useDays || b.useHours).map((b) => (
              <Section key={b.kind} title={b.kind}>
                <Row first label="残り" value={leaveAmount(b.remainingDays, b.remainingMinutes)} />
                <Row label="付与" value={leaveAmount(b.grantDays, b.grantHours * 60)} />
                <Row label="使用（申請中を含む）" value={leaveAmount(b.useDays, b.useHours * 60)} />
                {b.expireDays || b.expireHours ? <Row label="期限切れ" value={leaveAmount(b.expireDays, b.expireHours * 60)} /> : null}
                {b.details.map((x) => (
                  <Row key={x.expire} label={`${dateLabel(x.expire)} まで`} value={leaveAmount(x.days, x.hours * 60)} />
                ))}
              </Section>
            ))}
            <Note text={`${dateLabel(today)} 時点。今年度の付与と、勤務表の登録・申請中と承認済の申請から数えています。付与のない休暇は出していません。`} />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

const styles = StyleSheet.create({
  textBox: { borderRadius: 12, padding: 12 },
  text: { fontSize: 17, minHeight: 72, textAlignVertical: 'top' },
  buttons: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end', marginTop: 8 },
});

// 日の登録（ページの frmAttendanceDtl「勤怠実績登録」）: 出勤・退勤・休憩・休暇・工数（プロジェクトと作業内訳）・備考。
// 確かめの文と書く値は今のページと同じ（src/attendance/timsRules.ts の validateDay、timsSource.ts の saveDay）。
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { deleteDay, findProject, loadCopy, loadDay, loadTimsMe, loadWorkContents, saveDay, searchProjects, type DayForm, type Project } from '../../attendance/timsSource';
import { draftWorkMinutes, EMPTY_LINE, fixedContentOf, hhmm, hm, minutesOf, packBreaks, validateDay, type DayDraft } from '../../attendance/timsRules';
import { Button, Field, Loaded, Note, Row, Screen, Section, SwitchRow, TextArea } from '../../components/ui/kit';
import { dateLabel, nowMinutes, SearchField, SelectField, TimeField, type Found } from '../../components/ui/pickers';
import { type LoadFailure, useServerData, useWithSession } from '../../components/ui/useServerData';
import { confirm, notify, useWrite } from '../../components/ui/useWrite';
import { todayString } from '../../core/clock';
import { assignmentOn } from '../../employee/assignment';
import type { ProjectLine } from '../../models/attendance';
import { useSession } from '../../session/SessionContext';
import { useUnsavedGuard } from '../../components/ui/useUnsavedGuard';

const MAX_LINES = 6;

/** 工数の行の、この画面だけの番号（行を消したとき、下の行の入力や検索の欄が上の行にずれないように key に使う。サーバーには送らない） */
let lineSeq = 0;
const newLineId = () => ++lineSeq;

/** 分 ↔ 欄の 'HH:MM'（0 は空） */
const timeText = (m: number) => (m ? hhmm(m) : '');
/** 終わりの時刻を空から開いたときの始めの値（始まりがあればその 1 時間後、なければいまの時刻。前の版のダイヤルと同じ） */
const endStart = (from: number) => (from ? from + 60 : nowMinutes());

export function DayScreen({ date, empNo }: { date: string; empNo?: string }) {
  const { session } = useSession();
  const today = todayString();
  const state = useServerData(
    async (signal) => {
      const me = await loadTimsMe(session!, today, { signal });
      const viewer = { empNo: me.empNo, empClass: assignmentOn(me, today).empClass };
      const [form, contents] = await Promise.all([loadDay(session!, empNo ?? me.empNo, date, today, viewer, { signal }), loadWorkContents(session!, { signal })]);
      return { form, contents };
    },
    [session, date, empNo, today],
  );
  if (state.data) {
    const { form, contents } = state.data;
    return <DayEditor key={JSON.stringify(form.draft) + form.exists} form={form} contents={contents} refreshing={state.refreshing} onRefresh={state.refresh} failure={state.failure} onRetry={state.reload} />;
  }
  return (
    <Screen>
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {() => null}
      </Loaded>
    </Screen>
  );
}

function DayEditor({
  form,
  contents,
  refreshing,
  onRefresh,
  failure,
  onRetry,
}: {
  form: DayForm;
  contents: { id: string; major: string; mid: string; name: string }[];
  refreshing: boolean;
  onRefresh: () => void;
  /** 引いて読み直したときの失敗（前の中身は出したまま、上に知らせる） */
  failure: LoadFailure | null;
  onRetry: () => void;
}) {
  const { session } = useSession();
  const withSession = useWithSession();
  const { busy, run, guard } = useWrite();
  const [initial] = useState<DayDraft>(() => ({ ...form.draft, lines: form.draft.lines.length > 0 ? form.draft.lines : [{ ...EMPTY_LINE }] }));
  const [d, setD] = useState<DayDraft>(initial);
  const { leave } = useUnsavedGuard(JSON.stringify(d) !== JSON.stringify(initial));
  // 工数の行ごとの番号（newLineId）。d.lines と同じ順・同じ数で、横に並べて持つ（下書きの形は変えない）
  const [lineIds, setLineIds] = useState<number[]>(() => initial.lines.map(() => newLineId()));
  const ro = form.readOnly;
  const set = (patch: Partial<DayDraft>) => setD((x) => ({ ...x, ...patch }));
  const fullDay = d.leave1 !== '' && !d.leave1TimeUnit;
  const work = draftWorkMinutes(d);
  const lineTotal = d.lines.reduce((s, l) => s + l.minutes, 0);
  const shownBreaks = Math.min(4, d.breaks.filter((b) => b.from || b.to).length + 1);

  const leaveOptions = [{ value: 'なし', label: 'なし' }, ...form.choices.leave1.map((l) => ({ value: l.name, label: l.name, detail: l.timeUnit ? '時間休' : '1日' }))];
  const leave2Options = [{ value: 'なし', label: 'なし' }, ...form.choices.leave2.map((l) => ({ value: l.name, label: l.name }))];
  const contentOptions = contents.map((x) => ({ value: x.id, label: x.name, detail: [x.major, x.mid].filter(Boolean).join(' / ') }));

  const pickLeave1 = (name: string) => {
    if (name === 'なし') return set({ leave1: '', leave1TimeUnit: false, leave1Span: { from: 0, to: 0 }, leave2: '', leave2Span: { from: 0, to: 0 } });
    const choice = form.choices.leave1.find((l) => l.name === name);
    const span = form.choices.timeLeaves.find((t) => t.name === name)?.span ?? { from: 0, to: 0 };
    set({ leave1: name, leave1TimeUnit: Boolean(choice?.timeUnit), leave1Span: choice?.timeUnit ? span : { from: 0, to: 0 } });
  };
  const pickLeave2 = (name: string) => {
    if (name === 'なし') return set({ leave2: '', leave2Span: { from: 0, to: 0 } });
    // 同じ種類の時間休が 2 つあれば、2 つ目の時刻を入れておく
    const spans = form.choices.timeLeaves.filter((t) => t.name === name);
    set({ leave2: name, leave2Span: spans[name === d.leave1 ? 1 : 0]?.span ?? { from: 0, to: 0 } });
  };

  const setLine = (i: number, patch: Partial<ProjectLine>) => setD((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const removeLine = (i: number) => {
    setD((x) => ({ ...x, lines: x.lines.length > 1 ? x.lines.filter((_, j) => j !== i) : [{ ...EMPTY_LINE }] }));
    setLineIds((ids) => (ids.length > 1 ? ids.filter((_, j) => j !== i) : [newLineId()]));
  };
  const addLine = () => {
    set({ lines: [...d.lines, { ...EMPTY_LINE }] });
    setLineIds((ids) => [...ids, newLineId()]);
  };
  const pickProject = (i: number, p: Project) => {
    const fixed = fixedContentOf(p.no);
    setLine(i, { projectNo: p.no, projectName: p.name, ...(fixed ? { contentId: fixed.id, contentName: fixed.name } : {}) });
  };
  const search = useCallback(
    async (text: string, signal: AbortSignal): Promise<Found<Project>[]> => {
      const q = text.trim();
      // Prj-No. をそのまま打ったら、その番号を探す（ページの cmnTxtProj）
      if (/^\d+$/.test(q)) {
        const hit = await withSession(() => findProject(session!, q, form.date));
        if (hit) return [{ key: hit.no, label: `${hit.no} ${hit.name}`, detail: hit.customer, value: hit }];
      }
      const list = await withSession(() => searchProjects(session!, q, form.date, { signal }));
      return list.slice(0, 100).map((p) => ({ key: p.no, label: `${p.no} ${p.name}`, detail: [p.customer, p.team].filter(Boolean).join(' / '), value: p }));
    },
    [withSession, session, form.date],
  );

  const save = async () => {
    const draft: DayDraft = { ...d, breaks: packBreaks(d.breaks), lines: d.lines.filter((l) => l.projectNo || l.minutes) };
    const errors = validateDay(draft);
    if (errors.length > 0) return notify('入力項目エラー', errors.join('\n'));
    if (!fullDay && draft.breaks.every((b) => !b.from) && work > 360) {
      if (!(await confirm('確認', '休憩時間が入力されていません。このまま登録しますか？', '登録する'))) return;
    }
    const ok = await run('勤怠実績登録', () => saveDay(session!, form, draft));
    if (!ok) return;
    await notify('勤怠実績登録', '登録しました');
    leave();
  };

  const remove = async () => {
    if (!(await confirm('勤怠実績登録', `${dateLabel(form.date)} の登録を削除します。よろしいですか？`, '削除', true))) return;
    const ok = await run('勤怠実績登録', () => deleteDay(session!, form));
    if (!ok) return;
    await notify('勤怠実績登録', '削除しました');
    leave();
  };

  const copy = async () => {
    if (!form.copyFrom) return;
    const from = form.copyFrom;
    await run('別の日から写す', async () => {
      const next = await loadCopy(session!, form.person.empNo, from, form.date, d);
      const lines = next.lines.length > 0 ? next.lines : [{ ...EMPTY_LINE }];
      setD({ ...next, lines });
      setLineIds(lines.map(() => newLineId()));
    });
  };

  const footer = ro ? null : (
    <View style={styles.footer}>
      {form.exists ? <Button title="削除" kind="destructive" onPress={guard(remove)} disabled={busy} /> : null}
      <View style={styles.grow}>
        <Button title="登録する" onPress={guard(save)} busy={busy} />
      </View>
    </View>
  );

  return (
    <Screen refreshing={refreshing} onRefresh={onRefresh} footer={footer}>
      <Loaded data={form} failure={failure} loading={false} onRetry={onRetry}>
        {() => null}
      </Loaded>
      <Section title={dateLabel(form.date)}>
        <Row first label="勤務体系" value={form.workType} />
        {form.lateLabels.map((l) => (
          <Row key={l} label={l} />
        ))}
        <Row label="勤務時間" value={hm(work) || '0:00'} />
      </Section>
      {ro ? <Note text={form.readOnlyReason} /> : null}

      <Section title="休暇">
        <SelectField first label="休暇1" value={d.leave1 || 'なし'} options={leaveOptions} onChange={pickLeave1} disabled={ro} />
        {d.leave1TimeUnit ? (
          <>
            <TimeField label="休暇1 開始" value={timeText(d.leave1Span.from)} onChange={(t) => set({ leave1Span: { ...d.leave1Span, from: minutesOf(t) } })} disabled={ro} />
            <TimeField label="休暇1 終了" startAt={endStart(d.leave1Span.from)} value={timeText(d.leave1Span.to)} onChange={(t) => set({ leave1Span: { ...d.leave1Span, to: minutesOf(t) } })} disabled={ro} />
            {form.choices.leave2.length > 0 ? <SelectField label="休暇2" value={d.leave2 || 'なし'} options={leave2Options} onChange={pickLeave2} disabled={ro} /> : null}
            {d.leave2 ? (
              <>
                <TimeField label="休暇2 開始" value={timeText(d.leave2Span.from)} onChange={(t) => set({ leave2Span: { ...d.leave2Span, from: minutesOf(t) } })} disabled={ro} />
                <TimeField label="休暇2 終了" startAt={endStart(d.leave2Span.from)} value={timeText(d.leave2Span.to)} onChange={(t) => set({ leave2Span: { ...d.leave2Span, to: minutesOf(t) } })} disabled={ro} />
              </>
            ) : null}
          </>
        ) : null}
      </Section>
      {form.choices.leave1.length <= 1 ? <Note text="休暇は、申請した日に選べます（欠勤のほか）。" /> : null}

      {fullDay ? (
        <Note text={`${d.leave1}の日は、出勤・退勤・休憩・工数を空にして登録します。`} />
      ) : (
        <>
          <Section title="出勤・退勤">
            <TimeField first label="出勤" value={timeText(d.start)} onChange={(t) => set({ start: minutesOf(t) })} disabled={ro} />
            <TimeField label="退勤" startAt={nowMinutes()} value={timeText(d.end)} onChange={(t) => set({ end: minutesOf(t) })} disabled={ro} />
          </Section>

          <Section title="休憩">
            {d.breaks.slice(0, shownBreaks).map((b, i) => (
              <View key={i}>
                <TimeField
                  first={i === 0}
                  label={`休憩${i + 1} 開始`}
                  startAt={12 * 60}
                  value={timeText(b.from)}
                  onChange={(t) => set({ breaks: d.breaks.map((x, j) => (j === i ? { ...x, from: minutesOf(t) } : x)) })}
                  disabled={ro}
                />
                <TimeField label={`休憩${i + 1} 終了`} startAt={endStart(b.from)} value={timeText(b.to)} onChange={(t) => set({ breaks: d.breaks.map((x, j) => (j === i ? { ...x, to: minutesOf(t) } : x)) })} disabled={ro} />
              </View>
            ))}
          </Section>

          {d.lines.map((l, i) => (
            <Section key={lineIds[i] ?? `n${i}`} title={`工数 ${i + 1}`} style={styles.lineSection}>
              <SearchField
                first
                label="プロジェクト"
                value={l.projectNo ? `${l.projectNo} ${l.projectName}` : ''}
                search={search}
                onPick={(p) => pickProject(i, p)}
                hint="Prj-No. か名前"
                disabled={ro}
              />
              <SelectField
                label="作業内訳"
                value={l.contentId}
                options={contentOptions}
                onChange={(id) => setLine(i, { contentId: id, contentName: contents.find((x) => x.id === id)?.name ?? '' })}
                disabled={ro || Boolean(fixedContentOf(l.projectNo))}
              />
              <TimeField label="時間" duration startAt={Math.max(0, work - (lineTotal - l.minutes))} value={timeText(l.minutes)} onChange={(t) => setLine(i, { minutes: minutesOf(t) })} disabled={ro} />
              <SwitchRow label="テレワーク" value={l.telework} onValueChange={(v) => setLine(i, { telework: v })} disabled={ro} spoken={`工数 ${i + 1} テレワーク`} />
              <Field label="メモ" value={l.remark} onChangeText={(t) => setLine(i, { remark: t })} editable={!ro} maxLength={100} placeholder={ro ? '' : '任意'} />
              {!ro && (d.lines.length > 1 || l.projectNo) ? <Button title="この行を消す" kind="destructive" onPress={() => removeLine(i)} /> : null}
            </Section>
          ))}
          {!ro && d.lines.length < MAX_LINES ? <Button title="工数の行を足す" kind="secondary" onPress={addLine} /> : null}
          <Note text={`工数の合計 ${hm(lineTotal) || '0:00'} ／ 勤務時間 ${hm(work) || '0:00'}${lineTotal !== work ? '（合わせてください）' : ''}`} />
        </>
      )}

      <Section title="備考">
        <TextArea label="備考" value={d.remarks} onChangeText={(t) => set({ remarks: t })} editable={!ro} placeholder="任意" />
      </Section>

      {!ro && form.copyFrom ? <Button title={`${dateLabel(form.copyFrom)} から写す`} kind="secondary" onPress={guard(copy)} disabled={busy} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  grow: { flex: 1 },
  lineSection: { gap: 6 },
});

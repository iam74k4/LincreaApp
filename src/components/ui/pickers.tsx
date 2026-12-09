// 選ぶ部品: 日付（月のカレンダー）・選択肢の一覧・時刻（HH:MM）・文字で探して選ぶ一覧。依存を足さずに、RN の部品だけで作る。
// 日付は 'YYYY-MM-DD'、時刻は 'HH:MM' の文字でやりとりする（空は ''）。
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Icon } from '../../platform/icons';
import { MODAL_REPORTS_DISMISS } from '../../platform/modal';
import { sizes, useColors } from '../../core/theme';

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** 'YYYY-MM-DD' を「2026/12/09(水)」にする */
export function dateLabel(date: string): string {
  if (!date) return '';
  const [y, m, d] = date.split('-').map(Number);
  const w = new Date(y, m - 1, d).getDay();
  return `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}(${WEEK[w]})`;
}

function iso(y: number, m0: number, d: number): string {
  const dt = new Date(y, m0, d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

/** 見出しと、押すとシートを開く欄（カードの1行） */
export function PickerRow({ label, value, placeholder, onPress, first, disabled }: { label: string; value: string; placeholder: string; onPress: () => void; first?: boolean; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label}、${value || placeholder}`}
      style={({ pressed }) => [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator }, pressed && { backgroundColor: c.pressed }]}
    >
      <Text style={[styles.label, { color: c.text }]}>{label}</Text>
      <Text style={[styles.value, { color: value ? c.text : c.textSecondary }]} numberOfLines={1}>
        {value || placeholder}
      </Text>
      {!disabled ? <Icon name="chevron-down" size={13} weight="semibold" tintColor={c.textSecondary} /> : null}
    </Pressable>
  );
}

export function Sheet({
  visible,
  title,
  onClose,
  onClosed,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** 閉じ終えた（確かめ〔Alert〕を出してよい。src/platform/modal.ts） */
  onClosed?: () => void;
  children: ReactNode;
}) {
  const c = useColors();
  const closedRef = useRef(onClosed);
  useEffect(() => {
    closedRef.current = onClosed;
  }, [onClosed]);
  const wasVisible = useRef(visible);
  // 閉じ終えた知らせが届かない端末では、隠したときに知らせる
  useEffect(() => {
    if (wasVisible.current && !visible && !MODAL_REPORTS_DISMISS) closedRef.current?.();
    wasVisible.current = visible;
  }, [visible]);
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      onDismiss={MODAL_REPORTS_DISMISS ? () => closedRef.current?.() : undefined}
    >
      <View style={[styles.sheet, { backgroundColor: c.background }]}>
        <View style={styles.sheetHead}>
          <Text style={[styles.sheetTitle, { color: c.text }]} accessibilityRole="header">
            {title}
          </Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="閉じる" hitSlop={12}>
            <Icon name="close" size={17} weight="semibold" tintColor={c.text} />
          </Pressable>
        </View>
        {children}
      </View>
    </Modal>
  );
}

/** 日付の欄。押すと月のカレンダーが開く */
export function DateField({
  label,
  value,
  onChange,
  first,
  min,
  max,
  allowClear,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (date: string) => void;
  first?: boolean;
  min?: string;
  max?: string;
  allowClear?: boolean;
  disabled?: boolean;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PickerRow label={label} value={dateLabel(value)} placeholder="選ぶ" onPress={() => setOpen(true)} first={first} disabled={disabled} />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        <Calendar
          value={value}
          min={min}
          max={max}
          onPick={(d) => {
            onChange(d);
            setOpen(false);
          }}
        />
        {allowClear && value ? (
          <Pressable
            onPress={() => {
              onChange('');
              setOpen(false);
            }}
            accessibilityRole="button"
            style={styles.clear}
          >
            <Text style={[styles.clearText, { color: c.danger }]}>日付を消す</Text>
          </Pressable>
        ) : null}
      </Sheet>
    </>
  );
}

/** 月のカレンダー（前の月・次の月へ送れる） */
export function Calendar({ value, onPick, min, max }: { value: string; onPick: (date: string) => void; min?: string; max?: string }) {
  const c = useColors();
  const start = value || iso(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const [year, setYear] = useState(Number(start.slice(0, 4)));
  const [month0, setMonth0] = useState(Number(start.slice(5, 7)) - 1);
  const today = iso(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const cells = useMemo(() => {
    const first = new Date(year, month0, 1).getDay();
    const days = new Date(year, month0 + 1, 0).getDate();
    const list: (string | null)[] = Array.from({ length: first }, () => null);
    for (let d = 1; d <= days; d++) list.push(iso(year, month0, d));
    while (list.length % 7) list.push(null);
    return list;
  }, [year, month0]);
  const move = (delta: number) => {
    const d = new Date(year, month0 + delta, 1);
    setYear(d.getFullYear());
    setMonth0(d.getMonth());
  };
  return (
    <View style={styles.calendar}>
      <View style={styles.calHead}>
        <Pressable onPress={() => move(-1)} accessibilityRole="button" accessibilityLabel="前の月" hitSlop={12}>
          <Icon name="back" size={18} weight="semibold" tintColor={c.accent} />
        </Pressable>
        <Text style={[styles.calTitle, { color: c.text }]}>{`${year}年${month0 + 1}月`}</Text>
        <Pressable onPress={() => move(1)} accessibilityRole="button" accessibilityLabel="次の月" hitSlop={12}>
          <Icon name="chevron-forward" size={18} weight="semibold" tintColor={c.accent} />
        </Pressable>
      </View>
      <View style={styles.week}>
        {WEEK.map((w, i) => (
          <Text key={w} style={[styles.weekDay, { color: i === 0 ? c.danger : c.textSecondary }]}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {cells.map((d, i) => {
          if (!d) return <View key={`e${i}`} style={styles.cell} />;
          const out = (min && d < min) || (max && d > max);
          const selected = d === value;
          return (
            <Pressable
              key={d}
              onPress={() => onPick(d)}
              disabled={Boolean(out)}
              accessibilityRole="button"
              accessibilityLabel={dateLabel(d)}
              accessibilityState={{ selected, disabled: Boolean(out) }}
              style={styles.cell}
            >
              <View style={[styles.day, selected && { backgroundColor: c.accent }, !selected && d === today && { borderWidth: 1, borderColor: c.accent }]}>
                <Text style={[styles.dayText, { color: selected ? c.onAccent : out ? c.separator : i % 7 === 0 ? c.danger : c.text }]}>{Number(d.slice(8))}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export type Option<V extends string> = { value: V; label: string; detail?: string };

/** 選択肢の欄。押すと一覧が開く */
export function SelectField<V extends string>({
  label,
  value,
  options,
  onChange,
  first,
  placeholder = '選ぶ',
  disabled,
}: {
  label: string;
  value: V | '';
  options: readonly Option<V>[];
  onChange: (value: V) => void;
  first?: boolean;
  placeholder?: string;
  disabled?: boolean;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <>
      <PickerRow label={label} value={current?.label ?? ''} placeholder={placeholder} onPress={() => setOpen(true)} first={first} disabled={disabled} />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        <ScrollView contentContainerStyle={styles.options}>
          <View style={[styles.card, { backgroundColor: c.card }]}>
            {options.map((o, i) => (
              <Pressable
                key={o.value}
                onPress={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: o.value === value }}
                accessibilityLabel={[o.label, o.detail].filter(Boolean).join('、')}
                style={({ pressed }) => [styles.option, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator }, pressed && { backgroundColor: c.pressed }]}
              >
                <View style={styles.optionText}>
                  <Text style={[styles.optionLabel, { color: c.text }]}>{o.label}</Text>
                  {o.detail ? <Text style={[styles.optionDetail, { color: c.textSecondary }]}>{o.detail}</Text> : null}
                </View>
                {o.value === value ? <Icon name="check" size={16} weight="semibold" tintColor={c.accent} /> : null}
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </Sheet>
    </>
  );
}

/** 探して選ぶ一覧の1件 */
export type Found<T> = { key: string; label: string; detail?: string; value: T };

/**
 * 文字で探して選ぶ欄（プロジェクト・承認者など）。押すとシートが開き、打った文字で search を呼ぶ（空の文字でも呼ぶ）。
 * search の失敗は、シートの中に文を出す
 */
export function SearchField<T>({
  label,
  value,
  search,
  onPick,
  first,
  placeholder = '選ぶ',
  hint = '名前で探す',
  disabled,
}: {
  label: string;
  value: string;
  search: (text: string, signal: AbortSignal) => Promise<Found<T>[]>;
  onPick: (value: T) => void;
  first?: boolean;
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<{ items: Found<T>[]; error: string; loading: boolean }>({ items: [], error: '', loading: false });
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState((s) => ({ ...s, loading: true, error: '' }));
      search(text, controller.signal).then(
        (items) => !controller.signal.aborted && setState({ items, error: '', loading: false }),
        (e: unknown) => !controller.signal.aborted && setState({ items: [], error: e instanceof Error ? e.message : String(e), loading: false }),
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, text, search]);
  return (
    <>
      <PickerRow label={label} value={value} placeholder={placeholder} onPress={() => setOpen(true)} first={first} disabled={disabled} />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        <View style={styles.searchBox}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={hint}
            placeholderTextColor={c.textSecondary}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
            returnKeyType="search"
            accessibilityLabel={hint}
            style={[styles.searchInput, { backgroundColor: c.card, color: c.text }]}
          />
        </View>
        <ScrollView contentContainerStyle={styles.options} keyboardShouldPersistTaps="handled">
          {state.loading ? <ActivityIndicator style={styles.searchSpinner} /> : null}
          {state.error ? <Text style={[styles.searchNote, { color: c.danger }]}>{state.error}</Text> : null}
          {!state.loading && !state.error && state.items.length === 0 ? <Text style={[styles.searchNote, { color: c.textSecondary }]}>見つかりません</Text> : null}
          {state.items.length > 0 ? (
            <View style={[styles.card, { backgroundColor: c.card }]}>
              {state.items.map((o, i) => (
                <Pressable
                  key={o.key}
                  onPress={() => {
                    onPick(o.value);
                    setOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={[o.label, o.detail].filter(Boolean).join('、')}
                  style={({ pressed }) => [styles.option, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator }, pressed && { backgroundColor: c.pressed }]}
                >
                  <View style={styles.optionText}>
                    <Text style={[styles.optionLabel, { color: c.text }]}>{o.label}</Text>
                    {o.detail ? <Text style={[styles.optionDetail, { color: c.textSecondary }]}>{o.detail}</Text> : null}
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </Sheet>
    </>
  );
}

/** 'HH:MM' に直す。「930」「0930」「9:30」「9」を読む。読めなければ null（空は ''） */
export function normalizeTime(text: string): string | null {
  const t = text.trim().replace(/[：]/g, ':').replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  if (!t) return '';
  let h: number;
  let m: number;
  const colon = t.match(/^(\d{1,2}):(\d{1,2})$/);
  if (colon) {
    h = Number(colon[1]);
    m = Number(colon[2]);
  } else if (/^\d{1,4}$/.test(t)) {
    if (t.length <= 2) {
      h = Number(t);
      m = 0;
    } else {
      h = Number(t.slice(0, t.length - 2));
      m = Number(t.slice(-2));
    }
  } else return null;
  // 日をまたぐ勤務（翌日の 1 時を 25:00 と書く）のため、時は 47 まで
  if (h > 47 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * 時刻の欄。打つたびに、読める時刻なら渡す（打ち終える前に「登録」を押しても、打った値で保存する）。
 * 打ち終えたら 'HH:MM' に直す（読めなければ前の値に戻す）
 */
export function TimeField({ label, value, onChange, first, disabled }: { label: string; value: string; onChange: (time: string) => void; first?: boolean; disabled?: boolean }) {
  const c = useColors();
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  // 打っている途中で渡した値（戻ってきても、打っている字を書き換えない）
  const [typed, setTyped] = useState<string | null>(null);
  if (shown !== value) {
    setShown(value);
    if (value !== typed) setText(value);
  }
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator }]}>
      <Text style={[styles.label, { color: c.text }]}>{label}</Text>
      <TextInput
        value={text}
        editable={!disabled}
        onChangeText={(next) => {
          setText(next);
          const t = normalizeTime(next);
          if (t !== null && t !== value) {
            setTyped(t);
            onChange(t);
          }
        }}
        onEndEditing={() => {
          setTyped(null);
          const t = normalizeTime(text);
          if (t === null) setText(value);
          else {
            setText(t);
            if (t !== value) onChange(t);
          }
        }}
        placeholder="--:--"
        placeholderTextColor={c.textSecondary}
        keyboardType="numbers-and-punctuation"
        returnKeyType="done"
        accessibilityLabel={label}
        style={[styles.value, styles.timeInput, { color: c.text }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 50, paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { fontSize: 17, width: 110 },
  value: { flex: 1, fontSize: 17, textAlign: 'right' },
  timeInput: { paddingVertical: 4 },
  sheet: { flex: 1 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20 },
  sheetTitle: { fontSize: 20, fontWeight: '700' },
  calendar: { paddingHorizontal: 12 },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  calTitle: { fontSize: 18, fontWeight: '600' },
  week: { flexDirection: 'row', marginTop: 8 },
  weekDay: { flex: 1, textAlign: 'center', fontSize: 13, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  day: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 17 },
  clear: { alignItems: 'center', padding: 20 },
  clearText: { fontSize: 17, fontWeight: '600' },
  options: { padding: 16, paddingBottom: 40 },
  card: { borderRadius: sizes.cardRadius, overflow: 'hidden' },
  option: { minHeight: 50, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { fontSize: 17 },
  optionDetail: { fontSize: 13 },
  searchBox: { paddingHorizontal: 16, paddingBottom: 4 },
  searchInput: { fontSize: 17, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  searchSpinner: { marginVertical: 16 },
  searchNote: { fontSize: 15, textAlign: 'center', paddingVertical: 16 },
});

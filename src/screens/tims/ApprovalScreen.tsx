// 承認待ち（ページの frmApply の承認待ちタブ）: あなたが承認する申請と勤務表。選んでまとめて承認できる（一括却下は作らない。却下は 1 件ずつ理由を書く）。
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { bulkApprove, loadPending } from '../../approval/approvalSource';
import { loadTimsMe } from '../../attendance/timsSource';
import { Button, Empty, Field, Loaded, Note, Screen, Section } from '../../components/ui/kit';
import { useReloadOnFocus, useServerData } from '../../components/ui/useServerData';
import { confirm, notify, useWrite } from '../../components/ui/useWrite';
import { todayString } from '../../core/clock';
import { useColors } from '../../core/theme';
import type { PendingItem } from '../../models/attendance';
import { Icon } from '../../platform/icons';
import { useSession } from '../../session/SessionContext';
import { ApplyList } from './ApplyScreens';

const keyOf = (it: PendingItem) => `${it.isMonth ? 'm' : 'a'}${it.applyNo}`;

export function ApprovalScreen() {
  const c = useColors();
  const { session } = useSession();
  const today = todayString();
  const [withApproved, setWithApproved] = useState(false);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const { busy, run, guard } = useWrite();
  const state = useServerData(
    async (signal) => {
      const me = await loadTimsMe(session!, today, { signal });
      return { me, items: await loadPending(session!, me, withApproved, query, { signal }) };
    },
    [session, today, withApproved, query],
  );
  useReloadOnFocus(state.reload);
  // 選んだもののうち、いま一覧に出ているもの（検索や読み直しで消えたものは数えない）
  const visibleSelected = state.data ? state.data.items.filter((it) => selected.has(keyOf(it))).length : 0;

  const approveSelected = async (items: readonly PendingItem[]) => {
    const picked = items.filter((it) => selected.has(keyOf(it)));
    if (picked.length === 0) return notify('一括承認', '申請を選択してください');
    if (!(await confirm('一括承認', `${picked.length}件の申請書を一括承認します。よろしいですか？`, '承認'))) return;
    let result: { approved: number; unsentMails: number } | null = null;
    const ok = await run('一括承認', async () => {
      result = await bulkApprove(session!, picked, state.data!.me);
    });
    if (!ok || !result) return;
    const r: { approved: number; unsentMails: number } = result;
    setSelected(new Set());
    await notify('一括承認', r.unsentMails > 0 ? `承認しました。ただし、${r.unsentMails}通のメールを送れませんでした。` : '承認しました');
    state.reload();
  };

  return (
    <Screen
      refreshing={state.refreshing}
      onRefresh={state.refresh}
      footer={
        !withApproved && visibleSelected > 0 && state.data ? <Button title={`選んだ ${visibleSelected} 件を承認する`} onPress={guard(() => approveSelected(state.data!.items))} busy={busy} /> : null
      }
    >
      <Section>
        <Field first label="探す" value={text} onChangeText={setText} onSubmitEditing={() => setQuery(text)} onEndEditing={() => setQuery(text)} placeholder="タイトル名" returnKeyType="search" maxLength={20} />
        <View style={[styles.switchRow, { borderTopColor: c.separator }]}>
          <Text style={[styles.switchLabel, { color: c.text }]}>承認済も含める</Text>
          <Switch
            value={withApproved}
            onValueChange={(v) => {
              setWithApproved(v);
              setSelected(new Set());
            }}
            trackColor={{ false: c.switchOff, true: undefined }}
            accessibilityLabel="承認済も含める"
          />
        </View>
      </Section>
      <Note text="あなたが承認すべき申請の一覧です。左の丸を押して選ぶと、まとめて承認できます。" />
      <Loaded data={state.data} failure={state.failure} loading={state.loading} onRetry={state.reload}>
        {({ items }) =>
          items.length === 0 ? (
            <Empty text="承認待ちの申請はありません" />
          ) : (
            <ApplyList
              items={items}
              accessory={(it) =>
                !withApproved && it.status === '申請中' ? (
                  <Pressable
                    onPress={() =>
                      setSelected((s) => {
                        const next = new Set(s);
                        if (next.has(keyOf(it))) next.delete(keyOf(it));
                        else next.add(keyOf(it));
                        return next;
                      })
                    }
                    hitSlop={10}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected.has(keyOf(it)) }}
                    accessibilityLabel={`${it.title}を選ぶ`}
                  >
                    {selected.has(keyOf(it)) ? (
                      <Icon name="check" size={18} weight="semibold" tintColor={c.accent} />
                    ) : (
                      <View style={[styles.circle, { borderColor: c.textSecondary }]} />
                    )}
                  </Pressable>
                ) : undefined
              }
            />
          )
        }
      </Loaded>
    </Screen>
  );
}

const styles = StyleSheet.create({
  switchRow: { minHeight: 50, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth },
  switchLabel: { fontSize: 17 },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5 },
});

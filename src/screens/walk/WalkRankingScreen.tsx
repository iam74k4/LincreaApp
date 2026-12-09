// Walk the Talk のランキング: 個人と団体。名前で絞れる（順位は全員で付けたまま）。更新日は、ポイントの表の更新日。
// 並びと順位はページと同じ SQL で読む（src/server/ezcraft/walk.ts）。
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Empty, Field, Loaded, Note, Row, Screen, Section, Segmented } from '../../components/ui/kit';
import { useServerData } from '../../components/ui/useServerData';
import { useColors } from '../../core/theme';
import { useSession } from '../../session/SessionContext';
import { comma, updatedLabel } from '../../walk/walkRules';
import { loadPersonRanking, loadRankingUpdated, loadTeamRanking } from '../../walk/walkSource';

type Tab = 'person' | 'team';
const TABS = [
  { key: 'person', label: '個人' },
  { key: 'team', label: '団体' },
] as const;

export function WalkRankingScreen() {
  const { session } = useSession();
  const [tab, setTab] = useState<Tab>('person');
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  // 打ち終わるまで少し待ってから読む
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 400);
    return () => clearTimeout(t);
  }, [text]);

  const updated = useServerData((signal) => loadRankingUpdated(session!, { signal }).then((date) => ({ date })), [session]);
  const list = useServerData(
    async (signal) =>
      tab === 'person'
        ? { tab, rows: (await loadPersonRanking(session!, query, { signal })).map((r) => ({ key: `${r.rank}-${r.name}`, rank: r.rank, label: r.name, value: `${comma(Math.ceil(r.point))}pt`, detail: [`${comma(r.totalSteps)}歩`, r.base, r.team].filter(Boolean).join('・') })) }
        : { tab, rows: (await loadTeamRanking(session!, query, { signal })).map((r) => ({ key: `${r.rank}-${r.team}`, rank: r.rank, label: r.team, value: `平均 ${comma(Math.ceil(r.averagePoint))}pt`, detail: `合計 ${comma(r.totalSteps)}歩` })) },
    [session, tab, query],
  );

  return (
    <Screen refreshing={list.refreshing} onRefresh={() => (updated.refresh(), list.refresh())}>
      <Segmented items={TABS} value={tab} onChange={(k) => (setTab(k), setText(''), setQuery(''))} />
      <Section>
        <Field first label={tab === 'person' ? '氏名' : '団体名'} value={text} onChangeText={setText} placeholder="絞り込む" maxLength={20} returnKeyType="search" clearButtonMode="while-editing" />
      </Section>
      {updated.data?.date ? <Note text={`${updatedLabel(updated.data.date)}（毎週金曜日 9:00 更新）`} /> : null}
      <Loaded data={list.data} failure={list.failure} loading={list.loading} onRetry={list.reload}>
        {({ rows }) =>
          rows.length === 0 ? (
            <Empty text={query ? '当てはまる人・団体はありません。' : 'まだランキングはありません。'} />
          ) : (
            <Section>
              {rows.map((r, i) => (
                <Row key={r.key} first={i === 0} label={r.label} value={r.value} detail={r.detail} spoken={`${r.rank}位、${r.label}、${r.value}、${r.detail}`} accessory={<RankMark rank={r.rank} />} />
              ))}
            </Section>
          )
        }
      </Loaded>
    </Screen>
  );
}

/** 順位のしるし（1〜3 位は金・銀・銅） */
function RankMark({ rank }: { rank: number }) {
  const c = useColors();
  const medal = rank === 1 ? '#FFD700' : rank === 2 ? '#C0C0C0' : rank === 3 ? '#C89B72' : null;
  return (
    <View style={[styles.mark, { backgroundColor: medal ?? c.pressed }]}>
      <Text style={[styles.markText, { color: medal ? '#000' : c.text }]}>{rank}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { minWidth: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  markText: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
});

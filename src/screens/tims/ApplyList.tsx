// 申請の一覧（自分の申請・承認待ち）と、申請の状態のしるしの色（勤務表・申請の画面で使う）。
// 一覧は CardList（見えている行だけを描く）。行は React.memo で、選んだ行だけを描き直す。
import { router } from 'expo-router';
import { memo, useCallback, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge, CardList, Row } from '../../components/ui/kit';
import { useColors } from '../../core/theme';
import type { PendingItem } from '../../models/attendance';
import { Icon } from '../../platform/icons';

export function statusTone(status: string): 'ok' | 'wait' | 'stop' | 'plain' {
  if (status === '承認済') return 'ok';
  if (status === '申請中') return 'wait';
  if (status === '却下' || status === '取消') return 'stop';
  return 'plain';
}

/** 一覧の中で申請を見分ける鍵（勤務表と申請は番号の数え方が別） */
export const applyKey = (it: PendingItem) => `${it.isMonth ? 'm' : 'a'}${it.applyNo}`;

/** 勤務表の申請は、その月の勤務表を開く */
function openApply(it: PendingItem) {
  if (it.isMonth) router.push({ pathname: '/tims/member', params: { month: it.target.replace('/', '-'), emp: it.empNo, applyNo: String(it.applyNo) } });
  else router.push({ pathname: '/tims/apply/[no]', params: { no: String(it.applyNo) } });
}

/** 選んでまとめて承認するとき（承認待ち）。canSelect が true の行に、左の丸を出す */
export type ApplySelection = {
  canSelect: (item: PendingItem) => boolean;
  selected: ReadonlySet<string>;
  onToggle: (key: string) => void;
};

/** 申請の一覧。mine のときは自分の申請なので、申請者の名前を出さない。header は一覧の上に出すもの（絞り込み・読み込みの知らせ） */
export function ApplyList({
  items,
  header,
  mine = false,
  selection,
  refreshing,
  onRefresh,
  footer,
}: {
  items: readonly PendingItem[];
  header: ReactNode;
  mine?: boolean;
  selection?: ApplySelection;
  refreshing?: boolean;
  onRefresh?: () => void;
  footer?: ReactNode;
}) {
  const renderItem = useCallback(
    (item: PendingItem, first: boolean) => {
      const selectable = Boolean(selection?.canSelect(item));
      return (
        <ApplyRow item={item} first={first} mine={mine} selectable={selectable} selected={selectable && Boolean(selection?.selected.has(applyKey(item)))} onToggle={selection?.onToggle} />
      );
    },
    [selection, mine],
  );
  return <CardList items={items} keyExtractor={applyKey} renderItem={renderItem} header={header} refreshing={refreshing} onRefresh={onRefresh} footer={footer} />;
}

const ApplyRow = memo(function ApplyRow({
  item,
  first,
  mine,
  selectable,
  selected,
  onToggle,
}: {
  item: PendingItem;
  first: boolean;
  mine: boolean;
  selectable: boolean;
  selected: boolean;
  onToggle?: (key: string) => void;
}) {
  const c = useColors();
  return (
    <Row
      first={first}
      label={item.isMonth ? `勤務表 ${item.target}` : `${item.kind} ${item.target}`}
      // 1 行目に誰・いつ（短い印）、2 行目に理由。4 行並べると、どれも同じ灰色で読み分けにくいので
      detail={[[mine ? '' : item.empName, item.time, `申請 ${item.applyDateTime}`].filter(Boolean).join('・'), item.reason].filter(Boolean).join('\n')}
      trailing={<Badge text={item.status} tone={statusTone(item.status)} />}
      accessory={
        selectable ? (
          <Pressable
            onPress={() => onToggle?.(applyKey(item))}
            hitSlop={10}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`${item.title}を選択`}
          >
            {selected ? <Icon name="check" size={18} weight="semibold" tintColor={c.accent} /> : <View style={[styles.circle, { borderColor: c.textSecondary }]} />}
          </Pressable>
        ) : undefined
      }
      tint={c.textSecondary}
      onPress={() => openApply(item)}
    />
  );
});

const styles = StyleSheet.create({
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5 },
});

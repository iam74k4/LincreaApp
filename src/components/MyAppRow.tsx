import { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import type { MyApp } from '../models/myApp';
import { Icon } from '../platform/icons';
import { displayName } from '../myApps/knownApps';
import { sizes, useColors, type Colors } from '../core/theme';
import { AppIcon } from './AppIcon';

/**
 * 一覧の1行。使う人に要るのは「どのアプリか」だけなので、アイコンと名前だけを出す。
 * 説明（一言）は画面には出さず、読み上げのときのヒントにだけ使う。
 * 版・リリース日・稼働中 / 開発中は出さない（作る人向けの情報で、「稼働中」と「開発中」が並ぶと矛盾して見える）。
 * 使えないアプリにだけ「停止中」を出す。名前と一言は、知っているアプリなら短いもの（src/myApps/knownApps.ts）。
 * 一覧は、角の丸い1枚のカードに行を並べる（iOS の設定アプリと同じ）。first・last で、カードの上下の角を丸める。
 */
export function MyAppRow({ app, onPress, first, last }: { app: MyApp; onPress: () => void; first: boolean; last: boolean }) {
  const c = useColors();
  const styles = useMemo(() => createStyles(c), [c]);
  const { name, subtitle: description } = displayName(app);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      // 読み上げは、この名前だけを読む（中の「停止中」は読まない）ので、止まっているアプリはここで伝える
      accessibilityLabel={app.isAvailable ? `${name}を起動` : `${name}、停止中`}
      accessibilityHint={description || undefined}
      style={({ pressed }) => [styles.row, first && styles.first, last && styles.last, pressed && styles.rowPressed]}
    >
      <AppIcon icon={app.icon} appId={app.logicName} />
      {/* 大きい文字の設定では、長い名前（資格取得者の検索）が1行に入らない。切らずに2行まで出す */}
      <Text style={styles.name} numberOfLines={2}>
        {name}
      </Text>
      {!app.isAvailable && <Text style={[styles.tag, styles.stopped]}>停止中</Text>}
      <Icon name="chevron-forward" size={13} weight="semibold" tintColor={c.textSecondary} />
    </Pressable>
  );
}

function createStyles(c: Colors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      minHeight: 52,
      paddingVertical: 10,
      paddingLeft: 16,
      paddingRight: 16,
      marginHorizontal: 16,
      backgroundColor: c.card,
    },
    first: {
      borderTopLeftRadius: sizes.cardRadius,
      borderTopRightRadius: sizes.cardRadius,
    },
    last: {
      borderBottomLeftRadius: sizes.cardRadius,
      borderBottomRightRadius: sizes.cardRadius,
    },
    rowPressed: {
      backgroundColor: c.pressed,
    },
    name: {
      flex: 1,
      fontSize: 17,
      color: c.text,
    },
    tag: {
      fontSize: 11,
      fontWeight: '600',
      borderRadius: 6,
      overflow: 'hidden',
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    stopped: {
      color: c.stopped.text,
      backgroundColor: c.stopped.background,
    },
  });
}

// 読めなかったときに、画面の中身の代わりに出す（「いま使えません」と、読み直すボタン）。
// つながらない（電波・機内モード）か、サーバーで読めなかったか（サーバーの誤り・形が変わった）で、絵と見出しを変える。
// 文は、呼ぶ側が describeError（src/server/http.ts）で作った日本語の文を渡す。
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '../platform/icons';
import { sizes, useColors } from '../core/theme';

type Props = {
  /** offline: つながらない / server: サーバーで読めなかった */
  kind: 'offline' | 'server';
  message: string;
  onRetry: () => void;
  /** 読み直している（ボタンの代わりに回るしるし） */
  retrying?: boolean;
};

export function UnavailableView({ kind, message, onRetry, retrying = false }: Props) {
  const c = useColors();
  return (
    <View style={styles.body} accessibilityRole="summary">
      <Icon name={kind === 'offline' ? 'offline' : 'server-error'} size={40} tintColor={c.textSecondary} />
      <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
        {kind === 'offline' ? 'つながっていません' : 'いま使えません'}
      </Text>
      <Text style={[styles.message, { color: c.textSecondary }]}>{message}</Text>
      {retrying ? (
        <ActivityIndicator style={styles.button} color={c.textSecondary} />
      ) : (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="読み直す"
          style={({ pressed }) => [styles.button, { backgroundColor: c.accent }, pressed && styles.pressed]}
        >
          <Text style={[styles.buttonText, { color: c.onAccent }]}>読み直す</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingVertical: 48,
    gap: 12,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  message: {
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
  },
  button: {
    marginTop: 8,
    minHeight: 44,
    minWidth: 160,
    paddingHorizontal: 24,
    borderRadius: sizes.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 17,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.7,
  },
});

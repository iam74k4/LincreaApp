// 目標への進み具合の棒（0〜100%。100 を越えたら満タンにして、数は越えたまま出す）
import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '../../core/theme';

export function ProgressBar({ percent }: { percent: number }) {
  const c = useColors();
  const width = Math.max(0, Math.min(100, percent));
  return (
    <View style={[styles.row, { borderTopColor: c.separator }]} accessible accessibilityRole="progressbar" accessibilityLabel={`目標の ${percent}%`} accessibilityValue={{ min: 0, max: 100, now: width }}>
      <View style={[styles.track, { backgroundColor: c.pressed }]}>
        <View style={[styles.fill, { width: `${width}%`, backgroundColor: c.accent }]} />
      </View>
      <Text style={[styles.text, { color: c.textSecondary }]}>{percent}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  text: { fontSize: 13, fontVariant: ['tabular-nums'], minWidth: 44, textAlign: 'right' },
});

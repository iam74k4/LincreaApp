// 新しいホームの入口の先（勤怠・申請・明細・健康・その他）。中身は段階 3〜9 で作る（docs/native-architecture.md）。
// いまは、何ができるようになるかだけを出す。ルートは src/app/(app)/native/[section].tsx。
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack } from 'expo-router';

import { sizes, useColors } from '../core/theme';
import { Icon } from '../platform/icons';
import { homeSectionOf } from './homeSections';

export function SectionScreen({ sectionKey }: { sectionKey: string | undefined }) {
  const c = useColors();
  const section = homeSectionOf(sectionKey);
  return (
    // 見出しは透けているので、ホームと同じく ScrollView に見出しの分を空けさせる
    <ScrollView style={{ backgroundColor: c.background }} contentContainerStyle={styles.screen} contentInsetAdjustmentBehavior="automatic">
      <Stack.Screen options={{ title: section?.title ?? '' }} />
      <View style={[styles.card, { backgroundColor: c.card }]}>
        {section && <Icon name={section.icon} size={32} tintColor={c.iconGlyph} />}
        <Text style={[styles.title, { color: c.text }]}>準備中です</Text>
        <Text style={[styles.text, { color: c.textSecondary }]}>{section ? `ここで、${section.summary}を見られるようにします。` : 'この画面はありません。'}</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16 },
  card: { borderRadius: sizes.cardRadius, padding: 24, alignItems: 'center', gap: 10 },
  title: { fontSize: 20, fontWeight: '600' },
  text: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});

// 画面の下に浮かせるタブ（勤怠 TiMS の 勤務表・工数・申請・承認）。RN で描く（OS のタブの部品は使わない）。
// 板は GlassSurface（iOS 26 は Liquid Glass、ほかはカードの色の板）。選んだタブは、薄い差し色の粒で囲み、押すとばねで動く。
// キーボードが出ているあいだは隠す（Android ではキーボードの上に押し上げられて、入力欄に重なる）。
// タブの中の画面は、BottomBarSpace（src/components/ui/kit.tsx）に useTabBarSpace() を渡して、一覧の下をあける。
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface } from '../GlassButton';
import { useColors } from '../../core/theme';
import { Icon, type IconName } from '../../platform/icons';
import { useKeyboardShown } from './useKeyboard';

/** 板の高さ・左右の余白・中の余白 */
const HEIGHT = 62;
const SIDE = 16;
const INSET = 4;
/** ホームバーのない端末で、画面の下からあける高さ */
const MIN_BOTTOM = 12;

export type TabItem<K extends string> = { key: K; label: string; icon: IconName; badge?: number };

/** 板の下の端（画面の下から） */
function useBarBottom(): number {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, MIN_BOTTOM);
}

/** タブが画面の下を覆う高さ（一覧の下をあける高さ。板と、その上の少しの間） */
export function useTabBarSpace(): number {
  return useBarBottom() + HEIGHT + 8;
}

export function TabBar<K extends string>({ items, value, onChange }: { items: readonly TabItem<K>[]; value: K; onChange: (key: K) => void }) {
  const c = useColors();
  const bottom = useBarBottom();
  const keyboard = useKeyboardShown();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, items.findIndex((t) => t.key === value));
  const cell = width > 0 ? (width - INSET * 2) / items.length : 0;
  const [x] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  useEffect(() => {
    if (cell === 0) return;
    const to = INSET + index * cell;
    // 最初の位置は動かさずに置く（開いたときに粒が端から滑ってこないように）
    if (!placed.current) {
      placed.current = true;
      x.setValue(to);
      return;
    }
    Animated.spring(x, { toValue: to, useNativeDriver: true, speed: 18, bounciness: 7 }).start();
  }, [x, index, cell]);
  if (keyboard) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
      <GlassSurface style={styles.bar}>
        <View accessibilityRole="tablist" style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {cell > 0 ? <Animated.View pointerEvents="none" style={[styles.pill, { width: cell, backgroundColor: c.iconTile, transform: [{ translateX: x }] }]} /> : null}
          {items.map((t) => {
            const on = t.key === value;
            const tint = on ? c.accent : c.text;
            return (
              <Pressable
                key={t.key}
                onPress={() => {
                  if (on) return;
                  Haptics.selectionAsync().catch(() => {});
                  onChange(t.key);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={t.badge ? `${t.label}、${t.badge}件` : t.label}
                style={styles.item}
              >
                <View>
                  <Icon name={t.icon} size={22} weight={on ? 'semibold' : 'regular'} tintColor={tint} />
                  {t.badge ? (
                    <View style={[styles.badge, { backgroundColor: c.dangerFill }]}>
                      <Text style={[styles.badgeText, { color: c.onAccent }]} maxFontSizeMultiplier={1.3}>{t.badge > 99 ? '99+' : t.badge}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.label, { color: tint }, on && styles.labelOn]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </GlassSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: SIDE, right: SIDE, alignItems: 'center' },
  bar: { width: '100%', maxWidth: 520, height: HEIGHT, borderRadius: HEIGHT / 2 },
  row: { flex: 1, flexDirection: 'row', paddingHorizontal: INSET },
  pill: { position: 'absolute', left: 0, top: INSET, bottom: INSET, borderRadius: (HEIGHT - INSET * 2) / 2 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, fontWeight: '500' },
  labelOn: { fontWeight: '700' },
  badge: { position: 'absolute', top: -4, left: 14, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 11, fontWeight: '700' },
});

// 主な操作の、丸い（カプセルの）ボタン。iOS 26 では本物の Liquid Glass（差し色を透かしたガラス。押すと光って少しふくらむ）。
// ガラスが使えない端末（iOS 26 より前・Android）や「透明度を下げる」の設定では、差し色で塗ったふつうのボタンにする。
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';

import { sizes, useColors } from '../core/theme';

/**
 * ガラスを使えるか（iOS 26 以上で、その API があるとき。一部の iOS 26 のベータには API がなく、使うと落ちる）。
 * iPhone 以外では、expo-glass-effect がどちらも false を返す（端末を見分けなくてよい）
 */
const GLASS = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** いまガラスを使うか（使える端末で、「透明度を下げる」がオフのとき）。ボタンのほか、下の帯やシートの地も、これで決める */
export function useGlass(): boolean {
  const reduce = useReduceTransparency();
  return GLASS && !reduce;
}

/** 「透明度を下げる」の設定を見る（オンのときはガラスにしない） */
function useReduceTransparency(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then((v) => active && setReduce(v));
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduce);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

type Props = {
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  /** ガラスに透かす色。null は色のないガラス（ガラスでないときは、カードの色で塗る）。省くと差し色 */
  tint?: string | null;
  children: ReactNode;
};

export function GlassButton({ onPress, disabled, accessibilityLabel, busy, style, tint, children }: Props) {
  const c = useColors();
  const glass = useGlass();
  const color = tint === undefined ? c.accent : tint;
  // 押せないガラスは、色を抜いた（透かさない）ガラスにする。全体を薄くすると、後ろの一覧の字が透けて重なる。
  // 字の色は呼ぶ側（kit の Button）で薄くする。書いている最中（busy）は押せないが、色は残して進みを見せる
  const off = !!disabled && !busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      style={style}
    >
      {({ pressed }) =>
        glass ? (
          <GlassView glassEffectStyle="regular" tintColor={off ? undefined : (color ?? undefined)} isInteractive={!disabled} style={styles.body}>
            {children}
          </GlassView>
        ) : (
          <View style={[styles.body, { backgroundColor: color ?? c.card }, (pressed || disabled) && styles.dim]}>{children}</View>
        )
      }
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: {
    height: sizes.control,
    borderRadius: sizes.control / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  dim: {
    opacity: 0.8,
  },
});

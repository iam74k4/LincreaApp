// 保存していない入力があるまま戻ろうとしたら（‹・左の端からのスワイプ・Android の戻る）、捨ててよいか聞く。
// 保存・削除できたあとは leave() で戻る（聞かずに戻る）。
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { router, useNavigation, usePreventRemove } from 'expo-router';

export function useUnsavedGuard(dirty: boolean): { leave: () => void } {
  const navigation = useNavigation();
  const [done, setDone] = useState(false);
  usePreventRemove(dirty && !done, ({ data }) => {
    Alert.alert('入力を捨てて戻りますか？', '保存していない入力は消えます。', [
      { text: '入力を続ける', style: 'cancel' },
      { text: '捨てて戻る', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });
  // 止めが外れてから戻る（同じ描画のうちに戻ると、まだ止められる）
  useEffect(() => {
    if (done) router.back();
  }, [done]);
  return { leave: () => setDone(true) };
}

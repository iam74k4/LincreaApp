// 保存していない入力があるまま戻ろうとしたら（‹・左の端からのスワイプ・Android の戻る）、捨ててよいか聞く。
// 保存・削除できたあとは leave() で戻る（聞かずに戻る）。
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { router, useNavigation, usePreventRemove } from 'expo-router';

export function useUnsavedGuard(dirty: boolean): { leave: () => void } {
  const navigation = useNavigation();
  // 止めを外したあとに行う移動（捨てて戻る・leave）。決まったら、入力が残っていても止めない
  const [exit, setExit] = useState<(() => void) | null>(null);
  usePreventRemove(dirty && exit === null, ({ data }) => {
    Alert.alert('入力を捨てて戻りますか？', '保存していない入力は消えます。', [
      { text: '入力を続ける', style: 'cancel' },
      { text: '捨てて戻る', style: 'destructive', onPress: () => setExit(() => () => navigation.dispatch(data.action)) },
    ]);
  });
  // 止めを外した知らせは、ナビの state として次の描画で届く。この描画の後の仕事が済んでから動く
  // （すぐ動くと、まだ止められて、同じ確かめがまた出る）
  useEffect(() => {
    if (!exit) return;
    const timer = setTimeout(exit, 0);
    return () => clearTimeout(timer);
  }, [exit]);
  return { leave: () => setExit(() => () => router.back()) };
}

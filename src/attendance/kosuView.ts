// 工数の画面の見方（プロジェクトごと・日ごと）を、この端末に覚える（次に開いたときも同じ見方にする。前の版と同じ）
import AsyncStorage from '@react-native-async-storage/async-storage';

export type KosuView = 'project' | 'day';

const KEY = 'tims.kosuView';

export async function loadKosuView(): Promise<KosuView> {
  try {
    return (await AsyncStorage.getItem(KEY)) === 'day' ? 'day' : 'project';
  } catch {
    return 'project';
  }
}

export function saveKosuView(view: KosuView): void {
  AsyncStorage.setItem(KEY, view).catch(() => {});
}

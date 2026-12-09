// 見せたくない画面（給与明細・住民税の通知書・健康診断）が前に出ているあいだ、
// アプリの切り替え画面に中身を写さない（src/platform/privacyScreen.ts）。前から外れたら（ほかの画面を重ねた・戻った）、戻す。
import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';

import { hideFromAppSwitcher } from '../../platform/privacyScreen';

/** この画面が前に出ていたら、切り替え画面に写さない。key は画面の名前 */
export function usePrivacyScreen(key: string): void {
  useFocusEffect(
    useCallback(() => hideFromAppSwitcher(key), [key]),
  );
}

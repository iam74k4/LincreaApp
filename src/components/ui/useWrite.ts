// 書き込み（登録・申請・取消）の流れをそろえる: 確かめる → 書く（ログインが切れていたら入り直して一度だけ）→ 結果を知らせる。
// 書いているあいだは busy。失敗は、その理由を出す（書けたか分からないときは、読み直すよう出す）。
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { describeError, SessionExpiredError } from '../../server/http';
import { useWithSession } from './useServerData';

/** はい・いいえを聞く。はいなら true */
export function confirm(title: string, message: string | undefined, yes = 'はい', destructive = false): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'いいえ', style: 'cancel', onPress: () => resolve(false) },
      { text: yes, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

/** 知らせる（OK だけ）。閉じたら終わる */
export function notify(title: string, message: string): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [{ text: 'OK', onPress: () => resolve() }], { cancelable: true, onDismiss: () => resolve() });
  });
}

export function useWrite() {
  const withSession = useWithSession();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  /** work を書く。できたら true。失敗は title の題で知らせて false */
  const run = useCallback(
    async (title: string, work: () => Promise<void>): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      setBusy(true);
      try {
        await withSession(work);
        return true;
      } catch (e) {
        if (!(e instanceof SessionExpiredError)) await notify(title, describeError(e));
        return false;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [withSession],
  );
  const flowing = useRef(false);
  /**
   * 押し手の流れ（確かめ → 書く → 知らせる）を、終わるまで一度だけにする。
   * run だけでは、確かめのダイアログを出しているあいだの二度押しを止められない（ダイアログが2つ重なり、同じ書き込みが2回になる）
   */
  const guard = useCallback(
    <A extends unknown[]>(flow: (...args: A) => unknown) =>
      async (...args: A): Promise<void> => {
        if (flowing.current || running.current) return;
        flowing.current = true;
        try {
          await flow(...args);
        } finally {
          flowing.current = false;
        }
      },
    [],
  );
  return { busy, run, guard };
}

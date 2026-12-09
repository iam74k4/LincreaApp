// サーバーから読む画面の、読み込み・読み直し・失敗の出し方をそろえる。
//
// ログインが切れていたら、Face ID で入り直して一度だけ読み直す（マイアプリと同じ。src/screens/MyAppsScreen.tsx）。
// 入り直せなければ、その理由を出してログイン画面へ戻す。つながらないときは「つながっていません」を出す（UnavailableView）。
// 書き込み（保存・申請）も withSession で包むと、ログインが切れていたときに入り直してからやり直す。
// 内部の口は、ログインが切れているとき最初の通信で断る（何も書かない）ので、やり直しても2回は書かない。
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { CanceledError, describeError, NetworkError, SessionExpiredError } from '../../server/http';
import { useSession } from '../../session/SessionContext';

export type LoadFailure = { kind: 'offline' | 'server'; message: string };

/** 失敗を、画面に出す種類と文にする */
export function failureOf(e: unknown): LoadFailure {
  return { kind: e instanceof NetworkError ? 'offline' : 'server', message: describeError(e) };
}

/** ログインが切れていたら入り直して、もう一度だけ work をする。入り直せなければ投げる（SessionExpiredError か NetworkError） */
export function useWithSession() {
  const { reauthenticate, signOut } = useSession();
  return useCallback(
    async <T>(work: () => Promise<T>): Promise<T> => {
      try {
        return await work();
      } catch (e) {
        if (!(e instanceof SessionExpiredError)) throw e;
        const again = await reauthenticate();
        if (again.status === 'offline') throw new NetworkError();
        if (again.status === 'failed') {
          Alert.alert('ログインが切れました', again.message);
          signOut();
          throw new SessionExpiredError(again.message);
        }
        return work();
      }
    },
    [reauthenticate, signOut],
  );
}

type State<T> = { data: T | null; failure: LoadFailure | null; loading: boolean; refreshing: boolean };

/**
 * load を呼んで結果を持つ。deps が変わったら（月や絞り込みを変えたら）前の結果を消して読み直す（前の月の数字を、新しい月の見出しの下に出さない）。
 * reload は、前の結果を出したまま読み直す（画面に戻ったときなど）。refresh は下に引いたときの読み直し。
 * 読み直しが失敗したときは、前の結果を残したまま failure を出す（画面は前の結果の上に知らせを出す）
 */
export function useServerData<T>(load: (signal: AbortSignal) => Promise<T>, deps: readonly unknown[]) {
  const withSession = useWithSession();
  const [state, setState] = useState<State<T>>({ data: null, failure: null, loading: true, refreshing: false });
  const loadRef = useRef(load);
  // いちばん新しい load を覚える（描画の中では書かない）。下の読み込みの effect より先に走るので、読むのはいつも新しい load
  useLayoutEffect(() => {
    loadRef.current = load;
  });
  const current = useRef<AbortController | null>(null);

  const run = useCallback(
    async (mode: 'switch' | 'load' | 'refresh') => {
      current.current?.abort();
      const controller = new AbortController();
      current.current = controller;
      setState((s) => (mode === 'switch' ? { data: null, failure: null, loading: true, refreshing: false } : { ...s, loading: mode === 'load' && s.data === null, refreshing: mode === 'refresh' }));
      try {
        const data = await withSession(() => loadRef.current(controller.signal));
        if (controller.signal.aborted) return;
        setState({ data, failure: null, loading: false, refreshing: false });
      } catch (e) {
        if (controller.signal.aborted || e instanceof CanceledError) return;
        if (e instanceof SessionExpiredError) return; // ログイン画面へ戻る
        setState((s) => ({ ...s, failure: failureOf(e), loading: false, refreshing: false }));
      }
    },
    [withSession],
  );

  useEffect(() => {
    run('switch');
    return () => current.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps は呼ぶ側が決める
  }, deps);

  return {
    ...state,
    reload: useCallback(() => run('load'), [run]),
    refresh: useCallback(() => run('refresh'), [run]),
    /** 書き込みのあとなど、読み直して結果を差し替える（読み込み中は出さない） */
    setData: useCallback((data: T) => setState((s) => ({ ...s, data })), []),
  };
}

/** 戻ってきたら読み直す（登録・申請のあとなど。最初に開いたときは読まない） */
export function useReloadOnFocus(reload: () => void) {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      reload();
    }, [reload]),
  );
}

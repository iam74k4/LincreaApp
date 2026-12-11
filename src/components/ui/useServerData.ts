// サーバーから読む画面の、読み込み・読み直し・失敗の出し方をそろえる。
//
// ログインが切れていたら、その場で入り直して一度だけ読み直す（Face ID か、画面の上に出すシートでパスワード。src/session/relogin.ts）。
// 書きかけの画面は残る。シートを閉じたら、失敗として「もう一度」を出す。つながらないときは「つながっていません」を出す（UnavailableView）。
// 書き込み（保存・申請）も withSession で包むと、ログインが切れていたときに入り直してからやり直す。
// 内部の口は、ログインが切れているとき最初の通信で断る（何も書かない）ので、やり直しても2回は書かない。
import { useFocusEffect } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { CanceledError, describeError, NetworkError, SessionExpiredError } from '../../server/http';
import { withLogin } from '../../session/relogin';
import { useSession } from '../../session/SessionContext';

export type LoadFailure = { kind: 'offline' | 'server'; message: string };

/** 失敗を、画面に出す種類と文にする */
export function failureOf(e: unknown): LoadFailure {
  return { kind: e instanceof NetworkError ? 'offline' : 'server', message: describeError(e) };
}

/**
 * ログインが切れていたら入り直して、もう一度だけ work をする（src/session/relogin.ts の withLogin）。
 * 続けられなければ投げる: NetworkError（つながらない）・SessionExpiredError（ログアウトした。呼んだ側は何も出さない）・
 * それ以外は、画面に出す文の Error（入り直さずに閉じた・入り直したのにまた切れていた）
 */
export function useWithSession() {
  const { reauthenticate } = useSession();
  return useCallback(<T>(work: () => Promise<T>): Promise<T> => withLogin(work, reauthenticate), [reauthenticate]);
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
        if (e instanceof SessionExpiredError) return; // ログアウトした（ログイン画面へ戻る）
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
/**
 * 画面が見えているか（勤怠の下のタブで、隠れているタブは false。src/screens/tims/TimsTabs.tsx）。
 * 隠れているあいだは読み直さず、次に見えたときに読み直す
 */
export const ScreenVisible = createContext(true);

export function useReloadOnFocus(reload: () => void) {
  const visible = useContext(ScreenVisible);
  const visibleRef = useRef(visible);
  const first = useRef(true);
  const wasHidden = useRef(!visible);
  // 隠れていたタブが見えたら読み直す（ほかのタブで登録した分や、隠れているあいだに戻ってきた分）
  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) {
      wasHidden.current = true;
      return;
    }
    if (wasHidden.current) {
      wasHidden.current = false;
      reload();
    }
  }, [visible, reload]);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      // 隠れているタブは、見えたときに読み直す（ほかの画面から戻るたびに、開いたことのあるタブが全部読み直さないように）
      if (visibleRef.current) reload();
    }, [reload]),
  );
}

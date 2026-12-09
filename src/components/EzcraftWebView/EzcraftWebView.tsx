// EZCraft の画面を1つ表示する WebView。アプリの起動画面と、そこから開いた画面の両方で使う。
//
// 中身は EZCraft で作られた Web のアプリなので、ネイティブで作り直さず、そのまま見せる。
//   - ログイン: アプリの通信がもらった Cookie を WebView にも使わせて引き継ぐ（sharedCookiesEnabled）
//   - 見た目:   このアプリに合わせたスタイルをかぶせる（src/webview/page/ezcraftSkin.ts）
//   - 操作:     1回のタップで押せる・「閉じる」で戻れるようにする（src/webview/page/bridgeJs.ts）
//   - 画面の移り: 新しいウインドウで開く画面は、アプリの画面として上に重ねる（戻るボタンで戻れる）。
//                開いた元の App.data と、画面に渡す引数も渡す（src/webview/page/bridgeJs.ts の 2）
//   - その場で申請: ページが知らせた申請の画面を、シートで重ねる（src/webview/page/bridgeJs.ts の 7・src/shortcuts/openShortcut.ts）
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, Stack, useFocusEffect, useNavigation, usePreventRemove, useRoute } from 'expo-router';
import * as Haptics from 'expo-haptics';
import type { NativeStackNavigationProp } from 'expo-router/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { pathOf } from '../../api/http';
import { noteAttendanceDays } from '../../attendance/attendanceReminder';
import { Icon } from '../../platform/icons';
import { depositLaunch } from '../../shortcuts/launch';
import { advanceApplyQueue, applyQueueActive, openApplication, startApplyQueue, stopApplyQueue } from '../../shortcuts/openShortcut';
import { useSession } from '../../session/SessionContext';
import { BACKGROUNDS, useColors } from '../../core/theme';
import { GlassButton } from '../GlassButton';
import { SaveProgress } from '../SaveProgress';
import { isSensitiveApp, usePrivacyScreen } from '../usePrivacyScreen';
import { holdBackgroundTime } from '../../platform/backgroundTime';
import { PAGE_TEXT_BY_CSS } from '../../platform/webText';
import { confirmOpenOutside } from './openOutside';
import { receivePageFile } from './receivePageFile';
import { usePayslipPassword } from './usePayslipPassword';
import { healthAvailable, healthSourceName, stepsOn } from '../../platform/health';
import { allowedFrom, parseBridgeMessage, stepsDayAllowed } from '../../webview/bridge';
import {
  autoClickJs,
  BRIDGE_JS,
  childClosedJs,
  healthFlagJs,
  HISTORY_WATCH_JS,
  joinScripts,
  NET_TRACE_JS,
  openerStubJs,
  PERF_REPORT_JS,
  prefillJs,
  restoreScrollJs,
  safeAreaJs,
  SAVE_WATCH_JS,
  stepsReplyJs,
} from '../../webview/page/bridgeJs';
import { bootJs, buildSkinScript, SHOW_PAGE_JS, textScaleJs, textScalePercent } from '../../webview/page/ezcraftSkin';
import { describeLoadError, isIgnorableLoadError, type LoadFailure } from '../../webview/loadErrors';
import { CAN_PARK, Parkable } from '../SavePark';
import { appDataKeyOfUrl, rememberAppData } from '../../webview/appDataCache';
import { depositHandoff, type Handoff } from '../../webview/handoff';
import { initAppJs, PASSPHRASE_KEEP_JS, refModeJs } from '../../webview/page/initApp';
import { isServerUrl, leavesForOtherApp, mayNavigate, onlyHashChanged, resolveTarget, runappOf, trustedSenderApp } from '../../webview/origin';
import { initAppFormOfUrl, recallInitApp, rememberInitApp } from '../../webview/initAppCache';
import { queryPlanJs } from '../../webview/page/queryPlan';
import { recallQueryPlan, rememberQueryPlan } from '../../webview/queryPlanCache';
import { recallRefModes, rememberRefMode } from '../../webview/refModeCache';
import {
  attachApply,
  backgroundSavePendingFor,
  beginSave,
  endSave,
  moveSaveToBackground,
  noteScreenPage,
  onBackgroundSaveDone,
  savingElsewhere,
  savingSamePage,
  subscribeSaves,
  updateSave,
  type PendingApply,
} from '../../webview/backgroundSaves';
import { SAVE_OUTCOME_UNKNOWN, SAVE_OUTCOME_UNKNOWN_HERE } from '../../webview/saveErrors';
import { clockOf } from '../../core/clock';
import { describePagePerf, type PerfMarks } from '../../webview/screenTiming';
import { describeNet, describeSave, loadSaveSizes, rememberSaveSize, saveKey, saveSizeOf, savingText, type SaveSize } from '../../webview/saveSizes';
import { noteClosedByPage, noteWrite, takeChildResult, writeCount } from '../../webview/writes';

type Props = {
  /** 開く URL（このサーバーの中のもの） */
  uri: string;
  /** アプリケーション ID。アプリごとの見た目の調整に使う（分からなければ空） */
  appId: string;
  /** 上のヘッダーに出す名前。なければページの名前を使う */
  title?: string;
  /** 開いた元の画面から受け取ったもの（App.data・ウインドウの名前・引数）。あれば「元のウインドウの代わり」に持たせる */
  handoff?: Handoff | null;
  /**
   * 近道: ページの準備ができたら、steps の最初のボタンを押して次の画面へ進む（メニューを飛ばす）。
   * 進んだ先の画面は、この画面と入れ替えて出し、残りの steps はその画面で押す（戻るとマイアプリに戻る）。
   * ready は、最初の画面で App.data に入るのを待つデータの名前。待つあいだはページを隠し、label を出しておく。
   */
  autoClick?: { steps: string[]; ready: string; label: string } | null;
  /** 入力欄に入れておく値（ページの側で window.__myappPrefill として受け取る。src/shortcuts/openShortcut.ts） */
  prefill?: Record<string, string> | null;
  /** シートで重ねて開いた画面か（近道で進んだ先の画面も、シートのまま入れ替える） */
  sheet?: boolean;
};

/** 登録のあとに自動で開く申請の画面を、少し待ってから開く（待つあいだにページが閉じたら、閉じてから開く） */
const APPLY_DELAY_MS = 700;
/** どの URL も onShouldStartLoadWithRequest の判定に通す（react-native-webview の originWhitelist） */
const ALL_URLS = ['*'];
// 戻ってきた画面に、データだけの読み直しを頼んでから、返事を待つ長さ（来なければ、丸ごと読み直す）
const REFRESH_REPLY_MS = 1500;
/** 開発中だけ: ページが整ってから、時間の内訳を集めるまで（整ったあとに続く読み込みも数える。src/webview/screenTiming.ts） */
const PERF_SETTLE_MS = 1500;
// 保存の途中で戻ろうとしたとき、保存が終わってから、ページが自分で閉じるのを待つ長さ（閉じなければ、アプリが戻る）
const BACK_AFTER_SAVE_MS = 800;
// 裏で続けた保存が終わってから、ページが自分で閉じるのを待つ長さ（閉じなければ、アプリが片づける）。
// EZCraft は保存（commit）のあとも、閉じるまでにサーバーとやりとりすることがある。途中でページを消すと、
// サーバーに書きかけのやりとりが残り、次の保存が「Lock wait timeout」で待ちきれなくなるおそれがあるので、長めに待つ
const BACKGROUND_CLOSE_WAIT_MS = 10_000;
// 前の保存を待っているあいだに戻ろうとしたとき、待たせていた「登録」を押し直してから、保存が始まるのを待つ長さ
// （始まらなければ、押し直しで確かめの知らせなどが出たので、戻らずにこの画面のままにする）
const LEAVE_AFTER_START_WAIT_MS = 3000;
// 保存の通信がこれだけ止まったら、見張りをやめる（ページの側で何かが止まった。戻れないままにしない）
const SAVE_STALL_MS = 60_000;
/**
 * 読み込みの始まり（onLoadStart）から、ページが読み込まずにアドレスだけ変えた知らせ（urlChange）を待つ時間。
 * Android は pushState でも読み込みの始まりを知らせ、知らせとどちらが先に届くか決まっていないので、少し待ってから片づける
 */
const SAME_DOC_WAIT_MS = 300;
/** ページが知らせたアドレスの変更を、読み込みの始まりと見比べるあいだ覚えておく時間（1回使ったら消す） */
const SAME_DOC_KEEP_MS = 500;
// 裏で続けている保存は、もっと長く待つ。見張りをやめるとページごと片づけるので、通信の途中で消すと、
// サーバーに書きかけのやりとりが残る（次の保存が「Lock wait timeout」になる）。EZCraft は 100 秒を超えたやりとりを
// 取り消すので、それより十分長く待ってから片づける
const BACKGROUND_STALL_MS = 180_000;
// 裏の保存に失敗したとき、ページが出すエラーの文（saveError）を待つ長さ
// （SAVE_WATCH_JS は、失敗を知らせてから 0.4 秒ほどあとに、EZCraft が出したエラーの文を送ってくる）
const ERROR_WAIT_MS = 2000;
/** 画面が横へ去る動きが終わったと知らせが来なくても、これだけたったらページを置き場へ移す */
const PARK_FALLBACK_MS = 1000;

/** 保存（登録・削除など）のいま（bridgeJs.ts の 9） */
type SaveRun = {
  /** 画面と押したボタン（src/webview/saveSizes.ts） */
  key: string;
  startedAt: number;
  writes: number;
  steps: number;
  /** 前に同じ保存をしたときの数（知らなければ null） */
  size: SaveSize | null;
  /** 保存のあいだに戻ろうとした（終わったら戻る） */
  backAfter: boolean;
  lastAt: number;
};

/** ダイアログの後ろの暗さ（ページの .tcc-modal-back などと同じ。src/webview/page/ezcraftSkin.ts） */
const DIM = 0.28;
/** #RRGGBB の色に、黒を DIM だけ重ねた色 */
function dimmed(hex: string): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = (v: number) => Math.round(v * (1 - DIM));
  return `rgb(${ch((n >> 16) & 255)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
}

export function EzcraftWebView({ uri, appId, title, handoff = null, autoClick = null, prefill = null, sheet = false }: Props) {
  const { session, signOut, reauthenticate } = useSession();
  const c = useColors();
  const insets = useSafeAreaInsets(); // 画面の下の、ホームに戻るバーの高さ。ページの下に固定するものを、その上に置く
  // 端末の文字の大きさの設定を、ページの文字にも映す（112% まで。src/platform/webText.ts）
  const textPercent = textScalePercent(useWindowDimensions().fontScale);
  const expiredShown = useRef(false);
  const openedChild = useRef(false);
  // 書き込みの回数（この画面のぶんを除く）。重ねて開いた画面から戻ったとき、増えていたら読み直す
  const ownWrites = useRef(0);
  const othersWritesAtOpen = useRef(0);
  const [pageTitle, setPageTitle] = useState('');
  const [heading, setHeading] = useState(''); // ページが知らせてきた、いまの画面の名前（勤務表のタブなど）
  const [reloadKey, setReloadKey] = useState(0); // 変えると WebView を作り直す（= 読み直す）
  // ページの中でダイアログが開いているか（bridgeJs.ts の 8）。開いているあいだは、‹ やスワイプで戻らず、まずダイアログを閉じる
  const [modalOpen, setModalOpen] = useState(false);
  const modalOpenRef = useRef(false); // 保存の見張り（タイマー）から読む
  useEffect(() => {
    modalOpenRef.current = modalOpen;
  }, [modalOpen]);
  const allowModalRemove = usePreventRemove(modalOpen, () => {
    webRef.current?.injectJavaScript('window.__myappCloseModal && window.__myappCloseModal(); true;');
  });
  // この画面のアプリ（開いた URL の /runapp/<アプリ>/。runapp でない /page の画面は ''）。ページは変えられないので、
  // アプリごとの知らせ・控えを、どのアプリのものとして受け付けるかは、これで決める（下の onMessage）
  const screenApp = runappOf(uri)?.app ?? '';
  const userClosing = useRef(false); // 保存のあいだに、使う人がシートを閉じようとした（まとめて申請の次を開かない）
  // この画面のページ（URL と、開いた元が渡した引数。勤怠実績登録なら、どの日か）。裏の保存の戻った先と見比べる
  // （戻った先を閉じて、同じページを開き直していたら、それも新しくする。ほかの日の勤怠実績登録などは、新しくしない）
  const screenParams = handoff?.params && handoff.params !== '{}' && handoff.params !== 'null' ? handoff.params : '';
  const screenPage = `${uri.toLowerCase()}${screenParams ? `|${screenParams}` : ''}`;
  const loadedAt = useRef(0); // ページを読み終えた時刻（裏の保存の途中に読んだかを見る）
  // 開発中だけ: 画面を開くまでの時間の内訳を測る（src/webview/screenTiming.ts）。画面を置いた・読み込みを始めた・整った時刻
  const [mountedAt] = useState(() => Date.now());
  const perfMarks = useRef<PerfMarks & { reported: boolean }>({ mountAt: mountedAt, loadStartAt: 0, readyAt: 0, reported: false });
  // この画面の定義（initApp）の控え。あれば、ページは読まずにこれを使う（src/webview/initAppCache.ts）。
  // 開いたとき（と読み直すとき）に決めて、そのあいだは変えない（変えると、ページに入れるスクリプトが入れ替わる）
  const [initApp, setInitApp] = useState(() => cachedInitApp(uri));
  // ログインした人の「参照モード」の返事の控え（src/webview/refModeCache.ts）。開いたとき（と読み直すとき）に決める。
  // 渡すのは、この画面のアプリのページが控えたものだけ（runapp でない画面には渡さない）
  const [refModes, setRefModes] = useState(() => recallRefModes(screenApp));
  // 前にこの画面を（同じ引数で）開いたときに、ページが出した SQL の並び。ページは、これを先にまとめて問い合わせる
  // （src/webview/queryPlanCache.ts）。開いたとき（と読み直すとき）に決める
  const [queryPlan, setQueryPlan] = useState(() => recallQueryPlan(screenPage));
  // ページが整ったか。整うまでは中身を隠し（bootJs）、読み込み中の印を出しておく（整える前の見た目が一瞬見えないように）
  const [shown, setShown] = useState(false);
  // ページを読み込めなかったときに出す文（通信できない・サーバーが答えない）。「もう一度読み込む」で消す
  const [failure, setFailure] = useState<LoadFailure | null>(null);
  const webRef = useRef<ComponentRef<typeof WebView>>(null);
  // この画面（重ねた画面の1枚）。裏で保存を続けるとき、重ねる順を入れ替えるのに使う（src/webview/backgroundSaves.ts）
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, object | undefined>>>();
  const routeKey = useRoute().key;
  useEffect(() => noteScreenPage(routeKey, screenPage), [routeKey, screenPage]);
  // この画面だけを閉じる。navigation.goBack() や router.back() は、いちばん上の画面を閉じる（そのあいだに申請のシートが
  // 重なっていると、それを閉じてしまう）。どの画面を閉じるか（source。dispatch が付ける）と、どの画面の組か（target）を
  // 両方付けた POP だけが、この画面を閉じる（expo-router の StackRouter の POP）
  const closeThisScreen = useCallback(() => {
    const state = navigation.getState();
    if (!state || state.routes.findIndex((r) => r.key === routeKey) < 1) return;
    navigation.dispatch({ type: 'POP', payload: { count: 1 }, target: state.key });
  }, [navigation, routeKey]);
  // 保存（登録・削除など）のあいだ（bridgeJs.ts の 9）。「保存しています（n/m）」を出す。
  // 途中で画面が消えると、確定（commit）が送られず、保存が切れる（2026-11-18 に確かめた）。戻り方は下の canLeave
  const [saving, setSaving] = useState<SaveRun | null>(null);
  const savingRef = useRef<SaveRun | null>(null);
  const updateSaving = useCallback((next: SaveRun | null | ((current: SaveRun) => SaveRun)) => {
    const value = typeof next === 'function' ? (savingRef.current ? next(savingRef.current) : null) : next;
    savingRef.current = value;
    setSaving(value);
  }, []);
  const inBackground = useRef(false); // 保存を裏で続けている（この画面は見えない）
  // ページを画面の後ろの置き場へ移したか（src/components/SavePark.tsx）。移しても読み込み直さず、保存はそのまま続く
  const [parked, setParked] = useState(false);
  // 置き場へ移すのを待っているあいだの片づけ（タイマーと、動きの終わりの知らせを外す）。待っていなければ null
  const cancelParkWait = useRef<(() => void) | null>(null);
  const backgroundWait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backgroundApply = useRef<PendingApply | null>(null); // 裏の保存のあとに、ページが開こうとした申請
  // ほかの画面の保存が終わるのを待っている（「登録」などを押したが、まだ始めていない）
  const [waitingSave, setWaitingSave] = useState(false);
  // --- 重ねた画面の順の入れ替え（裏の保存） ---
  // 保存の途中で戻る: この画面を一番下に移して、ひとつ前の画面を見せる。ページは画面の後ろの置き場へ移す（保存は続く）。
  // 一番下はマイアプリの下なので、戻る操作で出てくることはない（マイアプリでは戻れない。src/app/(app)/_layout.tsx）
  const moveToBackground = useCallback((): boolean => {
    const state = navigation.getState();
    const routes = state?.routes ?? [];
    const me = routes.findIndex((r) => r.key === routeKey);
    if (!state || me < 1 || me !== routes.length - 1) return false;
    const others = routes.filter((r) => r.key !== routeKey);
    inBackground.current = true;
    moveSaveToBackground(routeKey, routes[me - 1].key);
    navigation.dispatch({ type: 'RESET', payload: { ...state, routes: [routes[me], ...others], index: others.length } });
    // ページを、画面の後ろの置き場へ移す。この画面が横へ去る動きが終わってから移す
    // （先に移すと、去っていく画面が空になって見える。動き終わってから移すまでの一瞬なら、iOS はページを止めない）
    const park = () => {
      cancelParkWait.current?.();
      setParked(true);
    };
    const timer = setTimeout(park, PARK_FALLBACK_MS);
    const off = navigation.addListener('transitionEnd', park);
    cancelParkWait.current = () => {
      clearTimeout(timer);
      off();
      cancelParkWait.current = null;
    };
    return true;
  }, [navigation, routeKey]);
  // 保存の途中で戻る。ページを置き場へ移せるなら、すぐに戻る（保存は裏で続く。なぜ置き場が要るかは src/components/SavePark.tsx）。
  // 置き場を使えないとき（Expo Go・Android）とシートの画面では、保存が終わってから戻る
  const canLeave = CAN_PARK && !sheet;
  // 前の保存を待っているあいだに戻ろうとした（待たせていた「登録」が始まったら戻る）。
  // 待っているあいだに画面を消すと、待たせていた「登録」は押されないまま消えるため（2026-11-18 のレビュー）
  const [leaveAfterStart, setLeaveAfterStart] = useState(false);
  const leaveAfterStartRef = useRef(false);
  const leaveAfterStartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestLeaveAfterStart = useCallback((on: boolean) => {
    leaveAfterStartRef.current = on;
    setLeaveAfterStart(on);
    if (leaveAfterStartTimer.current) clearTimeout(leaveAfterStartTimer.current);
    leaveAfterStartTimer.current = null;
  }, []);
  const leaveDuringSave = useCallback(() => {
    // 保存の途中で、ページが確かめのダイアログ（承認者確認フォームなど）を開いて答えを待っている。
    // 戻る代わりにダイアログを閉じる（ページが保存を取り消す）。裏へ回すと、見えないダイアログが答えを待ったまま止まるため
    if (savingRef.current && modalOpen) {
      webRef.current?.injectJavaScript('window.__myappCloseModal && window.__myappCloseModal(); true;');
      return;
    }
    // シートを閉じようとした（× など）。保存が終わってページが閉じても、まとめて申請の次の1件は開かない（下の close）。
    // ここではまだやめない（保存に失敗するとシートは残り、直して申請し直したら、続きを開く。finishSave がしるしを外す）
    if (sheet && (savingRef.current || waitingSave)) userClosing.current = true;
    if (savingRef.current) {
      if (canLeave && moveToBackground()) return;
      updateSaving((run) => ({ ...run, backAfter: true }));
      return;
    }
    if (waitingSave) {
      requestLeaveAfterStart(true);
      return;
    }
    // 保存も待ちもない（保存が終わった直後に、まだ出ていた ‹ を押した）: この画面を閉じる
    closeThisScreen();
  }, [canLeave, closeThisScreen, modalOpen, moveToBackground, requestLeaveAfterStart, updateSaving, waitingSave, sheet]);
  // 保存のあいだと、前の保存を待っているあいだは、iOS の戻る動き（‹ とスワイプ）を止める（途中で画面が消えると、保存が切れる）。
  // 裏で続けられるときは、‹ を同じ見た目のボタンに替え、スワイプは保存の知らせの上で受けて、アプリが自分で戻る
  // （iOS の戻る動きを止めると、iOS がいったん動きを取り消すので、画面が一瞬戻ってから去って見える。2026-11-18、実機）。
  // ここで止めるのは、それ以外の戻り方（ページの中から閉じるなど）
  const busy = saving !== null || waitingSave;
  const allowSaveRemove = usePreventRemove(busy, leaveDuringSave);
  // 保存する画面の欄に入力した（ページが dirty で知らせる。src/webview/page/ezcraftSkin.ts の DIRTY_JS）。
  // 保存しないまま戻ろうとしたら（‹・スワイプ・Android の戻る・シートを下げる）、入力を捨ててよいか聞く。
  // 黙って戻ると、入れた時刻などが何も言わずに消えていた。保存のあいだとダイアログが開いているあいだは、上の2つが受け持つ。
  // ページが自分で閉じた（保存のあと・ページの「キャンセル」）ときは聞かない（下の close と、ref で見る）
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const markDirty = useCallback((on: boolean) => {
    dirtyRef.current = on;
    setDirty(on);
  }, []);
  usePreventRemove(dirty && !busy && !modalOpen, ({ repeat }) => {
    if (!dirtyRef.current) {
      repeat();
      return;
    }
    Alert.alert('入力を捨てて戻りますか？', 'まだ保存していません。戻ると、入力した内容は消えます。', [
      { text: '入力を続ける', style: 'cancel' },
      {
        text: '捨てて戻る',
        style: 'destructive',
        onPress: () => {
          markDirty(false);
          repeat();
        },
      },
    ]);
  });
  // 保存のあいだにアプリが裏に回っても、少しのあいだ保存を続けられるよう、端末に頼む（src/platform/backgroundTime.ts）
  // 裏に回した画面は、保存が終わってからページが閉じるのを待つあいだ（最大 10 秒）も、サーバーとやりとりしているので続ける
  const isSaving = saving !== null;
  const needsTime = isSaving || parked;
  useEffect(() => (needsTime ? holdBackgroundTime(routeKey) : undefined), [needsTime, routeKey]);
  // 給与明細・健康診断などは、アプリの切り替え画面に中身を写さない（../usePrivacyScreen.ts）
  usePrivacyScreen(isSensitiveApp(appId), routeKey);
  const lastWriteLabel = useRef(''); // 最後に押した書き込みのボタン（「登録」など）
  const saveLog = useRef<{ cmd: string; ms: number }[]>([]); // いまの保存の、通信ごとの時間（開発中に Metro へ出す）
  const backAfterSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closedByPageRef = useRef(false);
  const replacedRef = useRef(false); // 近道で押したボタンが開いた画面と、入れ替えた
  // シートを閉じた（左上の ×・下へのスワイプ・Android の戻るボタン）なら、まとめて申請の残りもやめる。
  // 続けるのは、ページが申請して自分で閉じたとき（close。次の1件を開く）と、近道で次の画面に入れ替えたとき。
  // ダイアログが開いていて、× や戻るでダイアログだけを閉じたときは、シートが残るので続く（usePreventRemove）。
  // × を押したときにやめていたので、ダイアログを閉じただけでも、残りが開かなくなっていた
  useEffect(
    () => () => {
      if (sheet && !closedByPageRef.current && !replacedRef.current) stopApplyQueue();
    },
    [sheet],
  );
  useEffect(() => {
    loadSaveSizes();
    return () => {
      if (backAfterSave.current) clearTimeout(backAfterSave.current);
      if (backgroundWait.current) clearTimeout(backgroundWait.current);
      if (leaveAfterStartTimer.current) clearTimeout(leaveAfterStartTimer.current);
      cancelParkWait.current?.();
      // 保存の途中で画面が消えた（ログアウトなど）。ほかの画面の保存を待たせたままにしない
      endSave(routeKey, false);
    };
  }, [routeKey]);

  // 裏の保存が終わった: 見えないところに残していたこの画面を片づける
  const removeSelf = () => {
    const state = navigation.getState();
    const routes = state?.routes ?? [];
    const me = routes.findIndex((r) => r.key === routeKey);
    if (!state || me < 0) return;
    allowSaveRemove();
    allowModalRemove();
    const rest = routes.filter((r) => r.key !== routeKey);
    const index = state.index > me ? state.index - 1 : Math.min(state.index, rest.length - 1);
    navigation.dispatch({ type: 'RESET', payload: { ...state, routes: rest, index } });
  };
  // 裏の保存に失敗した: 保存は取り消されているので、この画面も片づけて、上の知らせに理由と「開き直す」を出す。
  // （この画面を前に戻すことはしない。重ねる順を入れ替えて戻すと、画面が止まった絵のままになった。2026-11-18）
  const failedInBackground = useRef(false);
  const saveErrorText = useRef('');
  /** 裏の保存を片づける。unknown は、結果が分からないまま終わったとき（返事が止まった・読み直された） */
  const completeBackground = (ok: boolean, unknown = false) => {
    if (!inBackground.current) return;
    inBackground.current = false;
    failedInBackground.current = false;
    if (backgroundWait.current) clearTimeout(backgroundWait.current);
    backgroundWait.current = null;
    if (!ok) {
      const me = navigation.getState()?.routes.find((r) => r.key === routeKey);
      const params = Object.fromEntries(
        Object.entries((me?.params ?? {}) as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      );
      const error = unknown ? SAVE_OUTCOME_UNKNOWN : saveErrorText.current || null;
      endSave(routeKey, false, { error, reopen: me ? { pathname: `/${me.name}`, params } : null });
      saveResultHaptic(false);
      removeSelf();
      return;
    }
    const next = backgroundApply.current;
    backgroundApply.current = null;
    if (next) attachApply(routeKey, next);
    endSave(routeKey, true); // 戻った先の画面が、これを見てデータを新しくする
    saveResultHaptic(true);
    removeSelf();
  };

  // 保存の通信が長く止まったら、見張りをやめる（戻れるようにする。裏で続けていたなら、片づけて知らせに失敗を出す）。
  // 裏で続けている保存は BACKGROUND_STALL_MS まで待つ（待つあいだは、知らせに「返事を待っています」と出す）
  const savingLastAt = saving?.lastAt ?? null;
  useEffect(() => {
    if (savingLastAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      // ページが確かめのダイアログ（承認者確認フォームなど）を開いて、使う人の答えを待っている。止まっているのではないので待つ
      // （答えたら、ダイアログを閉じた知らせ（modal）で lastAt が新しくなり、見張りも始め直す）。
      // 裏で続けている（見えない）ページのダイアログには、誰も答えられないので待たない（いつもどおり片づける）
      if (modalOpenRef.current && !inBackground.current) {
        timer = setTimeout(check, SAVE_STALL_MS);
        return;
      }
      const quiet = Date.now() - savingLastAt;
      if (inBackground.current && quiet < BACKGROUND_STALL_MS) {
        updateSave(routeKey, '保存しています（返事を待っています）');
        timer = setTimeout(check, BACKGROUND_STALL_MS - quiet);
        return;
      }
      updateSaving(null);
      // 閉じようとしたしるし（userClosing）は外さない。ページは、あきらめたあとも保存を終えて自分で閉じることがあり、
      // そのとき close が、まとめて申請の次を開かずにやめられるように
      // ページの中の保存の見張りも終わりにする（そのままだと、このページのあとの保存を、終わらない保存の続きとして数える）
      webRef.current?.injectJavaScript('window.__myappSaveGiveUp && window.__myappSaveGiveUp(); true;');
      if (inBackground.current) completeBackground(false, true);
      else {
        endSave(routeKey, false);
        // 見えている画面では、覆いが黙って消えると、できたのか分からず押し直して二重になる。結果が分からないと知らせる
        // （裏の保存は、上の知らせに出る）
        saveResultHaptic(false);
        Alert.alert(SAVE_OUTCOME_UNKNOWN_HERE.title, SAVE_OUTCOME_UNKNOWN_HERE.message);
      }
    };
    timer = setTimeout(check, SAVE_STALL_MS);
    return () => clearTimeout(timer);
    // completeBackground は、そのときの画面の重なりを読むので、最新のものでなくてよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savingLastAt, updateSaving, routeKey]);
  const finishSave = (end: { ok: boolean; unknown: boolean; steps: number; writes: number; ms: number }) => {
    const run = savingRef.current;
    updateSaving(null);
    // 確定を送ったが返事が来なかった（電波が切れた。bridgeJs.ts の unknown）: できたかどうか分からないと知らせる。
    // 「取り消された」と言うと、入れ直して二重になりうる（返事が止まって見張りをやめたときと同じ知らせ）
    if (end.unknown) {
      userClosing.current = false;
      if (inBackground.current) completeBackground(false, true);
      else {
        endSave(routeKey, false);
        if (run) {
          saveResultHaptic(false);
          Alert.alert(SAVE_OUTCOME_UNKNOWN_HERE.title, SAVE_OUTCOME_UNKNOWN_HERE.message);
        }
      }
      return;
    }
    // 保存に失敗した: シートは閉じずに残る（ページが出したエラーを見て、直してもらう）。閉じようとしたしるしは外す
    if (!end.ok) userClosing.current = false;
    if (run) {
      if (__DEV__) console.log(describeSave(run.key, end, saveLog.current) + (inBackground.current ? '（裏で保存）' : ''));
      if (end.ok) rememberSaveSize(run.key, { writes: end.writes, steps: end.steps });
    }
    if (inBackground.current) {
      if (!end.ok) {
        // ページが出すエラーの文（saveError）を少し待ってから片づける
        failedInBackground.current = true;
        saveErrorText.current = '';
        backgroundWait.current = setTimeout(() => completeBackground(false), ERROR_WAIT_MS);
        return;
      }
      // ページは保存が終わると自分で閉じる（EZCraft の form.close → close）。閉じるのを待ってから片づける。閉じなければ、しばらく待って片づける
      backgroundWait.current = setTimeout(() => {
        if (__DEV__) console.log(`[保存] ページが ${BACKGROUND_CLOSE_WAIT_MS / 1000} 秒たっても閉じなかったので、片づけた`);
        completeBackground(true);
      }, BACKGROUND_CLOSE_WAIT_MS);
      return;
    }
    endSave(routeKey, end.ok);
    if (run) saveResultHaptic(end.ok);
    if (!run) return;
    // シートの画面で、保存のあいだに戻ろうとしていた。ページは保存が終わると自分で閉じることが多い（EZCraft の form.close）。
    // 閉じなければ、アプリが戻る。保存に失敗したら戻らない（ページが出す知らせを見てもらう）
    if (run.backAfter && end.ok) {
      backAfterSave.current = setTimeout(() => {
        backAfterSave.current = null;
        // この画面だけを閉じる（router.back は、いちばん上の画面を閉じる。そのあいだにシートが重なっていると、それを閉じてしまう）
        if (!closedByPageRef.current) closeThisScreen();
      }, BACK_AFTER_SAVE_MS);
    }
  };
  const scroll = useRef({ y: 0, target: '' }); // いまのスクロール位置（ページが知らせてくる。target は動いた箱）
  const [restoreTo, setRestoreTo] = useState({ y: 0, target: '' }); // 読み直したあとに戻すスクロール位置
  const [launching, setLaunching] = useState(autoClick !== null); // 近道で、ボタンを押して次へ進むのを待っている（「開いています」の覆い）
  // 近道のボタン（autoClick の1段め）を、まだ押していない。押して開いた画面で、この画面を入れ替える（残りの段と入れておく値も引き継ぐ）。
  // 読み込めなかったときは覆いを外して「もう一度読み込む」を出すが、これは残す（読み直したら、もう一度覆って押す。
  // 残さないと、読み直したページが押して開いた画面を、入れ替えずに上に重ね、残りの段と入れておく値も落としていた）。
  // あきらめたら（15 秒）、押すのもやめる（遅れて押すと、同じく上に重なる）
  const [autoClickOn, setAutoClickOn] = useState(autoClick !== null);
  const autoClickPending = useRef(autoClickOn);
  const stopAutoClick = useCallback(() => {
    autoClickPending.current = false;
    setAutoClickOn(false);
  }, []);
  // 登録のあとに自動で開く申請（ページが閉じるかもしれないので、少し待ってから開く）
  const pendingApply = useRef<{ form: string; prefill: Record<string, string>; timer: ReturnType<typeof setTimeout> } | null>(null);
  // 画面が消えたら、自動で開くはずだった申請もやめる（戻った・ログアウトしたのに、あとからシートが開かないように）
  useEffect(
    () => () => {
      if (pendingApply.current) clearTimeout(pendingApply.current.timer);
    },
    [],
  );

  const apply = (form: string, values: Record<string, string>, auto: boolean) => {
    // 裏で保存していた画面: いきなり開かない。保存のあとに自動で開くもの（auto）は、上の知らせのボタンで開けるようにする。
    // 押して開くもの（auto でない）は、見えないページでは押せないはずなので、受け付けない
    if (inBackground.current) {
      if (auto) backgroundApply.current = { form, prefill: values };
      return;
    }
    if (!auto) {
      openApplication(form, values);
      return;
    }
    if (pendingApply.current) clearTimeout(pendingApply.current.timer);
    const timer = setTimeout(() => {
      pendingApply.current = null;
      openApplication(form, values);
    }, APPLY_DELAY_MS);
    pendingApply.current = { form, prefill: values, timer };
  };
  // ページが閉じた（登録のあと EZCraft が画面を閉じた）。待っている申請があれば、戻ってから開く。
  // まとめて申請の途中で、このシートで申請して閉じたのなら、次の1件を開く（src/shortcuts/openShortcut.ts）
  const close = () => {
    dirtyRef.current = false; // ページが自分で閉じる: 入力を捨ててよいかは聞かない（上の usePreventRemove）
    const waiting = pendingApply.current;
    if (waiting) {
      clearTimeout(waiting.timer);
      pendingApply.current = null;
    }
    const nextInQueue = !waiting && sheet && ownWrites.current > 0 && applyQueueActive() && !userClosing.current;
    // 保存のあいだに閉じようとしていた: まとめて申請の残りもやめる（ページが閉じたので、下の画面を消すときにはやめない）
    if (sheet && userClosing.current) stopApplyQueue();
    noteClosedByPage(); // 元の画面は、これを見て、丸ごと読み直さずにデータだけ読み直す
    closedByPageRef.current = true;
    updateSaving(null);
    // ページが自分で閉じるときは、ダイアログが開いていても止めない（止める設定を外してから戻る）
    setModalOpen(false);
    // 裏で保存していた画面: いま見ている画面は戻さず、この画面だけを片づける。
    // 保存の失敗を知らせてきたあと（エラーの文を待っているあいだ）に閉じたなら、失敗として片づける（「保存しました」と出さない）
    if (inBackground.current) {
      if (waiting) backgroundApply.current = { form: waiting.form, prefill: waiting.prefill };
      completeBackground(!failedInBackground.current);
      return;
    }
    // この画面だけを閉じる（router.back は、いちばん上の画面を閉じる。登録のあと申請のシートが先に重なっていると、それを閉じてしまう）
    setTimeout(closeThisScreen, 0);
    if (waiting) setTimeout(() => openApplication(waiting.form, waiting.prefill), 450);
    else if (nextInQueue) setTimeout(() => advanceApplyQueue(), 450);
  };

  // 近道がうまく進まなかったら（ボタンが見つからないなど）、隠していたページをそのまま見せる
  useEffect(() => {
    if (!launching) return;
    const timer = setTimeout(() => {
      setLaunching(false);
      if (!autoClickPending.current) return;
      stopAutoClick();
      webRef.current?.injectJavaScript('window.__myappAutoClickStop = true; true;');
    }, 15000);
    return () => clearTimeout(timer);
    // 読み直したら（reloadKey）、読み直したページの分を、もう一度 15 秒待つ
  }, [launching, stopAutoClick, reloadKey]);

  // 整った合図（ready）が来なくても、8 秒たったら見せる（ページの側で何かがうまく動かなかったときのため）
  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => {
      webRef.current?.injectJavaScript(SHOW_PAGE_JS);
      setShown(true);
    }, 8000);
    return () => clearTimeout(timer);
  }, [shown, reloadKey]);

  // 読み込みの始まりを、本当の読み込みか見分けるためのもの（下の onLoadStart）: いまのページの URL・ページが知らせたアドレスの変更・
  // 片づけるのを少し待っている読み込みの始まり
  const docUrl = useRef('');
  const sameDocUrls = useRef<{ url: string; at: number }[]>([]);
  const loadReset = useRef<{ url: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => {
    if (loadReset.current) clearTimeout(loadReset.current.timer);
  }, []);
  // ページを丸ごと読み直す（白い画面と読み込み中の印が、数秒出る）
  const reloadPage = useCallback(() => {
    userClosing.current = false; // 読み直したページは、閉じようとしていた保存の続きではない
    // 作り直す WebView の最初の読み込みは、前のページの続きではない
    docUrl.current = '';
    sameDocUrls.current = [];
    setRestoreTo(scroll.current); // 読み直しても、見ていた位置に戻す
    setFailure(null);
    if (autoClickPending.current) setLaunching(true); // 近道のボタンをまだ押していない（読み直したページで押す）
    setShown(false);
    setInitApp(cachedInitApp(uri));
    setRefModes(recallRefModes(screenApp));
    setQueryPlan(recallQueryPlan(screenPage));
    setReloadKey((k) => k + 1);
  }, [uri, screenApp, screenPage]);
  // データだけの読み直しを頼んで、返事を待っているあいだのタイマー（返事がなければ、丸ごと読み直す）
  const refreshWait = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (refreshWait.current) clearTimeout(refreshWait.current);
  }, []);

  // 重ねて開いた画面の結果と、そのあいだの書き込みを受け取って、数え直す（読み直すと、それまでの書き込みも反映されるので）。
  // まとめて申請の途中なら、次の1件から戻ってきたときも見る（src/shortcuts/openShortcut.ts）
  const takeChildChanges = useCallback(() => {
    const wrote = writeCount() - ownWrites.current !== othersWritesAtOpen.current;
    const child = takeChildResult();
    openedChild.current = applyQueueActive();
    othersWritesAtOpen.current = writeCount() - ownWrites.current;
    return { wrote, child };
  }, []);
  // この画面のデータを新しくする。押したボタン（「登録」「削除」）が分かれば、Web 版と同じく、閉じたあとの処理
  // （データだけ読み直す）をページで走らせる。一覧はそのまま見えていて、変わった行だけが少しあとで新しくなる
  // （読み込み中の印・ページの高さ・見ていた位置の保ち方は src/webview/page/bridgeJs.ts の childClosedJs）。
  // できない画面（処理を用意していない・ページが消えていた）や、ボタンが分からないときは、丸ごと読み直す
  // mayReload が false なら、データだけ読み直せないときも、丸ごとは読み直さない（打ちかけの入力を消さない）
  const refreshMayReload = useRef(true);
  const refreshData = useCallback(
    (label: string | null, mayReload = true) => {
      if (!label || !webRef.current) {
        if (!mayReload) return;
        if (__DEV__) console.log('[読み直し] 丸ごと');
        reloadPage();
        return;
      }
      if (__DEV__) console.log(`[読み直し] データだけ（${label}）`);
      refreshMayReload.current = mayReload;
      if (refreshWait.current) clearTimeout(refreshWait.current);
      refreshWait.current = setTimeout(() => {
        refreshWait.current = null;
        if (refreshMayReload.current) reloadPage();
      }, REFRESH_REPLY_MS);
      webRef.current.injectJavaScript(childClosedJs(label, scroll.current));
    },
    [reloadPage],
  );
  // 重ねて開いた画面から戻ってきたら、その画面（とその先）でデータを書き込んだときだけ、この画面を新しくする
  // （何も変えずに戻ったときは、そのまま見せる。読み直すと数秒かかる）。
  // データだけ読み直すのは、その画面が「登録」などを終えて自分で閉じたときだけ（閉じ方が違うときは、丸ごと読み直す）
  const refreshAfterChild = useCallback(() => {
    if (!openedChild.current) return;
    const { wrote, child } = takeChildChanges();
    if (wrote) refreshData(child.closedByPage ? child.label : null);
  }, [refreshData, takeChildChanges]);
  // 重ねた画面が裏で続けた保存が終わったのに、まだ読み直していない（その保存で押したボタンの名前。なければ null）。
  // 終わったときにこの画面が前に出ていない（ほかの日を開いていた）ことや、すぐ次の保存を裏に回したことがあるので、
  // 「前に出ていて、裏の保存を待っていない」ときになったら、必ず読み直す（読み直すきっかけは下の2つ）
  const pendingBackgroundRefresh = useRef<string | null>(null);
  const consumeBackgroundRefresh = useCallback((): boolean => {
    const label = pendingBackgroundRefresh.current;
    if (label === null) return false;
    pendingBackgroundRefresh.current = null;
    takeChildChanges();
    refreshData(label);
    return true;
  }, [refreshData, takeChildChanges]);
  // 隠れているあいだに OS にページの中身を捨てられた（iPhone: onContentProcessDidTerminate / Android: onRenderProcessGone）ときは、
  // 前に出てきたときに読み直す
  const reloadWhenShown = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!reloadWhenShown.current) return;
      reloadWhenShown.current = false;
      reloadPage();
    }, [reloadPage]),
  );
  // 捨てられたら、読み直す（見ていた位置にも戻す）。重ねた画面の下に隠れているページは、前に出てきたときに読み直す
  // （隠れたまますぐ読み直すと、メモリが足りないところへまた大きなページを読み込み、捨てる・読み直すを繰り返す）。
  // 裏で保存を続けているページは、保存の結果を出すために、すぐ読み直す（onLoadStart が、保存の失敗として片づける）
  const onPageProcessGone = () => {
    if (inBackground.current || navigation.isFocused()) reloadPage();
    else reloadWhenShown.current = true;
  };
  // ほかの画面がこの画面の上に重なった（ページが開いたものに限らず、アプリが開いた申請のシート・知らせのボタン・近道なども）。
  // 戻ってきたときに、そのあいだに書き込みがあれば:
  //   - 重なった画面が「登録」などを終えて自分で閉じたなら、データだけ読み直す（勤務表。できない画面は何もしない）
  //   - 見た目を整え直す（勤務表の「未申請」の札・まとめて申請の日数。この端末で出した申請は、ページの中に覚えてある）
  // 丸ごとは読み直さない（打ちかけの入力を消さない。勤怠実績登録の上で残業申請を出したときなど）。
  // ページが開いた画面から戻ったとき（refreshAfterChild）と、裏の保存を待っているとき（onBackgroundSaveDone）は、そちらで新しくする
  const coveredWrites = useRef<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      const before = coveredWrites.current;
      coveredWrites.current = null;
      const wrote = before !== null && writeCount() - ownWrites.current !== before;
      if (wrote && !openedChild.current && !backgroundSavePendingFor(routeKey)) {
        const child = takeChildResult();
        // 裏の保存の読み直しを待っている（すぐあとの onBackgroundSaveDone の続きで読み直す）なら、ここでは読み直さない
        // （2つ重ねると、先の返事で、あとの読み直しが丸ごとの読み直しになっていた）
        if (child.closedByPage && child.label && pendingBackgroundRefresh.current === null) refreshData(child.label, false);
        webRef.current?.injectJavaScript('window.__myappRestyleNow && window.__myappRestyleNow(); true;');
      }
      return () => {
        coveredWrites.current = writeCount() - ownWrites.current;
      };
    }, [refreshData, routeKey]),
  );
  // 重ねた画面が保存を裏で続けているあいだは、まだ新しくしない（保存が終わってから。下の onBackgroundSaveDone）
  useFocusEffect(
    useCallback(() => {
      if (backgroundSavePendingFor(routeKey)) return;
      if (!consumeBackgroundRefresh()) refreshAfterChild();
    }, [consumeBackgroundRefresh, refreshAfterChild, routeKey]),
  );
  useEffect(
    () =>
      onBackgroundSaveDone((save, ok) => {
        // 戻った先の画面を閉じて、同じ画面を開き直していた（その保存の途中に読んだので、保存の前のデータかもしれない）。
        // 戻った先の画面と同じに、読み直す（勤務表を閉じてすぐ開き直すと、登録した日が未登録のまま残っていた）
        const reopened = ok && save.parentKey !== routeKey && !!save.parentPage && save.parentPage === screenPage && loadedAt.current >= save.startedAt;
        if (save.parentKey !== routeKey && !reopened) return;
        if (ok) pendingBackgroundRefresh.current = save.label;
        // 失敗した保存の終わりでも、前に終わっていた保存の読み直しが残っていれば、ここで読み直す
        if (navigation.isFocused() && !backgroundSavePendingFor(routeKey)) consumeBackgroundRefresh();
      }),
    [consumeBackgroundRefresh, navigation, routeKey, screenPage],
  );

  // ほかの画面が保存しているあいだは、この画面の「登録」などを待たせる（SAVE_WATCH_JS）。終わったら、待たせていたボタンを押す
  useEffect(() => {
    let busy = false;
    const sync = () => {
      const next = savingElsewhere(routeKey);
      if (next === busy) return;
      busy = next;
      webRef.current?.injectJavaScript(
        next ? 'window.__myappSaveBusy = true; true;' : 'window.__myappSaveBusy = false; window.__myappSaveFree && window.__myappSaveFree(); true;',
      );
      if (next) return;
      setWaitingSave(false);
      // 戻ろうとしていたのに、押し直した「登録」で保存が始まらない（確かめの知らせが出たなど）: 戻るのをやめる
      if (leaveAfterStartRef.current) {
        leaveAfterStartTimer.current = setTimeout(() => {
          // 押し直した「登録」で保存が始まらなかった: 戻るのをやめる。閉じようとしたしるしも外す（シートは残る）
          userClosing.current = false;
          requestLeaveAfterStart(false);
        }, LEAVE_AFTER_START_WAIT_MS);
      }
    };
    sync();
    return subscribeSaves(sync);
  }, [requestLeaveAfterStart, routeKey]);

  // 同じページ（同じ日の勤怠実績登録など）を、ほかの画面が裏で保存しているあいだに開いた。保存する前の中身を見せているので、
  // 入力できないようにして待ち、終わったら新しい中身で開き直す（古い中身のまま「登録」すると、裏の保存を上書きしてしまう）
  const savePageKey = handoff?.params ? `${uri}|${handoff.params}` : null;
  const samePageSaving = useSyncExternalStore(subscribeSaves, () => savingSamePage(savePageKey, routeKey));
  const waitedSamePage = useRef(false);
  useEffect(() => {
    if (samePageSaving) {
      waitedSamePage.current = true;
      return;
    }
    if (!waitedSamePage.current) return;
    waitedSamePage.current = false;
    reloadPage();
  }, [samePageSaving, reloadPage]);

  // 給与・賞与明細: パスワードを Face ID で入れる（明細の画面でなければ何もしない。./usePayslipPassword.ts）
  const payslipPassword = usePayslipPassword(webRef, appId, session?.username ?? '');

  // ログインが切れた（ログイン画面に飛ばされた・401 が返った）。Face ID で入り直せたら、この画面を読み直して続ける。
  // できなければ、アプリ側もログアウトして、ログイン画面に戻す
  // 入り直してすぐ、また切れた（Face ID では入れたのに、この画面ではログインが通らない）ときは、Face ID を出し続けないように止める。
  // 止めたら「開けませんでした」と「もう一度読み込む」を出す。押したら、もう一度だけ入り直す（押すたびに Face ID は1回まで）
  const reauthedAt = useRef(0);
  const handleExpired = () => {
    if (expiredShown.current) return;
    expiredShown.current = true;
    setShown(false); // EZCraft のログイン画面や 401 のページは見せない（読み込み中の印を出しておく）
    if (Date.now() - reauthedAt.current < REAUTH_AGAIN_MS) {
      reauthedAt.current = 0;
      expiredShown.current = false;
      setLaunching(false);
      setFailure({
        icon: 'error-filled',
        title: 'この画面を開けませんでした',
        message: 'ログインし直しても、EZCraft がこの画面を開きませんでした。少し待ってから、もう一度読み込んでください。',
      });
      return;
    }
    reauthenticate().then((result) => {
      if (result.status === 'ok') {
        expiredShown.current = false;
        reauthedAt.current = Date.now();
        reloadPage();
        return;
      }
      // 入り直すときにつながらなかっただけなら、ログインのまま「つながっていません」と「もう一度読み込む」を出す
      // （読み込み直したときにまだ切れていれば、もう一度ここに来る）
      if (result.status === 'offline') {
        expiredShown.current = false;
        setLaunching(false);
        setFailure(describeLoadError(-1009));
        return;
      }
      Alert.alert('ログインが切れました', result.message);
      signOut();
    });
  };

  const openWindow = (targetUrl: string, childHandoff: Handoff | null = null) => {
    // 裏で保存を続けている（見えない）ページは、画面を開かない（使う人が見ているほかの画面の上に、いきなり重ねないように。
    // ページの window.open・別のアプリの画面へ移ろうとしたとき、のどちらからも来る）
    if (inBackground.current) return;
    const next = resolveTarget(targetUrl);
    if (!next) return;
    if (next.kind === 'external') {
      // ほかのサイトは、開いてよいか聞いてから、アプリの外（ブラウザ）で開く（./openOutside.ts）
      confirmOpenOutside(next.url);
      return;
    }
    // この画面の App.data を控えておく（次から近道が、この画面を開かずに行き先を直接開けるように）
    const pageKey = appDataKeyOfUrl(uri);
    if (pageKey && childHandoff?.appData) rememberAppData(pageKey, childHandoff.appData);
    const data = childHandoff ? depositHandoff(childHandoff) : undefined;
    // 近道で押したボタンが開いた画面は、この画面と入れ替える。ふだんは上に重ねる
    const replace = autoClickPending.current;
    if (replace) stopAutoClick();
    if (!replace) {
      openedChild.current = true;
      othersWritesAtOpen.current = writeCount() - ownWrites.current;
    }
    // 近道の途中なら、残りの段と入れておく値を、次の画面に引き継ぐ（引数には書かずに預けて番号だけ渡す。src/shortcuts/launch.ts）。
    // シートの中なら、シートのまま入れ替える
    const rest = replace && autoClick ? autoClick.steps.slice(1) : [];
    const carried = replace && (rest.length > 0 || prefill);
    const orders = carried
      ? { launch: depositLaunch({ steps: rest, ready: '', label: autoClick?.label ?? '', prefill: prefill ?? undefined }) }
      : {};
    const runPath = replace && sheet ? ('/sheet/[app]/[form]' as const) : ('/run/[app]/[form]' as const);
    const href =
      next.kind === 'runapp'
        ? {
            pathname: runPath,
            // 近道で入れ替えるときは、近道が付けた名前（まとめて申請の「（2/3）」など）も引き継ぐ
            params: { app: next.app, form: next.form, q: next.query, data, ...(replace && title ? { title } : {}), ...orders },
          }
        : { pathname: '/page' as const, params: { path: next.path, app: appId, data } };
    if (replace) {
      // 近道の途中でも、この画面がもう前に出ていない（使う人がほかの画面へ移った）なら、入れ替えない
      // （router.replace は、いちばん上の画面を入れ替えるので、移った先の画面を入れ替えてしまう）
      if (navigation.isFocused()) {
        replacedRef.current = true;
        router.replace(href);
      } else setLaunching(false); // 入れ替えないなら、「開いています」の覆いを外す（待たせない）
      return;
    }
    router.push(href);
  };

  // ヘッダー。保存の一歩ごとに作り直さないように、変わるものだけで作る（作り直すたびに、ヘッダーが描き直される）
  const screenOptions = useMemo(
    () => ({
      // ページが名前を知らせてきたら（勤務表の「集計」タブなど）、それを出す
      title: heading || title || pageTitle,
      // ページの中でダイアログやシートが開いているあいだは、上のヘッダーも、ページの後ろと同じだけ暗くする
      // （ページの暗い面はヘッダーの下からしか届かないので、ヘッダーだけ明るく浮いて見えないように）
      headerStyle: { backgroundColor: modalOpen ? dimmed(c.background) : c.background },
      headerTitleStyle: { color: modalOpen ? dimmed(c.text) : c.text },
      // 保存のあいだは、iOS の横へのスワイプでは戻らない（上の usePreventRemove）。
      // 裏で続けられるときは、保存の知らせの上で右へなぞると戻る（SaveProgress の onLeave）
      gestureEnabled: !busy,
      // 裏で続けられるときは、保存のあいだの ‹ を、同じ見た目のボタンに替える（押したら、アプリが自分で戻る）。
      // 保存が終わったら、いつもの ‹ に戻す（options は前の値に重ねられるので、undefined で消す）。
      // シートでは headerLeft を渡さない: 渡すと（undefined でも）、レイアウトが決めた左上の ×（まとめて申請の残りもやめる）を
      // 消してしまい、iOS では閉じるボタンがなくなっていた（2026-11-22。src/app/(app)/_layout.tsx の sheet/[app]/[form]）
      ...(sheet
        ? {}
        : {
            headerLeft:
              busy && canLeave
                ? () => (
                    <Pressable onPress={leaveDuringSave} accessibilityRole="button" accessibilityLabel="戻る" hitSlop={8}>
                      <Icon name="back" size={20} weight="semibold" tintColor={c.text} />
                    </Pressable>
                  )
                : undefined,
          }),
    }),
    [heading, title, pageTitle, modalOpen, c, busy, canLeave, leaveDuringSave, sheet],
  );

  // ページに入れるスクリプト（合わせて 700KB ほどになる）。中身が変わるときだけ作り直す。
  // 保存の一歩ごとなど、この画面は何度も描き直されるので、そのたびに大きな文字をつなぎ直さないように。
  // 1本ずつ囲んでつなぐ（1本が例外を出しても、ほかは動く。src/webview/page/bridgeJs.ts の joinScripts）
  const background = c.background;
  const beforeLoadJs = useMemo(
    () =>
      joinScripts([
        // 開発中だけ: ページの通信を1回ずつ Metro のログに出す（保存の遅さを調べるため。src/webview/page/bridgeJs.ts の NET_TRACE_JS）
        __DEV__ ? NET_TRACE_JS : '',
        bootJs(BACKGROUNDS),
        textScaleJs(textPercent, PAGE_TEXT_BY_CSS),
        HISTORY_WATCH_JS,
        openerStubJs(handoff),
        prefillJs(prefill),
        initAppJs(initApp),
        PASSPHRASE_KEEP_JS,
        refModeJs(refModes),
        queryPlanJs(queryPlan),
        healthFlagJs(HEALTH, healthSourceName()),
      ]),
    [handoff, prefill, initApp, refModes, queryPlan, textPercent],
  );
  // 開いたまま文字の大きさの設定を変えたとき（設定から戻ってきたとき）は、読み直さずに、いまのページに入れ直す
  const textPercentShown = useRef(textPercent);
  useEffect(() => {
    if (textPercentShown.current === textPercent) return;
    textPercentShown.current = textPercent;
    webRef.current?.injectJavaScript(textScaleJs(textPercent, PAGE_TEXT_BY_CSS));
  }, [textPercent]);
  const firstStep = autoClick && autoClick.steps.length > 0 ? autoClick.steps[0] : null;
  const readyKey = autoClick?.ready ?? '';
  const afterLoadJs = useMemo(
    () =>
      joinScripts([
        safeAreaJs(insets.bottom),
        BRIDGE_JS,
        SAVE_WATCH_JS,
        buildSkinScript(appId),
        firstStep && autoClickOn ? autoClickJs(firstStep, readyKey) : '',
        restoreScrollJs(restoreTo),
      ]),
    [insets.bottom, appId, firstStep, readyKey, autoClickOn, restoreTo],
  );
  const source = useMemo(() => ({ uri }), [uri]);
  const webStyle = useMemo(() => [styles.web, { backgroundColor: background }], [background]);

  return (
    <>
      <Stack.Screen options={screenOptions} />
      {/* 保存を裏で続けるあいだは、ページを画面の後ろの置き場へ移す（読み込み直さない。src/components/SavePark.tsx） */}
      <Parkable parked={parked} style={styles.web}>
        <WebView
          ref={webRef}
          key={reloadKey}
          source={source}
          style={webStyle}
          sharedCookiesEnabled // iOS: アプリの fetch が保存した Cookie（ログイン）を WebView でも使う
          // 余白の自動調整はしない。ヘッダーは塗ってあり、WebView はその下から始まる（src/app/(app)/_layout.tsx）。
          // 自動にすると、ページの長さによって画面の下（ホームに戻るバー）のぶんを引いたり引かなかったりして、
          // 下に固定したボタンの位置がずれる。下の余白は、ページの側で --myapp-safe-bottom を使って空ける
          contentInsetAdjustmentBehavior="never"
          // 画面の端で引っぱっても、外（何もないところ）を出さない。横のスクロールは、ページの側で画面の幅に切る（ezcraftSkin の BASE_CSS）
          bounces={false}
          overScrollMode="never"
          injectedJavaScriptBeforeContentLoaded={beforeLoadJs}
          textZoom={textPercent} // Android: ページの文字の大きさ（iPhone では使われない。src/platform/webText.ts）
          injectedJavaScript={afterLoadJs}
          // iOS では onMessage を渡さないと injectedJavaScript が実行されない（react-native-webview の既知の動き）
          // 画面全体は、会社のサイトのページだけを出す。ほかのサイトへのリンクは、アプリの外（Safari）で開く
          // （アプリが入れる仕組みとデータが、ほかのサイトに渡らないように。src/webview/origin.ts）。
          // どの URL も下の判定に通す（originWhitelist の既定は http・https だけで、電話・ほかのアプリのリンクなどは、判定に来ずに
          // WebView が聞かずにアプリの外で開いていた。枠の中の data: などは、開けずに止められていた）
          originWhitelist={ALL_URLS}
          onShouldStartLoadWithRequest={(req) => {
            // この画面の中で、ほかのアプリの画面（/runapp/<ほかのアプリ>/）へ移ろうとした。この画面のまま移すと、
            // ほかのアプリのページが、この画面のアプリとして知らせを送れてしまう（src/webview/origin.ts）。新しい画面として重ねて開く
            if (leavesForOtherApp(uri, req.url, req.isTopFrame)) {
              openWindow(req.url);
              return false;
            }
            if (mayNavigate(req.url, req.isTopFrame)) return true;
            confirmOpenOutside(req.url);
            return false;
          }}
          onMessage={(e) => {
            // 知らせは、会社のサイトのページから来たものだけを受け付ける
            if (!isServerUrl(e.nativeEvent.url)) return;
            const parsed = parseBridgeMessage(e.nativeEvent.data);
            // 知らせを送ってきたページが、この画面のアプリのページか（信じてよいのは、ページが変えられない「この画面を開いた URL」の
            // アプリだけ。送ってきたページの URL は書き換えられるので、それと一致したときだけ。src/webview/origin.ts）
            const trustedApp = trustedSenderApp(uri, e.nativeEvent.url);
            // アプリごとの知らせ（歩数・申請・勤務表の状態・明細のパスワード）は、そのアプリの画面のページからだけ受け付ける
            // （src/webview/bridge.ts の allowedFrom）。
            // 裏で保存を続けている（見えない）ページからは、画面を開く知らせ（別の画面・ファイル・まとめて申請）を受け付けない
            // （使う人が見ているほかの画面の上に、いきなり重ねないように。保存のあとの申請は、apply が知らせのボタンに預ける）
            const opensScreen = parsed?.type === 'open' || parsed?.type === 'file' || parsed?.type === 'applyQueue';
            const message = parsed && allowedFrom(parsed, trustedApp) && !(opensScreen && inBackground.current) ? parsed : null;
            if (message?.type === 'scroll') scroll.current = { y: message.y, target: message.target };
            if (message?.type === 'ready') {
              setShown(true);
              payslipPassword.onPageReady();
              // 開発中だけ: 整うまでの時間の内訳を出す。整ったあとに続く読み込みも数えるため、少し待ってから集める
              if (__DEV__ && perfMarks.current.readyAt === 0) {
                perfMarks.current.readyAt = Date.now();
                setTimeout(() => webRef.current?.injectJavaScript(PERF_REPORT_JS), PERF_SETTLE_MS);
              }
            }
            if (message?.type === 'perf' && __DEV__ && !perfMarks.current.reported) {
              perfMarks.current.reported = true;
              console.log(describePagePerf(message, perfMarks.current, heading || title || pageTitle || uri));
            }
            if (message?.type === 'pwFaceId') payslipPassword.fillPassword();
            if (message?.type === 'pwTyped') payslipPassword.notePasswordTyped(message.value);
            if (message?.type === 'dirty') markDirty(message.on);
            if (message?.type === 'modal') {
              setModalOpen(message.open);
              // 保存の途中でページが開いた確かめのダイアログ（残業申請の「承認者確認フォーム」など）に答えた:
              // 保存はここから続くので、「保存しています」を出し直す（ダイアログを開いていた時間は数えない）
              if (!message.open && savingRef.current) updateSaving((run) => ({ ...run, startedAt: Date.now(), lastAt: Date.now() }));
            }
            // 時刻のダイヤルを回したときの、カチッという小さな手ごたえ（iOS の時刻の選び方と同じ）
            if (message?.type === 'tick') Haptics.selectionAsync().catch(() => {});
            // ページが作った PDF・CSV・Excel（./receivePageFile.ts）。明細なら、見せる前に Face ID で覚えるか聞く
            if (message?.type === 'file') {
              receivePageFile(message, title || pageTitle || 'ファイル', payslipPassword.payslip ? payslipPassword.afterPayslipOpened : undefined);
            }
            if (message?.type === 'title') setHeading(message.text);
            // ページが、読み込まずにアドレスだけ変える・変えた。その URL への読み込みの始まりは、片づけない（上の SAME_DOC_WAIT_MS）。
            // 変えたあとの知らせ（moved。# の付け替え・戻る進む）も、いまのページの URL を覚え直したうえで、始まりと見比べる
            // （Android は、知らせより先にも後にも、始まりを知らせてくる。後に来たとき、覚え直した URL と同じなので読み込みと見誤る）
            // ただし、始まりをもう受け取っていた（いまの URL がもうそれ）なら入れない（iOS は始まりが先。残すと、そのすぐあとの
            // 同じ URL の本当の読み直しを見逃す）
            if (message?.type === 'urlChange') {
              const handled = message.moved && (docUrl.current === message.url || loadReset.current?.url === message.url);
              docUrl.current = message.url;
              const fresh = sameDocUrls.current.filter((u) => Date.now() - u.at < SAME_DOC_KEEP_MS);
              sameDocUrls.current = handled ? fresh : [...fresh, { url: message.url, at: Date.now() }];
              if (loadReset.current?.url === message.url) {
                clearTimeout(loadReset.current.timer);
                loadReset.current = null;
              }
            }
            // Walk the Talk: 歩数の登録の欄に入れる、端末の歩数（初めてなら、端末が読んでよいかを聞く）
            if (message?.type === 'steps') {
              const { id, day } = message;
              // 未来の日・古すぎる日は、読まずに「読めなかった」と答える（ページは返事を待っているので、答えはする）
              (stepsDayAllowed(day) ? stepsOn(day) : Promise.resolve(null)).then((steps) => webRef.current?.injectJavaScript(stepsReplyJs(id, steps)));
            }
            // 開発中だけ: EZCraft の画面が変わって、見た目の直しが効かなくなった部品がある（黄色い知らせで気づけるように）
            if (message?.type === 'skinMissing' && __DEV__) {
              console.warn(
                `[見た目] ${message.form} に、見た目を直している部品が ${message.ids.length} 個見つかりません。EZCraft の画面が変わったかもしれません: ${message.ids.join(', ')}`,
              );
            }
            if (message?.type === 'childRefreshed') {
              if (!message.ok && __DEV__) console.log('[読み直し] データだけ読み直せなかったので、丸ごと');
              if (refreshWait.current) {
                clearTimeout(refreshWait.current);
                refreshWait.current = null;
                if (!message.ok && refreshMayReload.current) reloadPage();
              }
            }
            if (message?.type === 'write') {
              noteWrite(message.label);
              ownWrites.current += 1;
              if (message.label) lastWriteLabel.current = message.label;
            }
            if (message?.type === 'net' && __DEV__) console.log(describeNet(message, heading || title || pageTitle || uri));
            if (message?.type === 'pageLog' && __DEV__) console.log(`[ページ:${message.level}] ${message.text}`);
            // 保存の進み具合（bridgeJs.ts の 9）
            if (message?.type === 'saveStart') {
              if (__DEV__) console.log(`[保存] 始まった ${clockOf(Date.now())}「${lastWriteLabel.current}」`);
              // 裏で続けている画面が、前の保存のあと、続けてもう1回保存を始めた（2回に分けて確定するフォームなど）。
              // 「ページが閉じるのを待つ」タイマーを止める（止めないと、2回目の途中でページを消し、書きかけのやりとりが残る）。
              // 2回目が終わったら、finishSave がまた待ち始める
              if (inBackground.current && backgroundWait.current) {
                clearTimeout(backgroundWait.current);
                backgroundWait.current = null;
              }
              const key = saveKey(uri, lastWriteLabel.current);
              const at = Date.now();
              const size = saveSizeOf(key);
              saveLog.current = [];
              setWaitingSave(false);
              // 前の保存を待っているあいだに戻ろうとしていた: 始まったら戻る（裏で続けられなければ、終わってから戻る）
              const leave = leaveAfterStartRef.current;
              if (leave) requestLeaveAfterStart(false);
              updateSaving({ key, startedAt: at, writes: 0, steps: 0, size, backAfter: leave && !canLeave, lastAt: at });
              beginSave(routeKey, heading || title || pageTitle || '保存', savingText(0, size), lastWriteLabel.current, savePageKey);
              if (leave && canLeave) moveToBackground();
            }
            if (message?.type === 'saveStep') {
              const { cmd, ms, writes, steps } = message;
              saveLog.current.push({ cmd, ms });
              updateSaving((run) => ({ ...run, writes, steps, lastAt: Date.now() }));
              updateSave(routeKey, savingText(writes, savingRef.current?.size ?? null));
            }
            if (message?.type === 'saveWait') {
              // ほかの画面の保存が、知らせが届く前に終わっていた（終わりの合図とすれ違った）。待たずに、押し直してもらう
              // （ページの __myappSaveFree は、待たせたボタンを1回だけ押すので、もう一度呼んでもよい）
              if (savingElsewhere(routeKey)) setWaitingSave(true);
              else webRef.current?.injectJavaScript('window.__myappSaveBusy = false; window.__myappSaveFree && window.__myappSaveFree(); true;');
            }
            if (message?.type === 'saveError') {
              saveErrorText.current = message.text;
              if (failedInBackground.current) completeBackground(false);
            }
            if (message?.type === 'saveEnd') finishSave(message);
            if (message?.type === 'close') close();
            if (message?.type === 'open') openWindow(message.url, message.handoff);
            if (message?.type === 'apply') apply(message.form, message.prefill, message.auto);
            // 画面の定義と参照モードの返事の控えは、この画面のアプリのページが、そのアプリのものとして送ってきたものだけ
            // （ほかのアプリの画面の動きを、ページに書き換えさせない。控えた定義は、次にその画面を開いたときに、そのまま動く。
            // src/webview/refModeCache.ts）
            if (message?.type === 'refMode' && trustedApp) {
              rememberRefMode(trustedApp, message.key, { text: message.text, type: message.contentType });
            }
            // 開いたときに出た SQL の並び。この画面のページ（開いた URL と同じ画面）が知らせたものだけ覚える
            // （同じアプリのほかの画面へ移ったあとの並びを、この画面のものとして覚えないように）
            if (message?.type === 'queryPlan' && trustedApp && sameForm(uri, e.nativeEvent.url)) rememberQueryPlan(screenPage, message.sqls);
            if (message?.type === 'initApp' && trustedApp && message.app.toLowerCase() === trustedApp.toLowerCase()) {
              rememberInitApp({ app: message.app, form: message.form }, message.id, message.text);
            }
            if (message?.type === 'attendanceDays') noteAttendanceDays(message.month, message.days);
            if (message?.type === 'applyQueue' && startApplyQueue(message.form, message.items)) {
              // 申請して戻ってきたら、この画面（勤務表）を読み直す
              openedChild.current = true;
              othersWritesAtOpen.current = writeCount() - ownWrites.current;
            }
          }}
          onLoadStart={(e) => {
            // ページを読み込まずに、アドレスだけ変わった（# のあとだけ・ページが知らせた pushState）なら、何も切れていない。
            // Android は、これも読み込みの始まりとして知らせてくる（doUpdateVisitedHistory）
            const url = e.nativeEvent.url;
            if (onlyHashChanged(docUrl.current, url)) {
              docUrl.current = url;
              return;
            }
            const known = sameDocUrls.current.findIndex((u) => u.url === url && Date.now() - u.at < SAME_DOC_KEEP_MS);
            if (known >= 0) {
              sameDocUrls.current.splice(known, 1); // 1回だけ使う（同じ URL への、あとの本当の読み込みを見逃さない）
              docUrl.current = url;
              return;
            }
            // 開発中だけ: 測り終えた画面がページを読み直したら、そこから測り直す
            if (__DEV__) {
              const marks = perfMarks.current;
              if (marks.reported) perfMarks.current = { mountAt: Date.now(), loadStartAt: Date.now(), readyAt: 0, reported: false };
              else if (marks.loadStartAt === 0) marks.loadStartAt = Date.now();
            }
            if (loadReset.current) clearTimeout(loadReset.current.timer);
            loadReset.current = {
              url,
              timer: setTimeout(() => {
                loadReset.current = null;
                // 読み直したら、ダイアログは閉じていて、保存も終わっている（保存の途中なら、切れている）。入力も残っていない
                setModalOpen(false);
                markDirty(false);
                setWaitingSave(false);
                userClosing.current = false; // 読み直したページは、閉じようとしていた保存の続きではない
                if (savingRef.current) {
                  updateSaving(null);
                  // 確定（commit）まで届いていたかもしれないので、結果が分からなかったとして片づける。
                  // 見えている画面でも、覆いが黙って消えると、できたのか分からず押し直して二重になる（返事が止まったときと同じ知らせ）
                  if (inBackground.current) completeBackground(false, true);
                  else {
                    endSave(routeKey, false);
                    saveResultHaptic(false);
                    Alert.alert(SAVE_OUTCOME_UNKNOWN_HERE.title, SAVE_OUTCOME_UNKNOWN_HERE.message);
                  }
                }
              }, SAME_DOC_WAIT_MS),
            };
          }}
          // 読み直したページにも、ほかの画面が保存しているかを伝えておく
          onLoadEnd={(e) => {
            docUrl.current = e.nativeEvent.url;
            loadedAt.current = Date.now();
            if (savingElsewhere(routeKey)) webRef.current?.injectJavaScript('window.__myappSaveBusy = true; true;');
          }}
          // 読み込めなかった（電波がない・サーバーにつながらない）。WebView が出す英語の開発者向けの文の代わりに、
          // 分かる言葉と「もう一度読み込む」を出す。取り消された読み込み（次のページへ移ったなど）は失敗ではない
          onError={(e) => {
            e.preventDefault();
            const { code, description } = e.nativeEvent;
            if (isIgnorableLoadError(code, description)) return;
            setLaunching(false);
            setFailure(describeLoadError(code, description));
          }}
          // サーバーが「中で問題が起きた」と答えた（HTTP 500 番台）。4xx は EZCraft が自分の画面で知らせるので、そのまま見せる
          onHttpError={(e) => {
            const status = e.nativeEvent.statusCode;
            // ログインが切れていると、EZCraft はアプリの画面の代わりに「401 Authorization Required」を返す
            if (status === 401) {
              handleExpired();
              return;
            }
            if (status < 500) return;
            setLaunching(false);
            setFailure({
              icon: 'server-error',
              title: 'サーバーで問題が起きています',
              message: `少し待ってから、もう一度読み込んでください（HTTP ${status}）。`,
            });
          }}
          // メモリが足りなくなると、裏に回したページの中身を OS が捨てることがある（そのままだと真っ白）。
          // iPhone は onContentProcessDidTerminate、Android は onRenderProcessGone で知らせてくる（どちらも同じ扱い）
          onContentProcessDidTerminate={onPageProcessGone}
          onRenderProcessGone={onPageProcessGone}
          onOpenWindow={(e) => openWindow(e.nativeEvent.targetUrl)} // target="_blank" のリンクなど
          onNavigationStateChange={(nav) => {
            // ログイン画面に飛ばされた = ログインが切れた
            if (pathOf(nav.url).startsWith('/login')) {
              handleExpired();
              return;
            }
            // ページの名前（「〇〇 - EZCraft」）から、末尾の「 - EZCraft」を外してヘッダーに出す
            const name = (nav.title ?? '').replace(/\s*-\s*EZCraft$/, '');
            if (name && name !== 'EZCraft' && !name.startsWith('http')) setPageTitle(name);
          }}
        />
      </Parkable>
      {/* 置き場へ移したあと（裏で続けている保存）は、上の知らせが進み具合を出すので、ここでは出さない。
          保存の途中でページがダイアログを開いたとき（残業申請の「承認者確認フォーム」など）も出さない。
          ページはダイアログの答え（「申請」など）を待っていて、この知らせはページを押せなくするので、
          出したままだと答えられず、EZCraft が 1 分ほどで保存を取り消すまで「保存しています」のまま止まる（2026-11-21 に測った） */}
      {saving ? (
        !parked &&
        !modalOpen && (
          <SaveProgress
            startedAt={saving.startedAt}
            writes={saving.writes}
            steps={saving.steps}
            size={saving.size}
            backAfter={saving.backAfter}
            onLeave={canLeave ? leaveDuringSave : undefined}
          />
        )
      ) : waitingSave ? (
        <SaveProgress
          startedAt={0}
          writes={0}
          steps={0}
          size={null}
          backAfter={leaveAfterStart}
          waiting="turn"
          onLeave={canLeave ? leaveDuringSave : undefined}
        />
      ) : (
        samePageSaving && <SaveProgress startedAt={0} writes={0} steps={0} size={null} backAfter={false} waiting="samePage" />
      )}
      {/* ページが整うまで（近道でメニューを開いているあいだは、下の「〜を開いています」を出す） */}
      {!shown && !launching && (
        <View style={[StyleSheet.absoluteFill, styles.booting, { backgroundColor: c.background }]} pointerEvents="none">
          <ActivityIndicator color={c.textSecondary} />
        </View>
      )}
      {launching && (
        <View style={[StyleSheet.absoluteFill, styles.launching, { backgroundColor: c.background }]}>
          <ActivityIndicator color={c.textSecondary} />
          <Text style={[styles.launchingText, { color: c.textSecondary }]}>
            {autoClick?.label ? `${autoClick.label}を開いています` : '開いています'}
          </Text>
        </View>
      )}
      {failure && (
        <View style={[StyleSheet.absoluteFill, styles.failure, { backgroundColor: c.background }]}>
          <Icon name={failure.icon} size={44} tintColor={c.textSecondary} />
          <Text style={[styles.failureTitle, { color: c.text }]} accessibilityRole="header">
            {failure.title}
          </Text>
          <Text style={[styles.failureMessage, { color: c.textSecondary }]}>{failure.message}</Text>
          <GlassButton onPress={reloadPage} accessibilityLabel="もう一度読み込む" style={styles.failureButton}>
            <Text style={[styles.failureButtonText, { color: c.onAccent }]}>もう一度読み込む</Text>
          </GlassButton>
        </View>
      )}
    </>
  );
}

/** Face ID で入り直してから、これより早くまた切れたら、入り直しても開けない画面とみなす（Face ID を出し続けない） */
const REAUTH_AGAIN_MS = 60_000;

/** 端末の歩数の記録から歩数を読めるか（開発ビルドで、ヘルスケア・ヘルスコネクトが使える端末） */
const HEALTH = healthAvailable();

const styles = StyleSheet.create({
  web: {
    flex: 1,
  },
  booting: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  launching: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  launchingText: {
    fontSize: 15,
  },
  failure: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  failureTitle: {
    marginTop: 4,
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  failureMessage: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  failureButton: {
    marginTop: 12,
    alignSelf: 'stretch',
  },
  failureButtonText: {
    fontSize: 17,
    fontWeight: '600',
  },
});

/**
 * 保存の結果を、手ごたえでも知らせる（画面がついたまま別の所を見ていても、終わった・失敗したと気づけるように）。
 * 失敗と結果不明は Error、成功は Success。鳴らせない端末でも、保存には関わらない
 */
function saveResultHaptic(ok: boolean): void {
  Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
}

/** 2つの URL が、同じアプリの同じ画面（/runapp/<アプリ>/<画面>/）か */
function sameForm(a: string, b: string): boolean {
  const x = runappOf(a);
  const y = runappOf(b);
  return !!x && !!y && x.app.toLowerCase() === y.app.toLowerCase() && x.form.toLowerCase() === y.form.toLowerCase();
}

/** この URL の画面の定義の控え（なければ null） */
function cachedInitApp(uri: string): { app: string; form: string; id: string; text: string } | null {
  const form = initAppFormOfUrl(uri);
  const cached = form ? recallInitApp(form) : null;
  return form && cached ? { ...form, ...cached } : null;
}


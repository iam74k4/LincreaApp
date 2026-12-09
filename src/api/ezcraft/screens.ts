// 内部の口の読み取りを、どの実行画面のものとしてするか（サーバーは Referer の実行画面を見る。src/api/ezcraft/session/client.ts）。
// ページが同じ表を読んでいる画面を選ぶ。ID は EZCraft のアプリと画面の ID（マイアプリの一覧の logicName・formName と同じもの）。
import type { RunScreen } from './session/client';

/** 勤怠 TiMS の最初の画面（休日の表 s_holiday を読む） */
export const TIMS_TOP: RunScreen = { app: 'L_Tims', form: 'frmLTiMSTop' };
/** 健康診断のメイン画面（予約・受診の小さな画面も、この画面の中で開く） */
export const HEALTH_MAIN: RunScreen = { app: 'L_HealthCare', form: 'L_HealthCare_Main' };
/** 資格取得者の検索 */
export const ITEE_MAIN: RunScreen = { app: 'L_ITEE', form: 'LIT_main' };

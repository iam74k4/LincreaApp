// 内部の口の読み取りを、どの実行画面のものとしてするか（サーバーは Referer の実行画面を見る。src/api/ezcraft/session/client.ts）。
// ページが同じ表を読んでいる画面を選ぶ。ID は EZCraft のアプリと画面の ID（マイアプリの一覧の logicName・formName と同じもの）。
import type { RunScreen } from './session/client';

/** 勤怠 TiMS の最初の画面（休日の表 s_holiday を読む） */
export const TIMS_TOP: RunScreen = { app: 'L_Tims', form: 'frmLTiMSTop' };
/** 健康診断のメイン画面（予約・受診の小さな画面も、この画面の中で開く） */
export const HEALTH_MAIN: RunScreen = { app: 'L_HealthCare', form: 'L_HealthCare_Main' };
/** 資格取得者の検索 */
export const ITEE_MAIN: RunScreen = { app: 'L_ITEE', form: 'LIT_main' };
/** 勤怠 TiMS の勤怠管理（勤務表）・勤怠実績登録（日の登録）・プロジェクトの選択 */
export const TIMS_ATTENDANCE: RunScreen = { app: 'L_Tims', form: 'frmAttendance' };
export const TIMS_DAY: RunScreen = { app: 'L_Tims', form: 'frmAttendanceDtl' };
export const TIMS_PROJECT: RunScreen = { app: 'L_Tims', form: 'frmSelProj' };
/** 勤怠 TiMS の勤怠申請（入口）と、申請の種類ごとの画面（frmApply_zangyo など） */
export const TIMS_APPLY: RunScreen = { app: 'L_Tims', form: 'frmApply' };
export function timsApplyForm(formId: string): RunScreen {
  if (!/^frmApply_\w+$/.test(formId)) throw new Error('申請の画面の ID が正しくありません');
  return { app: 'L_Tims', form: formId };
}
/** 給与・賞与明細（一覧・明細・源泉徴収票・見た記録） */
export const PAYSLIP_MAIN: RunScreen = { app: 'L_Payslip', form: 'LP_main' };
/** 住民税の通知書 */
export const JUMINZEI_MAIN: RunScreen = { app: 'L_Payslip_Juminzei', form: 'LPJZ_Main' };
/** Walk the Talk（メイン・歩数の記録・歩数入力・目標歩数の設定・ランキング） */
export const WALK_MAIN: RunScreen = { app: 'YIF_walk_the_talk', form: 'mainMenu_id_2026Walk' };
export const WALK_CALENDAR: RunScreen = { app: 'YIF_walk_the_talk', form: 'stepCount_id_2026Walk' };
export const WALK_ENTRY: RunScreen = { app: 'YIF_walk_the_talk', form: 'weeklyStepCount_id_2026Walk' };
export const WALK_GOAL: RunScreen = { app: 'YIF_walk_the_talk', form: 'stepGoalSet_id_2026Walk' };
export const WALK_RANKING: RunScreen = { app: 'YIF_walk_the_talk', form: 'ranking_id_2026Walk' };

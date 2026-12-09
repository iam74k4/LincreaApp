// 内部の口の読み取りを、どの実行画面のものとしてするか（サーバーは Referer の実行画面を見る。src/api/ezcraft/session/client.ts）。
// ページが同じ表を読んでいる画面を選ぶ。ID は EZCraft のアプリと画面の ID（マイアプリの一覧の logicName・formName と同じもの）。
import type { RunScreen } from './session/client';

/** 勤怠 TiMS の最初の画面（休日の表 s_holiday を読む） */
export const TIMS_TOP: RunScreen = { app: 'L_Tims', form: 'frmLTiMSTop' };

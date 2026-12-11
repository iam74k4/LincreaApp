// マイアプリの上に出す近道。よく使う画面へ、アプリの最初の画面を飛ばして直接行く。
// 使えるアプリ（マイアプリにあって稼働中のもの）の近道だけを出す。
import type { Href } from 'expo-router';

import type { IconName } from '../platform/icons';

export type Shortcut = {
  key: string;
  /** 近道の名前と、その説明（説明は画面には出さず、読み上げのヒントに使う） */
  title: string;
  /** 「よく使う」のアイコンの下に出す短い名前（なければ title） */
  short?: string;
  subtitle: string;
  icon: IconName;
  /** この近道を出すのに要るアプリ（アプリケーション ID） */
  app: string;
  /** 開く画面 */
  route: Href;
};

export const SHORTCUTS: Shortcut[] = [
  {
    key: 'tims-attendance',
    title: '勤務表',
    subtitle: '毎日の登録',
    icon: 'calendar-clock',
    app: 'L_Tims',
    route: '/tims',
  },
  {
    key: 'tims-overtime',
    title: '残業申請',
    subtitle: '今日の残業を申請',
    // 勤怠 TiMS（時計と人）と見分けがつくよう、残業はタイマー
    icon: 'timer',
    app: 'L_Tims',
    route: { pathname: '/tims/apply/new', params: { form: 'frmApply_zangyo' } },
  },
  {
    key: 'tims-paid-leave',
    title: '有給休暇申請',
    // 隣の「残業申請」と同じ形の名前（「有給休暇」だけだと、申請なのか残りを見るのかが分からない）
    short: '有給申請',
    subtitle: '申請と残り日数',
    icon: 'sun-beach',
    app: 'L_Tims',
    route: { pathname: '/tims/apply/new', params: { form: 'frmApply_yukyu' } },
  },
  {
    key: 'tims-apply',
    // 開く画面の名前と同じ
    title: '各種申請',
    subtitle: 'ほかの申請・状況',
    icon: 'document-add',
    app: 'L_Tims',
    route: { pathname: '/tims', params: { tab: 'apply' } },
  },
];

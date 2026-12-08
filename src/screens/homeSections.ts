// 新しいホームの入口（勤怠・申請・明細・健康・その他）。入口の先の画面は、段階 3〜9 で作る（docs/native-architecture.md）。
import type { IconName } from '../platform/icons';

export type HomeSection = {
  key: 'attendance' | 'apply' | 'payslip' | 'health' | 'more';
  title: string;
  icon: IconName;
  /** 入口の先で、何ができるようになるか（まだ作っていない画面で出す） */
  summary: string;
};

export const HOME_SECTIONS: readonly HomeSection[] = [
  { key: 'attendance', title: '勤怠', icon: 'clock-person', summary: '勤務表の月・日の登録・集計・工数' },
  { key: 'apply', title: '申請', icon: 'document-add', summary: '残業・休暇などの申請と、承認' },
  { key: 'payslip', title: '明細', icon: 'yen', summary: '給与・賞与の明細と、住民税の通知書' },
  { key: 'health', title: '健康', icon: 'heart', summary: '健康診断と、歩数（Walk the Talk）' },
  { key: 'more', title: 'その他', icon: 'more', summary: '資格取得者の検索など' },
];

export function homeSectionOf(key: string | undefined): HomeSection | null {
  return HOME_SECTIONS.find((s) => s.key === key) ?? null;
}

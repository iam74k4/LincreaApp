// 勤怠 TiMS の勤務表・申請・承認で使う形。どの外部 API から読んでも、この形に直してから渡す
// （いまは EZCraft の内部の口。src/api/ezcraft/tims/）。
//
// 日付は 'YYYY-MM-DD'、年月は 'YYYY-MM'。時刻と時間は 0:00 からの分の数（ページの表と同じ。0 は「空」）。
import type { Approver, Employee } from './employee';

/** 勤怠の社員（社員の表の行に、勤怠の決まりで使う欄を足したもの） */
export type TimsPerson = Employee & {
  email: string;
  /** 退職日（なければ null） */
  retireDate: string | null;
  /** システムを使い始めた日（この日より前は登録・申請できない） */
  useStartDate: string | null;
  /** 勤怠の管理者 */
  isAdmin: boolean;
  /** 全社員のデータを見られる人（data_auth が ALL） */
  dataAll: boolean;
  /** ほかの人の承認者になっているか（管理者も） */
  isApprover: boolean;
};

/** 休憩・休暇の区間（分） */
export type Span = { from: number; to: number };

/** 1日の勤務（t_attendance の行） */
export type DayRecord = {
  date: string;
  workType: string;
  start: number;
  end: number;
  /** 休憩 1〜4（空の組は 0, 0） */
  breaks: Span[];
  leave1: string;
  leave1Span: Span;
  leave2: string;
  leave2Span: Span;
  workMinutes: number;
  overMinutes: number;
  /** 所定休日・法定休日に働いた時間 */
  holidayWork1: number;
  holidayWork2: number;
  /** 深夜割増 1（0〜5 時）・2（22〜24 時） */
  night1: number;
  night2: number;
  isLate: boolean;
  isEarlyLeave: boolean;
  isHolidayWork: boolean;
  remarks: string;
  /** その日の工数にテレワークの行があるか */
  telework: boolean;
};

/** 工数の1行（t_attd_work_details） */
export type ProjectLine = {
  projectNo: string;
  projectName: string;
  contentId: string;
  contentName: string;
  telework: boolean;
  minutes: number;
  remark: string;
};

/** 申請の状態 */
export type ApplyStatus = '申請中' | '承認済' | '却下' | '取消' | '';

/** 勤怠の申請（t_work_apply の行） */
export type WorkApply = {
  applyNo: number;
  /** 申請日時（'YYYY-MM-DD' と 'HH:MM'） */
  applyDate: string;
  applyTime: string;
  empNo: string;
  empName: string;
  /** 申請区分（残業・有休・振休 など。ページの apply_tp） */
  kind: string;
  title: string;
  from: string;
  to: string | null;
  /** 振休・代休の休日出勤日 */
  transferDate: string | null;
  /** 時刻（分。ないときは 0） */
  tmFrom: number;
  tmTo: number;
  reason: string;
  remarks: string;
  status: ApplyStatus;
  approver1: Approver | null;
  approve1Date: string | null;
  approver2: Approver | null;
  approve2Date: string | null;
  comment: string;
  workType: string;
  deptCode: string;
  deptName: string;
};

/** 月の集計（t_attd_mon の行）と、勤務表の申請の状態 */
export type MonthSummary = {
  /** 行があるか（まだ1日も登録していない月はない） */
  exists: boolean;
  applyNo: number;
  applyDate: string;
  applyTime: string;
  status: ApplyStatus;
  approver1: Approver | null;
  approve1Date: string | null;
  approver2: Approver | null;
  approve2Date: string | null;
  comment: string;
  empClass: string;
  deptId: string;
  deptName: string;
  /** 集計の数（列の名前 → 値。日数は日、時間は分） */
  numbers: Record<string, number>;
};

/** 勤務表の1日の見え方 */
export type DayTone = 'off' | 'spOff' | 'none' | 'holidayWork' | 'over' | 'leave' | 'normal' | 'special' | 'retired';

/** 勤務表の1日 */
export type CalendarDay = {
  date: string;
  workType: string;
  /** 休日（土日・祝日・会社の休日） */
  offDay: boolean;
  /** 平日だが勤務体系で休み（週休3日など） */
  spOffDay: boolean;
  registered: boolean;
  /** 状態の文（未登録・通常勤務・残業 1:30・有休 など。末尾の (遅) (深1) も含む） */
  label: string;
  tone: DayTone;
  /** 補足（振休元・深夜割増の時間など） */
  hint: string;
  /** その日を含む申請（1件目）。リボンに出す */
  apply: { short: string; kind: string; approved: boolean } | null;
  telework: boolean;
  lsmartHoliday: boolean;
  /** 振出の日なら、振休先の日 */
  furiTo: string | null;
  /** 開けるか（退職後・休職などの日は開けない） */
  openable: boolean;
  record: DayRecord | null;
};

/** お知らせ（勤務表の締日・会社のお知らせ） */
export type TimsNotice = { kind: string; date: string; text: string };

/** 勤務表の月 */
export type AttendanceMonth = {
  person: TimsPerson;
  month: string;
  days: CalendarDay[];
  summary: MonthSummary;
  /** 勤務表申請を押せるか（未申請・却下で、前の月が承認済か行がない） */
  canApply: boolean;
  /** 読み取りだけか（承認済・申請中の月、他人の勤務表） */
  readOnly: boolean;
  /** 健康管理時間（時間） */
  healthHours: number;
  notices: TimsNotice[];
};

/** 承認待ちの1行（申請と勤務表の申請） */
export type PendingItem = {
  applyNo: number;
  /** 勤務表の申請か */
  isMonth: boolean;
  kind: string;
  title: string;
  empNo: string;
  empName: string;
  applyDateTime: string;
  /** 対象日（勤務表は 'YYYY/MM'） */
  target: string;
  time: string;
  reason: string;
  status: ApplyStatus;
  approver1: Approver | null;
  approve1Date: string | null;
  approver2: Approver | null;
  approve2Date: string | null;
};

/** 休暇の残り（有休・リフレッシュ休暇・介護休暇・看護休暇） */
export type LeaveBalance = {
  kind: string;
  grantDays: number;
  grantHours: number;
  useDays: number;
  useHours: number;
  expireDays: number;
  expireHours: number;
  /** 残り（日と分） */
  remainingDays: number;
  remainingMinutes: number;
  /** その年度の付与から使った時間（時間単位の年の上限の確かめに使う） */
  usedHours: number;
  /** 付与の行ごとの期限と残り */
  details: { expire: string; days: number; hours: number }[];
};

/** 特殊な勤務体系（t_work_schedule の行。休職・週休3日など） */
export type SpecialSchedule = { from: string; to: string; workType: string };

/** 承認済の振休（その日の勤務体系を入れ替える） */
export type Furikyu = { from: string; transfer: string };

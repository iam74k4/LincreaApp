// 健康診断（健診の予約・受診の登録・配偶者の受診）の形。どこから読んでも、この形に直して渡す
// （いまは EZCraft の内部の口。src/server/ezcraft/health.ts）。日付は 'YYYY-MM-DD'（ないときは ''）。

/** 健診機関の種別。1 東中野保健センター・2 西新橋保健センター・3 その他の健診機関。選んでいなければ '' */
export type AgencyKind = '1' | '2' | '3' | '';

/** 健診種別のコード（A 基本健診・B 生活習慣病予防健診・C 人間ドック）。ないときは '' */
export type CourseCode = 'A' | 'B' | 'C' | '';

/** お知らせ（新しい順） */
export type HealthNotice = { kind: string; date: string; text: string };

/** 健康診断の最初の画面 */
export type HealthHome = {
  /** 受付中の受診年度（ふつう 1 つ。切り替えの時期は 2 つ）。ないときは空 */
  years: string[];
  notices: HealthNotice[];
};

/** 受診者（本人）の所属。健診の行に書く */
export type HealthPerson = {
  empId: string;
  /** 名前（姓と名を全角の空白でつなぐ。部署の表のまま） */
  name: string;
  honbuName: string;
  deptName: string;
  deptCode: string;
};

/** その年度の、本人の健診の行 */
export type Checkup = {
  year: string;
  /** 予約したか・受診したか */
  reserved: boolean;
  checkedUp: boolean;
  /** 社内精算（'0' 未精算・'1' 精算中・'2' 精算済。'3' もある）と、結果票の提出（'0' 未・'1' 済。'2' もある）。そのまま書き戻す */
  adjusted: string;
  reported: string;
  /** 予約の健診種別（予約がなければ、割り当ての健診種別） */
  course: CourseCode;
  dueDate: string;
  reserveAgencyKind: AgencyKind;
  reserveAgencyName: string;
  checkupDate: string;
  agencyKind: AgencyKind;
  agencyName: string;
  /** 配偶者がいるか（配偶者の受診を登録できる） */
  married: boolean;
  spouse: SpouseCheckup;
};

export type SpouseCheckup = {
  registered: boolean;
  date: string;
  agencyKind: AgencyKind;
  agencyName: string;
  name: string;
  /** ＴＪＫの扶養（'1' あり・'0' なし・'' 不明） */
  dependent: string;
  /** 社内精算（'2' 精算済なら変えられない） */
  adjusted: string;
};

/** 予約・受診の登録の画面に出すもの */
export type CheckupForm = {
  person: HealthPerson;
  checkup: Checkup;
  /** 健診の年度の期間（受診日・予定日はこの中） */
  period: { start: string; end: string } | null;
};

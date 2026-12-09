// アプリの中で使う「社員」の形（勤怠 TiMS の社員の表）。どの外部 API から読んでも、この形に直してから渡す
// （いまは EZCraft の内部の口。src/server/ezcraft/employee.ts）。

/** 承認する人（社員番号と名前） */
export type Approver = {
  empNo: string;
  name: string;
};

/** 所属（部署・社員区分・承認者）。組織替えの前と後の 2 組がある */
export type Assignment = {
  deptId: string;
  deptName: string;
  /** 社員区分のコード（勤怠の決まりが区分で変わる） */
  empClass: string;
  /** 1 人目・2 人目の承認者（いなければ null） */
  approver1: Approver | null;
  approver2: Approver | null;
};

export type Employee = {
  empNo: string;
  name: string;
  kana: string;
  /** 使える社員か（退職などで止めた人は false） */
  isValid: boolean;
  /** 組織替えの日（'YYYY-MM-DD'）。この日から after の所属になる。なければ null（before のまま） */
  switchDate: string | null;
  before: Assignment;
  after: Assignment;
  /** だれかの承認者になっているか（承認の画面を出すか） */
  isApprover: boolean;
};

/** 組織の木の 1 つ（承認者を選ぶとき、上の組織をたどる） */
export type DeptNode = { id: string; parentId: string; level: number };

/** 有効な社員（承認者の候補を選ぶ元） */
export type PoolEmployee = {
  empNo: string;
  name: string;
  kana: string;
  switchDate: string | null;
  before: { empClass: string; deptId: string; deptName: string };
  after: { empClass: string; deptId: string; deptName: string };
  dataAll: boolean;
};

/** 承認者を選ぶ元（組織の木の切り替えの前と後と、有効な社員） */
export type ApproverPool = {
  /** 組織の切り替えの日（この日から after の木） */
  switchDate: string | null;
  before: DeptNode[];
  after: DeptNode[];
  employees: PoolEmployee[];
};

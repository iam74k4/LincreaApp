// 資格取得者の検索（情報処理技術者試験）の形。

export type QualificationFilters = {
  /** 取得年度（新しい順） */
  years: string[];
  /** 春・秋（値は 'a' 春・'o' 秋） */
  seasons: { value: string; label: string }[];
  /** 資格（並び順） */
  exams: { value: string; label: string }[];
};

/** 検索の条件（空は「すべて」） */
export type QualificationQuery = { year: string; season: string; exam: string; lastName: string; firstName: string };

/** 見つかった 1 件 */
export type QualificationHit = { name: string; year: string; exam: string };

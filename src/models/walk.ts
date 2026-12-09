// Walk the Talk（歩数のイベント）の形（どの外部 API から読んでも、この形に直してから渡す）。

/** メインの数字と、拠点の地点 */
export type WalkHome = {
  /** 管理者か（ランキングの締め切りを受けない） */
  admin: boolean;
  /** 基本の WTT ポイント（切り捨て前） */
  point: number;
  /** 今週の 1 日の目標歩数（今週は、全社員の中で最後に歩数が入った日の週。ページと同じ） */
  dailyGoal: number;
  /** その人の期間内の累計歩数 */
  totalSteps: number;
  /** 全社員の 1 日の平均歩数（0 歩の行を除く） */
  averageSteps: number;
  /** その人の拠点の地点（歩数の少ない順） */
  arrivals: WalkArrival[];
};

export type WalkArrival = { place: string; steps: number; code: string };

/** 歩数の行 */
export type WalkStep = { week: number; date: string; steps: number };

/** 目標の行 */
export type WalkGoal = { week: number; stepsGoal: number };

/** 目標の係数の表の行（目標歩数が min〜max のとき bonus） */
export type WalkBonus = { min: number; max: number; bonus: number };

/** 個人のランキングの行 */
export type WalkPersonRank = {
  rank: number;
  name: string;
  point: number;
  totalSteps: number;
  base: string;
  team: string;
  /** ログインしている人の行か */
  mine: boolean;
};

/** 団体のランキングの行 */
export type WalkTeamRank = { rank: number; team: string; averagePoint: number; totalSteps: number };

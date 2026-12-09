// Walk the Talk を、どこから読み・どこへ書くか（いまは EZCraft の内部の口。デモは見本）。読み先を替えるときは、このファイルだけを替える。
import {
  fetchArrivalImage,
  fetchPersonRanking,
  fetchRankingUpdated,
  fetchTeamRanking,
  fetchWalkBonusTable,
  fetchWalkGoals,
  fetchWalkHome,
  fetchWalkSteps,
  saveWalkGoals,
  saveWalkWeek,
} from '../server/ezcraft/walk';
import type { Session } from '../auth/login';
import {
  DEMO_BONUS_TABLE,
  DEMO_PERSON_RANKING,
  DEMO_TEAM_RANKING,
  demoWalkGoals,
  demoWalkHome,
  demoWalkSteps,
  saveDemoWalkGoals,
  saveDemoWalkWeek,
} from '../demo/demoWalk';
import type { WalkGoal, WalkHome, WalkPersonRank, WalkStep, WalkTeamRank } from '../models/walk';
import { bonusFor, WALK_END, WALK_START } from './walkRules';

type Options = { signal?: AbortSignal };

/** その人が Walk the Talk の社員の表にいない（ページの「ユーザーデータが見つかりませんでした。」） */
export class NotAWalkerError extends Error {
  constructor() {
    super('ユーザーデータが見つかりませんでした。');
  }
}

export async function loadWalkHome(session: Session, today: string, options: Options = {}): Promise<WalkHome> {
  if (session.demo) return demoWalkHome(today);
  const home = await fetchWalkHome(session.username, today, { start: WALK_START, end: WALK_END }, options);
  if (!home) throw new NotAWalkerError();
  return home;
}

/** いまいる所の写真（data: の URL）。なければ null */
export async function loadArrivalImage(session: Session, code: string, options: Options = {}): Promise<string | null> {
  if (session.demo || !code) return null;
  return fetchArrivalImage(code, options);
}

/** 歩数の記録（歩数と目標） */
export async function loadWalkCalendar(session: Session, today: string, options: Options = {}): Promise<{ steps: WalkStep[]; goals: WalkGoal[] }> {
  if (session.demo) return { steps: demoWalkSteps(today), goals: demoWalkGoals() };
  const [steps, goals] = await Promise.all([fetchWalkSteps(session.username, options), fetchWalkGoals(session.username, 'calendar', options)]);
  return { steps, goals };
}

/** 目標の設定の画面（いまの目標） */
export async function loadWalkGoals(session: Session, options: Options = {}): Promise<WalkGoal[]> {
  if (session.demo) return demoWalkGoals();
  return fetchWalkGoals(session.username, 'goal', options);
}

/** 1 週の歩数を保存する */
export async function saveSteps(session: Session, week: number, days: readonly string[], steps: readonly number[]): Promise<void> {
  if (session.demo) return saveDemoWalkWeek(week, days, steps);
  return saveWalkWeek(session.username, week, days, steps);
}

/**
 * 4 週の目標を保存する（係数は、保存のときに表を読んで決める。ページと同じ）。
 * ページは表を読めないと係数 0 で書くが、ここでは書かずに失敗にする（読めなかっただけで、ポイントが 0 にならないように）
 */
export async function saveGoals(session: Session, steps: readonly number[]): Promise<void> {
  const table = session.demo ? DEMO_BONUS_TABLE : await fetchWalkBonusTable();
  const goals = steps.map((s, i) => ({ week: i + 1, steps: s, bonus: bonusFor(s, table) }));
  if (session.demo) return saveDemoWalkGoals(goals);
  return saveWalkGoals(session.username, goals);
}

export async function loadRankingUpdated(session: Session, options: Options = {}): Promise<string | null> {
  if (session.demo) return '2026-12-04';
  return fetchRankingUpdated(options);
}

export async function loadPersonRanking(session: Session, name: string, options: Options = {}): Promise<WalkPersonRank[]> {
  if (session.demo) return DEMO_PERSON_RANKING.filter((r) => r.name.includes(name.trim()));
  return fetchPersonRanking(name, session.username, options);
}

export async function loadTeamRanking(session: Session, team: string, options: Options = {}): Promise<WalkTeamRank[]> {
  if (session.demo) return DEMO_TEAM_RANKING.filter((r) => r.team.includes(team.trim()));
  return fetchTeamRanking(team, options);
}

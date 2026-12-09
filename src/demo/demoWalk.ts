// 審査用のデモで見せる Walk the Talk（サーバーには聞かない。書き込みは、この見本だけを変える）。
import type { WalkBonus, WalkGoal, WalkHome, WalkPersonRank, WalkStep, WalkTeamRank } from '../models/walk';
import { daysOfWeek, WALK_WEEKS } from '../walk/walkRules';
import { DEMO_PERSON } from './demoAccount';

const steps = new Map<string, WalkStep>();
const goals = new Map<number, number>([
  [1, 8000],
  [2, 8000],
  [3, 10000],
  [4, 10000],
]);

/** 見本の歩数（今日より前の日に、日付で少し変えた歩数） */
function seed(today: string): void {
  if (steps.size) return;
  for (const w of WALK_WEEKS) {
    for (const day of daysOfWeek(w)) {
      const n = day < today ? 6000 + ((Number(day.slice(8, 10)) * 1237) % 6000) : 0;
      steps.set(day, { week: w.week, date: day, steps: n });
    }
  }
}

export const DEMO_BONUS_TABLE: WalkBonus[] = [
  { min: 0, max: 3999, bonus: 0.5 },
  { min: 4000, max: 5999, bonus: 0.6 },
  { min: 6000, max: 7999, bonus: 0.8 },
  { min: 8000, max: 9999, bonus: 1 },
  { min: 10000, max: 11999, bonus: 1.1 },
  { min: 12000, max: 13999, bonus: 1.2 },
  { min: 14000, max: 15999, bonus: 1.3 },
  { min: 16000, max: 999999, bonus: 1.4 },
];

export function demoWalkSteps(today: string): WalkStep[] {
  seed(today);
  return [...steps.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function demoWalkGoals(): WalkGoal[] {
  return [...goals.entries()].map(([week, stepsGoal]) => ({ week, stepsGoal }));
}

export function demoWalkHome(today: string): WalkHome {
  const rows = demoWalkSteps(today).filter((s) => s.date <= today && s.date <= '2026-12-13');
  const total = rows.reduce((s, r) => s + r.steps, 0);
  const point = rows.reduce((s, r) => {
    const goal = goals.get(r.week) ?? 0;
    return goal > 0 ? s + (Math.min(r.steps, goal) / goal) * 100 : s;
  }, 0);
  const latest = rows.filter((r) => r.steps > 0).at(-1)?.week ?? 1;
  return {
    admin: false,
    point,
    dailyGoal: goals.get(latest) ?? 0,
    totalSteps: total,
    averageSteps: 7400,
    arrivals: [
      { place: '品川駅', steps: 0, code: '' },
      { place: '横浜駅', steps: 80000, code: '' },
      { place: '小田原駅', steps: 160000, code: '' },
      { place: '熱海駅', steps: 260000, code: '' },
    ],
  };
}

export function saveDemoWalkWeek(week: number, days: readonly string[], values: readonly number[]): void {
  days.forEach((d, i) => steps.set(d, { week, date: d, steps: values[i] }));
}

export function saveDemoWalkGoals(values: readonly { week: number; steps: number }[]): void {
  for (const v of values) goals.set(v.week, v.steps);
}

export const DEMO_PERSON_RANKING: WalkPersonRank[] = [
  { rank: 1, name: '見本 一郎', point: 2650, totalSteps: 312000, base: '東京', team: 'チーム A', mine: false },
  { rank: 2, name: '見本 花子', point: 2588, totalSteps: 298500, base: '大阪', team: 'チーム B', mine: false },
  { rank: 3, name: DEMO_PERSON, point: 2410, totalSteps: 251300, base: '東京', team: 'チーム A', mine: true },
  { rank: 4, name: '見本 次郎', point: 2102, totalSteps: 233800, base: '名古屋', team: 'チーム C', mine: false },
];

export const DEMO_TEAM_RANKING: WalkTeamRank[] = [
  { rank: 1, team: 'チーム A', averagePoint: 2530.4, totalSteps: 563300 },
  { rank: 2, team: 'チーム B', averagePoint: 2488.1, totalSteps: 498500 },
  { rank: 3, team: 'チーム C', averagePoint: 2102, totalSteps: 233800 },
];

// Walk the Talk（YIF_walk_the_talk）の読み書き。SQL と書く値は、今のページと同じ（private/specs/itee-walk.md 3〜7）。
// 社員番号（bs_no）は、ログインの名前から「bs」を取ったもの。日付は 'YYYY/MM/DD' の字で書き、比べる。
// 返事の生の形は、ここで src/models/walk.ts の形に直す。
import { SERVER_URL } from '../../core/config';
import type { WalkBonus, WalkGoal, WalkHome, WalkPersonRank, WalkStep, WalkTeamRank } from '../../models/walk';
import { serverFetch as fetch } from '../http';
import { WALK_CALENDAR, WALK_ENTRY, WALK_GOAL, WALK_MAIN, WALK_RANKING } from './screens';
import { landedOnLogin } from './serverRules';
import { getData, runScreenUrl, type Row } from './session/client';
import { likeText, sql } from './session/sql';
import { inTransaction } from './session/write';
import { calendarDateOf, flagOf, textOf } from './values';
import { slash } from '../../core/calendar';

type Options = { signal?: AbortSignal };

const STEP_TABLE = 'YIF_TB_walk_step_2026';
const GOAL_TABLE = 'YIF_TB_walk_goal_2026';

/** ログインの名前 → bs_no（ページの User.acctName.replace('bs','')） */
export function bsNoOf(username: string): string {
  return username.replace('bs', '');
}

/** 'YYYY-MM-DD' → 'YYYY/MM/DD' */

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** メイン（ページの mainSql と arrivalSql）。その人の行がなければ null */
export async function fetchWalkHome(username: string, today: string, period: { start: string; end: string }, options: Options = {}): Promise<WalkHome | null> {
  const bsNo = bsNoOf(username);
  const t = slash(today);
  const s = slash(period.start);
  const e = slash(period.end);
  const main = sql`SELECT emp.admin_flag, emp.base_cd,
      COALESCE(curr_week.walk_week, 1) AS current_week, COALESCE(goal.steps_goal, 0) AS daily_goal,
      COALESCE(avg_step.avg_steps, 0) AS avg_all_steps, COALESCE(usr_step.total_steps, 0) AS total_steps, COALESCE(pts.walk_point, 0) AS walk_point
    FROM YIF_MS_walk_emp_2026 emp
    LEFT JOIN (SELECT bs_no, SUM(steps) AS total_steps FROM YIF_TB_walk_step_2026
      WHERE bs_no = ${bsNo} AND walk_date >= ${s} AND walk_date <= ${t} AND walk_date <= ${e} GROUP BY bs_no) usr_step ON emp.bs_no = usr_step.bs_no
    LEFT JOIN (SELECT AVG(steps) AS avg_steps FROM YIF_TB_walk_step_2026
      WHERE walk_date >= ${s} AND walk_date <= ${t} AND walk_date <= ${e} AND steps > 0) avg_step ON 1=1
    LEFT JOIN (SELECT walk_week FROM YIF_TB_walk_step_2026
      WHERE walk_date >= ${s} AND walk_date <= ${t} AND walk_date <= ${e} ORDER BY walk_date DESC LIMIT 1) curr_week ON 1=1
    LEFT JOIN YIF_TB_walk_goal_2026 goal ON emp.bs_no = goal.bs_no AND goal.walk_week = COALESCE(curr_week.walk_week, 1)
    LEFT JOIN (SELECT s.bs_no, SUM(CASE WHEN g.steps_goal > 0 THEN (LEAST(s.steps, g.steps_goal) / g.steps_goal) * 100 * COALESCE(b.bonus, 1.0) ELSE 0 END) AS walk_point
      FROM YIF_TB_walk_step_2026 s
      LEFT JOIN YIF_TB_walk_goal_2026 g ON s.bs_no = g.bs_no AND s.walk_week = g.walk_week
      LEFT JOIN YIF_MS_step_keisu_2026 b ON g.steps_goal >= b.min_steps AND g.steps_goal < b.max_steps
      WHERE s.bs_no = ${bsNo} AND s.walk_date >= ${s} AND s.walk_date <= ${t} AND s.walk_date <= ${e} GROUP BY s.bs_no) pts ON emp.bs_no = pts.bs_no
    WHERE emp.bs_no = ${bsNo}`;
  const arrival = sql`SELECT arrival_place, steps, arrival_cd FROM YIF_MS_walk_reach_2026
    WHERE base_cd = (SELECT base_cd FROM YIF_MS_walk_emp_2026 WHERE bs_no = ${bsNo}) ORDER BY steps ASC`;
  const [m, a] = await Promise.all([getData(main, { screen: WALK_MAIN, ...options }), getData(arrival, { screen: WALK_MAIN, ...options })]);
  const r = m.rows[0];
  if (!r) return null;
  return {
    admin: flagOf(r.admin_flag),
    point: num(r.walk_point),
    dailyGoal: num(r.daily_goal),
    totalSteps: num(r.total_steps),
    averageSteps: num(r.avg_all_steps),
    arrivals: a.rows.map((x) => ({ place: textOf(x.arrival_place), steps: num(x.steps), code: textOf(x.arrival_cd) })),
  };
}

/**
 * いまいる所の写真（ページの Sys.getResource('image/' + arrival_cd) と同じ口）。data: の URL。読めなければ null（ページも何も出さない）
 */
export async function fetchArrivalImage(code: string, options: Options = {}): Promise<string | null> {
  if (!/^[\w-]+$/.test(code)) return null;
  try {
    const res = await fetch(`${SERVER_URL}/runApp/getResource/?resourceId=${encodeURIComponent(code)}&tabId=2`, {
      credentials: 'include',
      headers: { Referer: runScreenUrl(WALK_MAIN) },
      signal: options.signal,
    });
    if (!res.ok || landedOnLogin(res)) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${type.split(';')[0]};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

/** その人の歩数の行（日付の順） */
export async function fetchWalkSteps(username: string, options: Options = {}): Promise<WalkStep[]> {
  const { rows } = await getData(sql`SELECT walk_week, walk_date, steps FROM YIF_TB_walk_step_2026 WHERE bs_no = ${bsNoOf(username)} ORDER BY walk_date`, {
    screen: WALK_CALENDAR,
    ...options,
  });
  return rows.flatMap((r) => {
    const date = calendarDateOf(r.walk_date);
    return date ? [{ week: num(r.walk_week), date, steps: num(r.steps) }] : [];
  });
}

/** その人の目標の行（週の順） */
export async function fetchWalkGoals(username: string, screen: 'calendar' | 'goal', options: Options = {}): Promise<WalkGoal[]> {
  const run = screen === 'calendar' ? WALK_CALENDAR : WALK_GOAL;
  const { rows } = await getData(sql`SELECT walk_week, steps_goal FROM YIF_TB_walk_goal_2026 WHERE bs_no = ${bsNoOf(username)} ORDER BY walk_week ASC`, {
    screen: run,
    ...options,
  });
  return rows.map((r) => ({ week: num(r.walk_week), stepsGoal: num(r.steps_goal) }));
}

/**
 * 1 週 7 日の歩数を書く（ページの歩数入力の保存: 1 つのトランザクションで 7 行を upsert。未来の日も 0 で書く）。
 * days は月〜日の 'YYYY-MM-DD'、steps は同じ並びの歩数
 */
export async function saveWalkWeek(username: string, week: number, days: readonly string[], steps: readonly number[]): Promise<void> {
  if (days.length !== 7 || steps.length !== 7) throw new Error('7 日ぶんの歩数がありません');
  const bsNo = bsNoOf(username);
  const rows = days.map((d, i) => ({ bs_no: bsNo, walk_week: week, walk_date: slash(d), steps: steps[i] }));
  await inTransaction(WALK_ENTRY, [STEP_TABLE], (w) => w.upsert(STEP_TABLE, rows));
}

/** 目標の係数の表（ページは保存のときに読む） */
export async function fetchWalkBonusTable(options: Options = {}): Promise<WalkBonus[]> {
  const { rows } = await getData(sql`SELECT min_steps, max_steps, bonus FROM YIF_MS_step_keisu_2026`, { screen: WALK_GOAL, ...options });
  return rows.map((r) => ({ min: num(r.min_steps), max: num(r.max_steps), bonus: num(r.bonus) }));
}

/**
 * 4 週の目標を書く（ページの目標歩数の設定の保存: 週ごとに行があれば update、なければ insert。値は bs_no・walk_week・steps_goal・steps_goal_bonus）。
 * ページは週ごとに別々に書くが、ここでは 1 つのトランザクションにまとめる（途中で失敗して一部の週だけ書かれないように）
 */
export async function saveWalkGoals(username: string, goals: readonly { week: number; steps: number; bonus: number }[]): Promise<void> {
  const bsNo = bsNoOf(username);
  if (goals.length === 0) return;
  await inTransaction(WALK_GOAL, [GOAL_TABLE], async (w) => {
    // 行のある週を 1 回で読む（ページは週ごとに読む。書く物と順は同じ）
    const weeks = goals.map((g) => g.week);
    const { rows } = await getData(sql`SELECT walk_week FROM YIF_TB_walk_goal_2026 WHERE bs_no = ${bsNo} AND walk_week in (${weeks})`, {
      screen: WALK_GOAL,
      transId: w.transId,
    });
    const existing = new Set(rows.map((r) => num(r.walk_week)));
    for (const g of goals) {
      const where = sql`where bs_no = ${bsNo} and walk_week = ${g.week}`;
      const row = { bs_no: bsNo, walk_week: g.week, steps_goal: g.steps, steps_goal_bonus: g.bonus };
      if (existing.has(g.week)) await w.update(GOAL_TABLE, row, where);
      else await w.insert(GOAL_TABLE, [row]);
    }
  });
}

/** ランキングの更新日（ページの ranking_id_onInit）。なければ null */
export async function fetchRankingUpdated(options: Options = {}): Promise<string | null> {
  const { rows } = await getData(sql`SELECT upd_date FROM YIF_TB_walk_point_2026 LIMIT 1`, { screen: WALK_RANKING, ...options });
  return rows[0] ? calendarDateOf(rows[0].upd_date) : null;
}

/** 個人のランキング（ページの getRanking_kojin。順位は全員で付けてから、名前で絞る） */
/** 個人のランキング。username を渡すと、その人の行に mine を付ける（自分の順位を出すため） */
export async function fetchPersonRanking(name: string, username = '', options: Options = {}): Promise<WalkPersonRank[]> {
  const filter = name.trim() ? sql` where emp_name like ${`%${likeText(name.trim())}%`}` : sql``;
  const query = sql`select * from (select rank() OVER (ORDER BY walk_point DESC, total_steps DESC) as ranking, (case when t_emp.bs_no = ${bsNoOf(username)} then 1 else 0 end) as mine, emp_name, walk_point, week1_goal, week2_goal, week3_goal, week4_goal, total_steps, base_name, team_name, post_count, lucky_count
    from YIF_MS_walk_emp_2026 as t_emp
    inner join YIF_TB_walk_point_2026 as t_walk_point on t_emp.bs_no = t_walk_point.bs_no
    inner join (SELECT bs_no, MAX(CASE WHEN walk_week = 1 THEN steps_goal ELSE 0 END) AS week1_goal, MAX(CASE WHEN walk_week = 2 THEN steps_goal ELSE 0 END) AS week2_goal,
      MAX(CASE WHEN walk_week = 3 THEN steps_goal ELSE 0 END) AS week3_goal, MAX(CASE WHEN walk_week = 4 THEN steps_goal ELSE 0 END) AS week4_goal
      FROM YIF_TB_walk_goal_2026 GROUP BY bs_no) as t_step_goal on t_emp.bs_no = t_step_goal.bs_no
    inner join YIF_TB_lingage_2026 as t_lingage on t_emp.bs_no = t_lingage.bs_no
    inner join YIF_TB_walk_lot_2026 as t_lacklLot on t_emp.bs_no = t_lacklLot.bs_no
    inner join YIF_MS_walk_base_2026 as m_baseTeam on t_emp.base_cd = m_baseTeam.base_cd
    left outer join YIF_MS_walk_team_2026 as m_walkTeam on t_emp.team_cd = m_walkTeam.team_cd
    where walk_point > 0) as t${filter} order by ranking`;
  const { rows } = await getData(query, { screen: WALK_RANKING, ...options, allowPartial: true });
  return rows.map((r: Row) => ({
    rank: num(r.ranking),
    name: textOf(r.emp_name),
    point: num(r.walk_point),
    totalSteps: num(r.total_steps),
    base: textOf(r.base_name),
    team: textOf(r.team_name),
    mine: username !== '' && num(r.mine) === 1,
  }));
}

/** 団体のランキング（ページの getRanking_dantai。集計の仕方もページのまま） */
export async function fetchTeamRanking(team: string, options: Options = {}): Promise<WalkTeamRank[]> {
  const filter = team.trim() ? sql` where team_name like ${`%${likeText(team.trim())}%`}` : sql``;
  const query = sql`select * from (select rank() OVER (ORDER BY AVG(walk_point) DESC, total_steps DESC) as ranking, team_name, avg(walk_point) as team_avg, avg(steps_goal) as step_goal, sum(total_steps) as total
    from YIF_MS_walk_emp_2026 as t_emp
    inner join YIF_MS_walk_team_2026 as m_walkTeam on t_emp.team_cd = m_walkTeam.team_cd
    left outer join YIF_TB_walk_point_2026 as t_point on t_emp.bs_no = t_point.bs_no
    left outer join YIF_TB_walk_goal_2026 as t_goal on t_emp.bs_no = t_goal.bs_no
    group by t_emp.team_cd) as t${filter} order by ranking`;
  const { rows } = await getData(query, { screen: WALK_RANKING, ...options, allowPartial: true });
  return rows.map((r: Row) => ({ rank: num(r.ranking), team: textOf(r.team_name), averagePoint: num(r.team_avg), totalSteps: num(r.total) }));
}

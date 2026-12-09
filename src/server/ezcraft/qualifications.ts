// 資格取得者の検索（L_ITEE の検索タブ）。SQL は今のページと同じ（値は sql`` で逃がして入れる）。書き込みはない。
import type { QualificationFilters, QualificationHit, QualificationQuery } from '../../models/qualification';
import { ITEE_MAIN } from './screens';
import { getData } from './session/client';
import { joinSql, likeText, sql, type Sql } from './session/sql';
import { textOf } from './values';

export async function fetchQualificationFilters(options: { signal?: AbortSignal } = {}): Promise<QualificationFilters> {
  const at = { screen: ITEE_MAIN, signal: options.signal };
  const [years, seasons, exams] = await Promise.all([
    getData(sql`SELECT exa_year AS exa_year FROM L_ITEE_LIST GROUP BY exa_year ORDER BY exa_year desc`, at),
    getData(
      sql`SELECT exa_season AS season_cd, REPLACE(REPLACE(exa_season,'a','春'),'o','秋') AS season_name FROM L_ITEE_LIST GROUP BY exa_season ORDER BY exa_season`,
      at,
    ),
    getData(sql`SELECT exa_cd, exa_name FROM L_ITEE_EXA WHERE not_visible = false ORDER BY sort_cd`, at),
  ]);
  return {
    years: years.rows.map((r) => textOf(r.exa_year)).filter(Boolean),
    seasons: seasons.rows.map((r) => ({ value: textOf(r.season_cd), label: textOf(r.season_name) })).filter((s) => s.value),
    exams: exams.rows.map((r) => ({ value: textOf(r.exa_cd), label: textOf(r.exa_name) })).filter((e) => e.value),
  };
}

/**
 * 名前の一部（姓・名）。サーバーは SQL の中の「#ezc_…」を置き換えるので、# は探す文字から外す（名前には使わない）
 */
function namePart(text: string): string {
  return likeText(text.replace(/#/g, '').trim());
}

export async function searchQualifications(q: QualificationQuery, options: { signal?: AbortSignal } = {}): Promise<QualificationHit[]> {
  const where: Sql[] = [sql`em.retire_dt IS NULL`, sql`ex.not_visible = false`];
  if (q.year) {
    if (!/^\d{4}$/.test(q.year)) throw new Error('取得年度が正しくありません');
    where.push(sql`ls.exa_year = ${Number(q.year)}`);
  }
  if (q.season) where.push(sql`ls.exa_season = ${q.season}`);
  if (q.exam) where.push(sql`ex.exa_cd = ${q.exam}`);
  if (namePart(q.lastName)) where.push(sql`em.last_nm like ${`%${namePart(q.lastName)}%`}`);
  if (namePart(q.firstName)) where.push(sql`em.first_nm like ${`%${namePart(q.firstName)}%`}`);
  const { rows } = await getData(
    sql`SELECT CONCAT(em.last_nm, ' ', em.first_nm) AS emp_nm, CONCAT(ls.exa_year, ' (', REPLACE(REPLACE(ls.exa_season,'a','春'),'o','秋'), ')') AS exa_year, ex.exa_name AS exa_name FROM L_ITEE_LIST ls INNER JOIN L_ITEE_EXA ex ON ls.exa_cd = ex.exa_cd INNER JOIN emp em ON em.emp_cd = ls.emp_cd WHERE ${joinSql(where, ' and ')} ORDER BY ls.exa_year DESC, ls.exa_season DESC, ex.sort_cd`,
    // 検索の結果（上限で切られたら、出せる分だけ出す）
    { screen: ITEE_MAIN, signal: options.signal, allowPartial: true },
  );
  return rows.map((r) => ({ name: textOf(r.emp_nm), year: textOf(r.exa_year), exam: textOf(r.exa_name) }));
}

// 資格取得者の検索を、どこから読むか（いまは EZCraft の内部の口。デモは見本）。
import { fetchQualificationFilters, searchQualifications } from '../server/ezcraft/qualifications';
import type { Session } from '../auth/login';
import { DEMO_QUALIFICATION_FILTERS, demoSearchQualifications } from '../demo/demoQualifications';
import type { QualificationFilters, QualificationHit, QualificationQuery } from '../models/qualification';

export async function loadQualificationFilters(session: Session, options: { signal?: AbortSignal } = {}): Promise<QualificationFilters> {
  if (session.demo) return DEMO_QUALIFICATION_FILTERS;
  return fetchQualificationFilters(options);
}

export async function findQualifications(session: Session, query: QualificationQuery, options: { signal?: AbortSignal } = {}): Promise<QualificationHit[]> {
  if (session.demo) return demoSearchQualifications(query);
  return searchQualifications(query, options);
}

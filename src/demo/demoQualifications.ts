// 審査用のデモの資格の検索（見本。サーバーには聞かない）
import type { QualificationFilters, QualificationHit, QualificationQuery } from '../models/qualification';

const HITS: (QualificationHit & { yearValue: string; season: string; examCode: string; last: string; first: string })[] = [
  { name: 'デモ 太郎', last: 'デモ', first: '太郎', year: '2025 (秋)', yearValue: '2025', season: 'o', exam: '応用情報技術者試験', examCode: 'AP' },
  { name: '見本 花子', last: '見本', first: '花子', year: '2025 (春)', yearValue: '2025', season: 'a', exam: '基本情報技術者試験', examCode: 'FE' },
  { name: '試験 次郎', last: '試験', first: '次郎', year: '2024 (秋)', yearValue: '2024', season: 'o', exam: '情報処理安全確保支援士試験', examCode: 'SC' },
];

export const DEMO_QUALIFICATION_FILTERS: QualificationFilters = {
  years: ['2025', '2024'],
  seasons: [
    { value: 'a', label: '春' },
    { value: 'o', label: '秋' },
  ],
  exams: [
    { value: 'FE', label: '基本情報技術者試験' },
    { value: 'AP', label: '応用情報技術者試験' },
    { value: 'SC', label: '情報処理安全確保支援士試験' },
  ],
};

export function demoSearchQualifications(q: QualificationQuery): QualificationHit[] {
  return HITS.filter(
    (h) =>
      (!q.year || h.yearValue === q.year) &&
      (!q.season || h.season === q.season) &&
      (!q.exam || h.examCode === q.exam) &&
      h.last.includes(q.lastName.trim()) &&
      h.first.includes(q.firstName.trim()),
  ).map(({ name, year, exam }) => ({ name, year, exam }));
}

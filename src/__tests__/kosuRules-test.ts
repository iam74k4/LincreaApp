// 工数の画面のまとめ方（src/attendance/kosuRules.ts）。
import { dayLines, monthTotals, projectTotals } from '../attendance/kosuRules';
import type { DatedProjectLine, MonthWork } from '../models/attendance';

const line = (date: string, projectNo: string, contentName: string, minutes: number): DatedProjectLine => ({
  date,
  projectNo,
  projectName: projectNo ? `P${projectNo}` : '',
  contentId: '',
  contentName,
  telework: false,
  minutes,
  remark: '',
});

const work: MonthWork = {
  lines: [
    line('2026-12-01', '100', 'プログラミング', 360),
    line('2026-12-01', '200', '保守', 120),
    line('2026-12-02', '100', 'テスト', 300),
    line('2026-12-02', '100', 'プログラミング', 60),
    line('2026-12-02', '', '', 60),
    line('2026-12-03', '300', '', 480),
  ],
  workByDate: { '2026-12-01': 480, '2026-12-02': 480, '2026-12-03': 480, '2026-12-04': 480 },
};

describe('projectTotals', () => {
  it('プロジェクトごとに、合計の多い順。作業内訳も多い順で、名前のない内訳は「その他」', () => {
    expect(projectTotals(work.lines)).toEqual([
      {
        no: '100',
        name: 'P100',
        minutes: 720,
        days: 2,
        kinds: [
          { name: 'プログラミング', minutes: 420 },
          { name: 'テスト', minutes: 300 },
        ],
      },
      { no: '300', name: 'P300', minutes: 480, days: 1, kinds: [{ name: 'その他', minutes: 480 }] },
      { no: '200', name: 'P200', minutes: 120, days: 1, kinds: [{ name: '保守', minutes: 120 }] },
    ]);
  });

  it('合計が同じなら No. の順', () => {
    expect(projectTotals([line('2026-12-01', '20', 'a', 60), line('2026-12-01', '10', 'a', 60)]).map((p) => p.no)).toEqual(['10', '20']);
  });
});

describe('dayLines', () => {
  it('新しい日から。プロジェクトのない行は出さず、その日の勤務時間を添える', () => {
    expect(dayLines(work).map((d) => [d.date, d.minutes, d.work, d.lines.length])).toEqual([
      ['2026-12-03', 480, 480, 1],
      ['2026-12-02', 360, 480, 2],
      ['2026-12-01', 480, 480, 2],
    ]);
  });
});

describe('monthTotals', () => {
  it('工数はプロジェクトのある行だけ、勤務は勤務した日の全部', () => {
    expect(monthTotals(work)).toEqual({ minutes: 1320, work: 1920 });
  });
});

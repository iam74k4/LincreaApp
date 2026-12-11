// 申請の確かめ（画面ごとのレビューで直したところ）: 時間単位の休暇の重なり・0 分の申請・デモでも入力を確かめる・まとめて残業申請
import { getData } from '../server/ezcraft/session/client';
import { fetchOverlaps } from '../server/ezcraft/tims/apply';
import { submitApply, submitOverApplies, type OverResult } from '../apply/applySource';
import { overtimeSpan, type ApplyDraft } from '../apply/applyRules';
import * as demoApply from '../demo/demoApply';
import { DEMO_TIMS_PERSON, demoMonth } from '../demo/demoAttendance';
import { SessionExpiredError } from '../server/http';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../server/ezcraft/session/client', () => ({
  ...jest.requireActual('../server/ezcraft/session/client'),
  getData: jest.fn(),
}));

const mockedGetData = getData as jest.MockedFunction<typeof getData>;

beforeEach(() => {
  mockedGetData.mockReset();
  mockedGetData.mockResolvedValue({ rows: [], truncated: false });
});

describe('時間単位の休暇の重なり', () => {
  test('既にある申請の内側に入る時間も、重なりとして探す（区間が重なる形）', async () => {
    await fetchOverlaps({ empNo: 'bs000001', days: ['2026-12-10'], kind: '有休（時間単位）', leaveTp: 'tm', tmFrom: 600, tmTo: 660 });
    const text = mockedGetData.mock.calls[0][0].text;
    expect(text).toContain('tm_from < 660 and tm_to > 600');
    expect(text).not.toContain('tm_from >= 600');
  });
});

describe('入力だけで分かる確かめ（デモでも通す）', () => {
  const base: ApplyDraft = {
    form: 'frmApply_zangyo',
    kind: '残業',
    from: '2026-12-10',
    to: '',
    transferDate: '',
    tmFrom: 18 * 60,
    tmTo: 18 * 60,
    reason: '見本',
    remarks: '',
  };
  const approver = { empNo: 'bs000002', name: '承認 者' };
  const demo = { username: 'appreview', demo: true };

  test('開始と終了が同じ（0 分）の申請は止める', async () => {
    await expect(submitApply(demo, DEMO_TIMS_PERSON, base, approver, null)).rejects.toThrow('時刻が不正です');
  });

  test('理由のない申請は、デモでも止める', async () => {
    await expect(submitApply(demo, DEMO_TIMS_PERSON, { ...base, tmTo: 19 * 60, reason: ' ' }, approver, null)).rejects.toThrow('理由を入れてください');
    expect(mockedGetData).not.toHaveBeenCalled();
  });
});

describe('まとめて残業申請', () => {
  const approver = { empNo: 'bs000002', name: '承認 者' };
  const demo = { username: 'appreview', demo: true };
  const none = { from: 0, to: 0 };
  const lunch = { from: 720, to: 780 };
  const day = (start: number, end: number, breaks: { from: number; to: number }[], workMinutes: number, overMinutes: number) => ({
    start,
    end,
    breaks,
    leave1Span: none,
    leave2Span: none,
    workMinutes,
    overMinutes,
  });

  test('初めに入れる時刻は、所定（勤務 − 残業）に届いた時刻から退勤まで', () => {
    // 9:00〜19:00、昼休み 1 時間 → 働いたのは 9:00、残業 1:30 → 17:30〜19:00
    expect(overtimeSpan(day(540, 1140, [lunch], 540, 90))).toEqual({ tmFrom: 1050, tmTo: 1140 });
    // 早出の日（8:00〜17:30）も、記録のとおりに数える → 16:30〜17:30
    expect(overtimeSpan(day(480, 1050, [lunch], 510, 60))).toEqual({ tmFrom: 990, tmTo: 1050 });
    // 所定に届いたのが休憩の始まりなら、休憩の終わりから（9:00〜19:00、休憩 16:30〜17:00 → 17:00〜19:00）
    expect(overtimeSpan(day(540, 1140, [{ from: 990, to: 1020 }], 570, 120))).toEqual({ tmFrom: 1020, tmTo: 1140 });
  });

  test('数えられない日（記録の数が合わない・残業がない）は空にする', () => {
    expect(overtimeSpan(day(540, 1140, [lunch], 900, 100))).toBeNull();
    expect(overtimeSpan(day(540, 1080, [lunch], 480, 0))).toBeNull();
  });

  test('1 日ずつ申請し、出せなかった日は理由を残して次の日へ進む（デモ。出した日は勤務表の「要申請」が消える）', async () => {
    const today = '2026-12-11';
    const missing = demoMonth('2026-12', today).days.filter((d) => d.overApplyMissing);
    expect(missing.length).toBeGreaterThanOrEqual(2);
    const [a, b] = missing;
    const span = overtimeSpan(a.record!)!;
    expect(span).toEqual({ tmFrom: 1050, tmTo: 1080 });
    const results = await submitOverApplies(
      demo,
      DEMO_TIMS_PERSON,
      '残業',
      [
        { date: a.date, ...span },
        { date: b.date, tmFrom: 19 * 60, tmTo: 19 * 60 },
      ],
      { reason: '見本', remarks: '' },
      approver,
      null,
    );
    expect(results).toEqual([
      { date: a.date, error: null },
      { date: b.date, error: '時刻が不正です', unsure: false },
    ]);
    const after = demoMonth('2026-12', today).days;
    expect(after.find((d) => d.date === a.date)!.overApplyMissing).toBe(false);
    expect(after.find((d) => d.date === b.date)!.overApplyMissing).toBe(true);
    expect(mockedGetData).not.toHaveBeenCalled();
  });

  test('ログインが切れたら止め、入り直して同じ結果で呼び直すと、出した日は出し直さずに続きから出す', async () => {
    const submit = jest.spyOn(demoApply, 'submitDemoApply');
    submit.mockResolvedValueOnce({ applyNo: 1 }).mockRejectedValueOnce(new SessionExpiredError()).mockResolvedValue({ applyNo: 2 });
    const days = ['2026-12-21', '2026-12-22', '2026-12-23'].map((date) => ({ date, tmFrom: 1050, tmTo: 1080 }));
    const text = { reason: '見本', remarks: '' };
    const results: OverResult[] = [];
    await expect(submitOverApplies(demo, DEMO_TIMS_PERSON, '残業', days, text, approver, null, results)).rejects.toBeInstanceOf(SessionExpiredError);
    expect(results).toEqual([{ date: '2026-12-21', error: null }]);
    await submitOverApplies(demo, DEMO_TIMS_PERSON, '残業', days, text, approver, null, results);
    expect(results.map((r) => r.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    expect(submit.mock.calls.map((c) => c[1].from)).toEqual(['2026-12-21', '2026-12-22', '2026-12-22', '2026-12-23']);
    submit.mockRestore();
  });
});

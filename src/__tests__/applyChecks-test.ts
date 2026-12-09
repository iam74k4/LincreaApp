// 申請の確かめ（画面ごとのレビューで直したところ）: 時間単位の休暇の重なり・0 分の申請・デモでも入力を確かめる
import { getData } from '../server/ezcraft/session/client';
import { fetchOverlaps } from '../server/ezcraft/tims/apply';
import { submitApply } from '../apply/applySource';
import type { ApplyDraft } from '../apply/applyRules';
import { DEMO_TIMS_PERSON } from '../demo/demoAttendance';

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

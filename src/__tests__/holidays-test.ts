// 会社の休日を読む（src/server/ezcraft/holidays.ts）: ページと同じ表を読み、日付を日本の暦の 'YYYY-MM-DD' に直す（src/server/ezcraft/values.ts）。
import { fetchHolidays } from '../server/ezcraft/holidays';
import { calendarDateOf } from '../server/ezcraft/values';
import { getData } from '../server/ezcraft/session/client';

jest.mock('../server/ezcraft/session/client', () => ({ getData: jest.fn() }));
const mockedGetData = getData as jest.MockedFunction<typeof getData>;

describe('calendarDateOf', () => {
  it('日付だけの書き方は、そのまま日付にする', () => {
    expect(calendarDateOf('2026-01-01')).toBe('2026-01-01');
    expect(calendarDateOf('2026/1/2')).toBe('2026-01-02');
    expect(calendarDateOf('2026-05-03 00:00:00')).toBe('2026-05-03');
  });

  it('UTC の時刻にされた日付は、日本の暦の日に戻す（1日前にしない）', () => {
    expect(calendarDateOf('2025-12-31T15:00:00.000Z')).toBe('2026-01-01');
    expect(calendarDateOf('2026-01-01T00:00:00+09:00')).toBe('2026-01-01');
  });

  it('読めない物は null', () => {
    expect(calendarDateOf(null)).toBeNull();
    expect(calendarDateOf(20260101)).toBeNull();
    expect(calendarDateOf('元日')).toBeNull();
    expect(calendarDateOf('2026-13-01')).toBeNull();
  });
});

describe('fetchHolidays', () => {
  it('ページと同じ表を日付の順に読み、読めない行は飛ばす', async () => {
    mockedGetData.mockResolvedValue({ rows: [{ holiday_dt: '2026-01-01' }, { holiday_dt: null }, { holiday_dt: '2026/01/02' }], truncated: false });
    expect(await fetchHolidays()).toEqual([{ date: '2026-01-01' }, { date: '2026-01-02' }]);
    expect(mockedGetData.mock.calls[0][0].text).toBe('select holiday_dt from s_holiday order by holiday_dt');
    // ページと同じく、勤怠 TiMS の最初の画面の読み取りとして読む
    expect(mockedGetData.mock.calls[0][1].screen).toEqual({ app: 'L_Tims', form: 'frmLTiMSTop' });
  });
});

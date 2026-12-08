// 「自分」を読む（src/api/ezcraft/employee.ts・src/employee/）: 社員の表の行を Employee に直し、その日の所属を選ぶ。
import { fetchEmployee, toEmployee } from '../api/ezcraft/employee';
import { getData } from '../api/ezcraft/session/client';
import { countOf, flagOf, textOf } from '../api/ezcraft/values';
import { fetchHolidays, nextHoliday } from '../attendance/calendarSource';
import { dayLabel, localDay, weekdayOf } from '../core/calendarDay';
import { DEMO_EMPLOYEE } from '../demo/demoEmployee';
import { assignmentOn } from '../employee/assignment';
import { fetchMe, NotAnEmployeeError } from '../employee/employeeSource';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../api/ezcraft/session/client', () => ({
  ...jest.requireActual('../api/ezcraft/session/client'),
  getData: jest.fn(),
}));
const mockedGetData = getData as jest.MockedFunction<typeof getData>;

const ROW = {
  emp_no: 'bs000001',
  emp_nm: '見本 花子',
  emp_kana: 'ミホン ハナコ',
  switch_dt: '2025-10-01',
  is_valid: 1,
  emp_class1: '01',
  dept_id1: 'D10',
  dept_nm1: '前の部',
  auth_id_1st1: 'bs000010',
  auth_nm_1st1: '前の上司',
  auth_id_2nd1: null,
  auth_nm_2nd1: null,
  emp_class2: '02',
  dept_id2: 'D20',
  dept_nm2: '後の部',
  auth_id_1st2: 'bs000020',
  auth_nm_1st2: '後の上司',
  auth_id_2nd2: ' bs000030 ',
  auth_nm_2nd2: '後の部長',
  approves: '2',
};

beforeEach(() => mockedGetData.mockReset());

describe('toEmployee（社員の表の行）', () => {
  it('前と後の 2 組の所属と承認者を読む。空の承認者は null', () => {
    const e = toEmployee(ROW);
    expect(e).toMatchObject({ empNo: 'bs000001', name: '見本 花子', isValid: true, switchDate: '2025-10-01', isApprover: true });
    expect(e.before).toEqual({ deptId: 'D10', deptName: '前の部', empClass: '01', approver1: { empNo: 'bs000010', name: '前の上司' }, approver2: null });
    expect(e.after.approver2).toEqual({ empNo: 'bs000030', name: '後の部長' });
  });

  it('社員番号がない行は、形の誤り', () => {
    expect(() => toEmployee({ ...ROW, emp_no: null })).toThrow();
  });
});

describe('assignmentOn（その日の所属）', () => {
  const e = toEmployee(ROW);
  it('切り替えの日とそれより後は後の組、前は前の組', () => {
    expect(assignmentOn(e, '2025-10-01').deptName).toBe('後の部');
    expect(assignmentOn(e, '2026-12-09').deptName).toBe('後の部');
    expect(assignmentOn(e, '2025-09-30').deptName).toBe('前の部');
  });
  it('切り替えの日がなければ前の組', () => {
    expect(assignmentOn({ ...e, switchDate: null }, '2026-12-09').deptName).toBe('前の部');
  });
});

describe('fetchEmployee（ページと同じ表を、勤怠 TiMS の画面の読み取りとして）', () => {
  it('社員番号と今日を値として埋め、いなければ null', async () => {
    mockedGetData.mockResolvedValue({ rows: [], truncated: false });
    expect(await fetchEmployee("x' or '1'='1", '2026-12-09')).toBeNull();
    const [query, options] = mockedGetData.mock.calls[0];
    expect(query.text).toContain("where e.emp_no = 'x\\' or \\'1\\'=\\'1'");
    expect(query.text).toContain("a.switch_dt <= '2026-12-09'");
    expect(options.screen).toEqual({ app: 'L_Tims', form: 'frmLTiMSTop' });
  });
});

describe('fetchMe（ログインした人）', () => {
  it('ログインの名前を社員番号として読む', async () => {
    mockedGetData.mockResolvedValue({ rows: [ROW], truncated: false });
    expect((await fetchMe({ username: 'bs000001' }, '2026-12-09')).name).toBe('見本 花子');
    expect(mockedGetData.mock.calls[0][0].text).toContain("e.emp_no = 'bs000001'");
  });

  it('社員の表にいなければ NotAnEmployeeError', async () => {
    mockedGetData.mockResolvedValue({ rows: [], truncated: false });
    await expect(fetchMe({ username: 'nobody' }, '2026-12-09')).rejects.toBeInstanceOf(NotAnEmployeeError);
  });

  it('審査用のデモは、サーバーに聞かずに見本を返す', async () => {
    expect(await fetchMe({ username: 'appreview', demo: true }, '2026-12-09')).toBe(DEMO_EMPLOYEE);
    const holidays = await fetchHolidays({ username: 'appreview', demo: true }, '2026-12-09');
    expect(holidays.some((h) => h.date === '2027-01-01')).toBe(true);
    expect(mockedGetData).not.toHaveBeenCalled();
  });
});

describe('nextHoliday', () => {
  it('今日より後で、いちばん近い休日', () => {
    const list = [{ date: '2027-01-01' }, { date: '2026-12-09' }, { date: '2026-12-29' }, { date: '2026-01-01' }];
    expect(nextHoliday(list, '2026-12-09')).toEqual({ date: '2026-12-29' });
    expect(nextHoliday(list, '2027-01-01')).toBeNull();
  });
});

describe('値の読み方（src/api/ezcraft/values.ts）', () => {
  it('真偽・文字・数', () => {
    expect([1, '1', true, 'true', 0, '0', null, 'x'].map(flagOf)).toEqual([true, true, true, true, false, false, false, false]);
    expect([' a ', 3, null, undefined, {}].map(textOf)).toEqual(['a', '3', '', '', '']);
    expect([2, '3', 'x', null].map(countOf)).toEqual([2, 3, 0, 0]);
  });
});

describe('暦の日（src/core/calendarDay.ts）', () => {
  it('端末の暦の日・曜日・見出し', () => {
    expect(localDay(new Date(2026, 11, 9, 23, 59))).toBe('2026-12-09');
    expect(weekdayOf('2026-12-09')).toBe(3);
    expect(weekdayOf('2026-02-30')).toBeNull();
    expect(dayLabel('2026-12-09')).toBe('12月9日（水）');
    expect(dayLabel('不明')).toBe('不明');
  });
});

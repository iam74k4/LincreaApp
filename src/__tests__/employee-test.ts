// 「自分」を読む（src/server/ezcraft/employee.ts・src/employee/）: 社員の表の行を Employee に直し、その日の所属を選ぶ。
import { toEmployee } from '../server/ezcraft/employee';
import { getData } from '../server/ezcraft/session/client';
import { countOf, flagOf, textOf } from '../server/ezcraft/values';
import { assignmentOn } from '../employee/assignment';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../server/ezcraft/session/client', () => ({
  ...jest.requireActual('../server/ezcraft/session/client'),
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
  it('切り替えの日がなければ後の組（ページの getBeforeAfter と同じ）', () => {
    expect(assignmentOn({ ...e, switchDate: null }, '2026-12-09').deptName).toBe('後の部');
  });
});

describe('値の読み方（src/server/ezcraft/values.ts）', () => {
  it('真偽・文字・数', () => {
    expect([1, '1', true, 'true', 0, '0', null, 'x'].map(flagOf)).toEqual([true, true, true, true, false, false, false, false]);
    expect([' a ', 3, null, undefined, {}].map(textOf)).toEqual(['a', '3', '', '', '']);
    expect([2, '3', 'x', null].map(countOf)).toEqual([2, 3, 0, 0]);
  });
});

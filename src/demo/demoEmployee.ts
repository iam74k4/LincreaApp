// 審査用のデモで見せる「自分」と会社の休日（サーバーには聞かない。src/demo/demoAccount.ts）。
import type { Employee } from '../models/employee';
import type { Holiday } from '../models/holiday';
import { DEMO_PERSON, DEMO_USERNAME } from './demoAccount';

const DEMO_ASSIGNMENT = {
  deptId: 'demo',
  deptName: 'デモ部 見本課',
  empClass: '01',
  approver1: { empNo: 'demo-boss', name: 'デモ 上司' },
  approver2: null,
};

export const DEMO_EMPLOYEE: Employee = {
  empNo: DEMO_USERNAME,
  name: DEMO_PERSON,
  kana: 'デモ タロウ',
  isValid: true,
  switchDate: null,
  before: DEMO_ASSIGNMENT,
  after: DEMO_ASSIGNMENT,
  isApprover: false,
};

/** 見本の休日（年末年始・夏）。today の年と次の年のぶん */
export function demoHolidays(today: string): Holiday[] {
  const year = Number(today.slice(0, 4));
  const days = ['01-01', '01-02', '01-03', '08-13', '08-14', '08-15', '12-29', '12-30', '12-31'];
  return [year, year + 1].flatMap((y) => days.map((d) => ({ date: `${y}-${d}` })));
}

// 審査用のデモで見せる「自分」（サーバーには聞かない。src/demo/demoAccount.ts）。
import type { Employee } from '../models/employee';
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

// 明細の閲覧パスワードで開いた状態: 確かめのあいだに鍵がかかったら（ログアウト・一覧を閉じた）、あとから開かない
import { isPayslipUnlocked, lockPayslips, payslipLockStamp, unlockPayslips } from '../payslip/payslipSource';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const me = { username: 'bs000001' };

afterEach(() => lockPayslips());

test('確かめのあいだに鍵がかからなければ、開く', () => {
  const stamp = payslipLockStamp();
  unlockPayslips(me, stamp, 'pw');
  expect(isPayslipUnlocked(me)).toBe(true);
  expect(isPayslipUnlocked({ username: 'bs000002' })).toBe(false);
});

test('確かめのあいだにログアウトしたら、確かめが通っても開かない', () => {
  const stamp = payslipLockStamp();
  lockPayslips(); // ログアウト
  unlockPayslips(me, stamp, 'pw');
  expect(isPayslipUnlocked(me)).toBe(false);
});

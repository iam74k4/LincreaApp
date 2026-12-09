// 勤怠の申請・承認の決まり（src/apply/applyRules.ts）: タイトル・承認の段・できること・ステータスの行・メール。
import {
  actionsOf,
  applyTitle,
  approveColumns,
  ApproveRuleError,
  canApprove,
  fieldsOf,
  overlapMessage,
  requestMail,
  resultMail,
  resultRecipients,
  statusRows,
  type ApplyDraft,
  type ApproveRow,
} from '../apply/applyRules';
import type { WorkApply } from '../models/attendance';

const stamp = { date: '2026/12/09', time: '10:30' };
const boss = { empNo: '200', name: '課長' };
const head = { empNo: '300', name: '部長' };
const admin = { empNo: '900', name: '管理者' };

const row = (patch: Partial<ApproveRow> = {}): ApproveRow => ({ approver1: boss, approve1Date: null, approver2: head, approve2Date: null, status: '申請中', ...patch });

const draft = (patch: Partial<ApplyDraft>): ApplyDraft => ({ form: 'frmApply_yukyu', kind: '有休', from: '2026-12-21', to: '2026-12-22', transferDate: '', tmFrom: 0, tmTo: 0, reason: '私用', remarks: '', ...patch });

describe('申請の欄とタイトル', () => {
  test('有給の日単位は終わりの日、時間単位は時刻', () => {
    expect(fieldsOf('frmApply_yukyu', '有休')).toMatchObject({ to: true, tmFrom: false, timeUnit: false });
    expect(fieldsOf('frmApply_yukyu', '有休（時間単位）')).toMatchObject({ to: false, tmFrom: true, tmTo: true, timeUnit: true });
    expect(fieldsOf('frmApply_chikokuSotai', '遅刻')).toMatchObject({ tmFrom: true, tmTo: false });
    expect(fieldsOf('frmApply_daikyu', '代休').transfer).toBe(true);
  });
  test('タイトルは 日付_名前_種類（2 日以上は ~ で）', () => {
    expect(applyTitle(draft({}), '見本')).toBe('2026/12/21~2026/12/22_見本_有休');
    expect(applyTitle(draft({ to: '2026-12-21' }), '見本')).toBe('2026/12/21_見本_有休');
    expect(applyTitle(draft({ form: 'frmApply_zangyo', kind: '残業', to: '' }), '見本')).toBe('2026/12/21_見本_残業');
    // 特別休暇の時間単位には ~ を付けない（ページは付ける）
    expect(applyTitle(draft({ form: 'frmApply_tokkyu', kind: '看護休暇（時間単位）', to: '2026-12-22' }), '見本')).toBe('2026/12/21_見本_看護休暇（時間単位）');
  });
  test('重なりの文言', () => {
    const hit = { from: '2026-12-21', kind: '有休', transferDate: null, tmFrom: 0, tmTo: 0 } as WorkApply;
    expect(overlapMessage(draft({}), [hit, hit])).toBe('既に2026/12/21に有休（他1件）申請済みのため、申請できません。');
    expect(overlapMessage(draft({ form: 'frmApply_zangyo', kind: '残業' }), [{ ...hit, from: '2026-12-20' }])).toBe('2026/12/21は振休申請の振替元日のため、申請できません。');
  });
});

describe('承認の段', () => {
  test('第1承認者が承認すると、第2承認者が違う人なら申請中のまま', () => {
    const r = approveColumns(row(), boss, false, stamp, false);
    expect(r.status).toBe('申請中');
    expect(r.columns).toEqual({ approve_dt1: '2026/12/09', approve_tm1: '10:30', apply_status: '申請中' });
  });
  test('承認者が 1 人なら 1 回で承認済', () => {
    const r = approveColumns(row({ approver2: boss }), boss, false, stamp, false);
    expect(r.status).toBe('承認済');
    expect(r.columns.approve_dt2).toBe('2026/12/09');
  });
  test('第1承認の前に第2承認者は押せない', () => {
    expect(() => approveColumns(row(), head, false, stamp, false)).toThrow(ApproveRuleError);
    expect(canApprove(row(), head.empNo, false)).toBe(false);
    expect(canApprove(row({ approve1Date: '2026-12-08' }), head.empNo, false)).toBe(true);
  });
  test('管理者は押した段の承認者を置き換える', () => {
    const r = approveColumns(row({ approver2: boss }), admin, true, stamp, false);
    expect(r.columns).toMatchObject({ approver_id1: '900', approver1: '管理者', approver_id2: '900', apply_status: '承認済' });
  });
  test('却下', () => {
    expect(approveColumns(row({ approve1Date: '2026-12-08' }), head, false, stamp, true).status).toBe('却下');
  });
});

describe('詳細の画面でできること', () => {
  test('本人は取消だけ', () => {
    expect(actionsOf({ ...row(), empNo: '100' }, '100', false)).toEqual({ approve: false, reject: false, cancel: true });
  });
  test('承認する人は承認と却下', () => {
    expect(actionsOf({ ...row(), empNo: '100' }, '200', false)).toEqual({ approve: true, reject: true, cancel: false });
  });
  test('自分が自分の承認者なら、却下の代わりに取消', () => {
    expect(actionsOf({ ...row({ approver1: boss, approver2: boss }), empNo: '200' }, '200', false)).toEqual({ approve: true, reject: false, cancel: true });
  });
  test('取消のあとは何もできない', () => {
    expect(actionsOf({ ...row({ status: '取消' }), empNo: '100' }, '100', false)).toEqual({ approve: false, reject: false, cancel: false });
  });
});

describe('ステータスの行', () => {
  test('1 人目の承認のあと', () => {
    expect(statusRows(row({ approve1Date: '2026-12-08' })).map((r) => r.state)).toEqual(['承認', '承認待ち']);
  });
  test('同じ人なら 2 行とも同じ', () => {
    expect(statusRows(row({ approver2: boss })).map((r) => r.state)).toEqual(['承認待ち', '承認待ち']);
  });
  test('1 人目が却下', () => {
    expect(statusRows(row({ approve1Date: '2026-12-08', status: '却下' })).map((r) => r.state)).toEqual(['却下', '-']);
  });
});

describe('メール', () => {
  const facts = { applyNo: 12, kind: '残業', title: '2026/12/09_見本_残業', empName: '見本', applyDate: '2026-12-09', applyTime: '10:00', remarks: '', comment: 'OK' };
  test('承認依頼', () => {
    const m = requestMail(facts, 'https://example.test/x');
    expect(m.subject).toBe('【L-TiMS】承認依頼のお知らせ [残業申請]');
    expect(m.text.split('\n\n')).toEqual([
      '見本 様から「残業申請」の申請がありました。',
      '申請番号：12',
      'タイトル：2026/12/09_見本_残業',
      '申請者：見本',
      '申請書タイプ：残業申請',
      '申請日時：2026/12/09 10:00',
      '備考：',
      'URL：https://example.test/x',
    ]);
  });
  test('結果のお知らせ', () => {
    const m = resultMail(facts, '承認', '課長', stamp, 'https://example.test/y');
    expect(m.subject).toBe('【L-TiMS】承認のお知らせ[残業申請]');
    expect(m.text).toContain('課長 様に承認されました。');
    expect(m.text).toContain('申請書タイプ:残業申請');
    expect(m.text).toContain('承認日時：2026/12/09 10:30');
  });
  test('宛先: 承認は申請者だけ、却下は 1 人目まで、取消は承認した人まで', () => {
    expect(resultRecipients({ ...row(), empNo: '100' }, '承認', false)).toEqual(['100']);
    expect(resultRecipients({ ...row({ approve1Date: '2026-12-08' }), empNo: '100' }, '却下', false)).toEqual(['100', '200']);
    expect(resultRecipients({ ...row({ approve1Date: '2026-12-08' }), empNo: '100' }, '取消', false)).toEqual(['100', '200', '300']);
  });
});

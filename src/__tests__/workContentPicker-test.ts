// 作業内訳を選ぶシートの並べ方（src/attendance/workContentPicker.ts）。
import { workContentChoices } from '../attendance/workContentPicker';

const contents = [
  { id: '101', major: '開発', mid: '製造', name: 'プログラミング' },
  { id: '105', major: '管理', mid: '会議', name: '打合せ' },
  { id: '102', major: '開発', mid: '試験', name: 'テスト' },
  { id: '127', major: 'その他', mid: 'その他', name: 'その他' },
];

describe('workContentChoices', () => {
  it('大分類ごとにまとめ、大分類は最初に出てきた順、中は元の順のまま', () => {
    expect(workContentChoices(contents).map((c) => [c.group, c.label])).toEqual([
      ['開発', 'プログラミング'],
      ['開発', 'テスト'],
      ['管理', '打合せ'],
      ['その他', 'その他'],
    ]);
  });

  it('下の小さい字は中分類。大分類や名前と同じなら出さない', () => {
    const choices = workContentChoices(contents);
    expect(choices.find((c) => c.value === '101')?.detail).toBe('製造');
    expect(choices.find((c) => c.value === '127')?.detail).toBeUndefined();
  });
});

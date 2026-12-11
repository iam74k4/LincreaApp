// 文字で絞り込む当たり方（src/core/text.ts の matchesWords。作業内訳を選ぶシートなどで使う）。
import { matchesWords } from '../core/text';

describe('matchesWords', () => {
  const fields = ['基本設計', '開発 / 設計'];

  it('空の文字なら、いつも当たる', () => {
    expect(matchesWords(fields, '')).toBe(true);
    expect(matchesWords(fields, ' 　')).toBe(true);
  });

  it('どれかの欄に入っていれば当たる（名前でも分類でも）', () => {
    expect(matchesWords(fields, '基本')).toBe(true);
    expect(matchesWords(fields, '開発')).toBe(true);
    expect(matchesWords(fields, '試験')).toBe(false);
  });

  it('空白（全角も）で区切った語を、全部含むものだけ当たる', () => {
    expect(matchesWords(fields, '開発 基本')).toBe(true);
    expect(matchesWords(fields, '開発　基本')).toBe(true);
    expect(matchesWords(fields, '開発 詳細')).toBe(false);
  });

  it('全角・半角と英字の大小は見ない', () => {
    expect(matchesWords(['PMO 支援'], 'ｐｍｏ')).toBe(true);
    expect(matchesWords(['ﾃｽﾄ'], 'テスト')).toBe(true);
    expect(matchesWords(['テスト'], 'ﾃｽﾄ')).toBe(true);
  });

  it('ひらがなとカタカナは見ない（確定する前のひらがなでも当たる）', () => {
    expect(matchesWords(['テスト'], 'てすと')).toBe(true);
    expect(matchesWords(['プログラミング'], 'ぷろ')).toBe(true);
    expect(matchesWords(['打合せ'], 'アワセ')).toBe(false);
    expect(matchesWords(['打合せ'], '合せ')).toBe(true);
  });
});

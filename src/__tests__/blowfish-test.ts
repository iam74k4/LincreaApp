import { PageBlowfish } from '../server/ezcraft/payslip/blowfish';

describe('PageBlowfish（ページの明細の暗号と同じ物）', () => {
  it('ふつうの Blowfish の既知の値になる（鍵 0×8・平文 0 → 4EF997456198DD78）', () => {
    const bf = new PageBlowfish('\0'.repeat(8));
    // 長さ 0 でも 1 ブロック（ceil((0+4)/8)）。64 ビットを 6 ビットずつ、= なし
    expect(bf.encrypt64('')).toBe('TvmXRWGY3Xg');
  });

  it('長さ 8 は 2 ブロックになる（ページの詰め方。鍵 FF×8・平文 FF×8 → 51866FD5B85ECB8A、続けて 0 のブロック）', () => {
    const bf = new PageBlowfish('\xff'.repeat(8));
    const zero = new PageBlowfish('\xff'.repeat(8)).encrypt64('');
    const out = bf.encrypt64('\xff'.repeat(8));
    // 2 ブロック = 128 ビット → 22 字（端数は 0 で埋める）
    expect(out).toHaveLength(22);
    expect(out.startsWith('UYZv1bhey4')).toBe(true);
    expect(zero).toHaveLength(11);
  });

  it('暗号にして戻すと、同じ字に戻る（末尾の \\0 は取る）', () => {
    const bf = new PageBlowfish('k3y-abc');
    for (const text of ['', '1', '0', '123456', 'bs01234', '12345678', '1,234,567', '%E5%B1%B1%E7%94%B0']) {
      expect(bf.decrypt64(bf.encrypt64(text))).toBe(text);
    }
  });

  it('同じ値はいつも同じ暗号になる（一覧は暗号のまま比べる）', () => {
    expect(new PageBlowfish('k3y').encrypt64('01234')).toBe(new PageBlowfish('k3y').encrypt64('01234'));
    expect(new PageBlowfish('k3y').encrypt64('01234')).not.toBe(new PageBlowfish('k3z').encrypt64('01234'));
  });

  it('鍵がなければ作らない', () => {
    expect(() => new PageBlowfish('')).toThrow();
  });
});

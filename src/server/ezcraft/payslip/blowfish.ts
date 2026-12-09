// 明細の値の暗号（ページの LP_common.blowfish と同じ物）。
//
// 給与・賞与・源泉の表の値と社員番号（emp_cd）は、取り込みのときにこの暗号で入れてある。ページは、読むときに復号し、
// 一覧を引くときは自分の社員番号を同じ暗号にして比べる（同じ値はいつも同じ暗号になる）。
// ふつうの Blowfish（ECB・IV なし）だが、詰め方と文字の扱いがページ独自なので、ページの書き方をそのまま移した:
//   - 1 文字を 1 バイトとして扱う（255 を超える字は壊れる。ページも同じ。日本語の列は取り込みで encodeURI してある）
//   - ブロックの数は ceil((長さ+4)/8)。足りない所は 0。base64 は標準の字で、= は付けない
//   - 復号したら、末尾の \0 を取り除く
// 計算は JS の 32 ビットの演算（^ や >> が 32 ビットに丸める）に任せる。ページと同じ式なので、同じ値になる。
// 鍵はページの JS にある（ここには持たない。src/server/ezcraft/payslip/pageSecrets.ts が実行時に読む）。
import { P_INIT, S_INIT } from './blowfishTables';

type Pair = { l: number; r: number };

export class PageBlowfish {
  private readonly p: number[];
  private readonly s: number[][];

  constructor(key: string) {
    if (!key) throw new Error('鍵がありません');
    const p = P_INIT.slice();
    for (let i = 0; i < 18; ++i) {
      p[i] =
        p[i] ^
        (((key.charCodeAt((i * 4) % key.length) & 0xff) << 24) |
          ((key.charCodeAt((i * 4 + 1) % key.length) & 0xff) << 16) |
          ((key.charCodeAt((i * 4 + 2) % key.length) & 0xff) << 8) |
          (key.charCodeAt((i * 4 + 3) % key.length) & 0xff));
    }
    this.p = p;
    this.s = S_INIT.map((box) => box.slice());
    let t: Pair = { l: 0, r: 0 };
    for (const o of [this.p, ...this.s]) {
      for (let j = 0; j < o.length; j += 2) {
        t = this.encipher(t.l, t.r);
        o[j] = t.l;
        o[j + 1] = t.r;
      }
    }
  }

  /** ページの encrypt64 */
  encrypt64(text: string): string {
    const out: string[] = [];
    let stack: number[] = [];
    const extract32 = (n: number) => {
      const bits: number[] = [];
      for (let shift = 30; shift >= 0; shift -= 2) bits.push((n >> shift) & 0x03);
      return bits;
    };
    for (let i = 0; i < text.length + 4; i += 8) {
      const e = this.encipher(code32(text.substr(i, 4)), code32(text.substr(i + 4, 4)));
      stack = stack.concat(extract32(e.l), extract32(e.r));
      while (stack.length >= 3) out.push(map64((stack.shift()! << 4) | (stack.shift()! << 2) | stack.shift()!));
    }
    if (stack.length) {
      while (stack.length < 3) stack.push(0);
      out.push(map64((stack.shift()! << 4) | (stack.shift()! << 2) | stack.shift()!));
    }
    return out.join('');
  }

  /** ページの decrypt64（末尾の \0 を取り除く） */
  decrypt64(text: string): string {
    let stack: number[] = [];
    const out: string[] = [];
    const take4 = () => (stack.shift()! << 6) | (stack.shift()! << 4) | (stack.shift()! << 2) | stack.shift()!;
    const compact32 = () => (take4() << 24) | (take4() << 16) | (take4() << 8) | take4();
    for (let i = 0; i < text.length; ++i) {
      const c = unmap64(text.charCodeAt(i));
      stack = stack.concat([(c >> 4) & 0x03, (c >> 2) & 0x03, c & 0x03]);
      if (stack.length >= 32) {
        const l = compact32();
        const r = compact32();
        const e = this.decipher(l, r);
        out.push(fromCode32(e.l), fromCode32(e.r));
      }
    }
    return trimNul(out.join(''));
  }

  private f(x: number): number {
    const [s1, s2, s3, s4] = this.s;
    return ((s1[(x >> 24) & 0xff] + s2[(x >> 16) & 0xff]) ^ s3[(x >> 8) & 0xff]) + s4[x & 0xff];
  }

  private encipher(tl: number, tr: number): Pair {
    let l = tl;
    let r = tr;
    for (let i = 0; i < 16; ++i) {
      l = l ^ this.p[i];
      r = r ^ this.f(l);
      [l, r] = [r, l];
    }
    l = l ^ this.p[16];
    r = r ^ this.p[17];
    return { l: r, r: l };
  }

  private decipher(tl: number, tr: number): Pair {
    let l = tr;
    let r = tl;
    r = r ^ this.p[17];
    l = l ^ this.p[16];
    for (let i = 15; i >= 0; --i) {
      [l, r] = [r, l];
      r = r ^ this.f(l);
      l = l ^ this.p[i];
    }
    return { l, r };
  }
}

/** 4 文字を 32 ビットに（足りない字は 0。ページの stringCode32） */
function code32(t: string): number {
  return (t.charCodeAt(0) << 24) | (t.charCodeAt(1) << 16) | (t.charCodeAt(2) << 8) | t.charCodeAt(3);
}

function fromCode32(b: number): string {
  return String.fromCharCode((b >> 24) & 0xff, (b >> 16) & 0xff, (b >> 8) & 0xff, b & 0xff);
}

function map64(b: number): string {
  if (b === 62) return '+';
  if (b === 63) return '/';
  if (b >= 52) return String.fromCharCode(b - 4);
  if (b >= 26) return String.fromCharCode(b + 71);
  return String.fromCharCode(b + 65);
}

function unmap64(b: number): number {
  if (b === 47) return 63;
  if (b === 43) return 62;
  if (b >= 97) return b - 71;
  if (b >= 65) return b - 65;
  return b + 4;
}

/** 末尾の \0 を取り除く（ページの normalize。すべて \0 なら空） */
function trimNul(s: string): string {
  let i = s.length - 1;
  while (i >= 0 && s.charCodeAt(i) === 0) i -= 1;
  return s.slice(0, i + 1);
}

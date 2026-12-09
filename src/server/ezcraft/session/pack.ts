// 内部の口に送る中身を、ページ（ajax_cmn.js の FALCON.cmn.base64Encoder）と同じ形に包む:
//   文字 → raw DEFLATE → base64 → 1048576 文字ごとに切る → それぞれを AES（CryptoJS の形）→ JSON の配列の文字
// 重い計算（縮める・暗号）は端末の部品（src/platform/ezcraftCipher.ts）がする。
import type { EzcraftCipher } from '../../../platform/ezcraftCipher';

/** ページが base64 の文字を切る長さ（1 MiB） */
export const CHUNK_LENGTH = 1_048_576;

export async function pack(text: string, cipher: EzcraftCipher, passphrase: string): Promise<string> {
  const base64 = await cipher.deflateRawBase64(text);
  const sealed: string[] = [];
  for (let at = 0; at < base64.length; at += CHUNK_LENGTH) {
    sealed.push(await cipher.aesEncrypt(base64.slice(at, at + CHUNK_LENGTH), passphrase));
  }
  return JSON.stringify(sealed);
}

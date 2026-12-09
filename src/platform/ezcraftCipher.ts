// EZCraft の内部の口に送る中身を、ページと同じ形に縮めて暗号にする、端末の部品（modules/ezcraft-cipher）。
// 部品がないとき（Expo Go・部品を入れる前の開発ビルド）は null。そのときは内部の口を使えない（呼ぶ側が知らせる）。
// 包み方の全体は src/server/ezcraft/session/pack.ts。ここは端末の部品を呼ぶだけ。
import { requireOptionalNativeModule } from 'expo';

export type EzcraftCipher = {
  /** PBKDF2-HMAC-SHA256（password・salt は UTF-8）。keyBytes バイトを base64 で返す */
  pbkdf2Sha256(password: string, salt: string, iterations: number, keyBytes: number): Promise<string>;
  /** 文字（UTF-8）を raw DEFLATE で縮めて、base64 で返す */
  deflateRawBase64(text: string): Promise<string>;
  /** CryptoJS.AES.encrypt(plaintext, passphrase).toString() と同じ形（OpenSSL の "Salted__" 付き、base64） */
  aesEncrypt(plaintext: string, passphrase: string): Promise<string>;
};

/** 端末の部品（なければ null） */
export const ezcraftCipher: EzcraftCipher | null = requireOptionalNativeModule<EzcraftCipher>('MyAppEzcraftCipher');

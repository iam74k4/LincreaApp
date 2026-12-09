// 内部の口の暗号の合言葉。ページ（crypto.js）と同じく、PBKDF2(envlabel, _ver) を SHA-256・25 万回・32 バイトで作り、base64 にする。
// 値は人によらず同じで秘密ではない（ページを開けばだれでも作れる。ページは sessionStorage に覚える）。
// 25 万回は重い（端末で 0.1〜0.5 秒ほど）ので、一度作ったら覚えておき、次に起動したときも使う（種が変わったら作り直す）。
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { EzcraftCipher } from '../../../platform/ezcraftCipher';
import type { PageSeed } from '../serverRules';

/** CryptoJS 4 の PBKDF2 の既定（SHA-256・25 万回）と、ページが頼む長さ（keySize 8 = 32 バイト） */
const ITERATIONS = 250_000;
const KEY_BYTES = 32;

const STORAGE_KEY = 'ezcraft.sessionPassphrase.v1';

type Stored = { seed: string; passphrase: string };

/** 作っている途中・作り終えた合言葉（種ごと。同じ種で2度作らない） */
const inFlight = new Map<string, Promise<string>>();

export function passphraseFor(seed: PageSeed, cipher: EzcraftCipher): Promise<string> {
  // ページと同じく、2つの値をつないだものを種の名前にする
  const name = seed.envlabel + seed.version;
  let job = inFlight.get(name);
  if (!job) {
    job = derive(name, seed, cipher);
    inFlight.set(name, job);
    // 失敗したら覚えない（次に呼ばれたときに作り直す）
    job.catch(() => inFlight.delete(name));
  }
  return job;
}

async function derive(name: string, seed: PageSeed, cipher: EzcraftCipher): Promise<string> {
  const stored = await readStored();
  if (stored?.seed === name) return stored.passphrase;
  const passphrase = await cipher.pbkdf2Sha256(seed.envlabel, seed.version, ITERATIONS, KEY_BYTES);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ seed: name, passphrase } satisfies Stored)).catch(() => {
    // 覚えられなくても、次の起動で作り直すだけ
  });
  return passphrase;
}

async function readStored(): Promise<Stored | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Stored>;
    return typeof value.seed === 'string' && typeof value.passphrase === 'string' && value.passphrase ? { seed: value.seed, passphrase: value.passphrase } : null;
  } catch {
    return null;
  }
}

/** テストだけ: 覚えている合言葉を忘れる */
export function forgetPassphrasesForTest(): void {
  inFlight.clear();
}

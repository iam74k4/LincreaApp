// 署名した .aab を Google Play のテストのトラックに送る（.github/workflows/android.yml の release の最後）。
//
// Google Play Developer API（androidpublisher v3）を、Node の組み込みだけで呼ぶ（よその Action・パッケージを鍵のそばで動かさない）。
//   編集を始める → .aab を上げる → トラックに版を置く → 編集を確定する
// トラック: internal（内部テスト）・alpha（クローズドテスト）。どちらも Play Console で決めたテスターにだけ届く。
//
// Play Console にまだ一度も版を出していないアプリは「下書き」の版しか置けない（Google の決まり）。
// そのときは下書きで置き直して、Play Console で手で公開するよう知らせる（docs/android-release.md）。
//
// 鍵（サービスアカウントの JSON）・アクセストークンはログに出さない。
//
//   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON（JSON の中身）・PACKAGE_NAME・AAB（.aab の場所）・TRACK・RELEASE_NOTES（なくてよい）を入れて
//   node .github/android/upload-to-play.mjs
import { Buffer } from 'node:buffer';
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const UPLOAD = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications';
const TRACKS = new Set(['internal', 'alpha']);

const { GOOGLE_PLAY_SERVICE_ACCOUNT_JSON, PACKAGE_NAME, AAB, TRACK, RELEASE_NOTES } = process.env;

function fail(message) {
  console.log(`::error::${message}`);
  process.exit(1);
}

if (!GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) {
  fail('Environment「google-play」の Secret GOOGLE_PLAY_SERVICE_ACCOUNT_JSON がありません（docs/android-release.md）');
}
if (!PACKAGE_NAME || !AAB) fail('PACKAGE_NAME と AAB を入れてください');
if (!TRACKS.has(TRACK)) fail(`TRACK は internal か alpha です（いまは「${TRACK}」）`);

let account;
try {
  account = JSON.parse(GOOGLE_PLAY_SERVICE_ACCOUNT_JSON);
} catch {
  fail('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON が JSON として読めません（Google Cloud で作った鍵のファイルの中身をそのまま入れる）');
}
if (!account.client_email || !account.private_key) {
  fail('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON に client_email・private_key がありません（サービスアカウントの鍵の JSON を入れる）');
}

/** サービスアカウントで、Google Play の API を使うアクセストークン（1 時間使える）をもらう */
async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  const tokenUri = account.token_uri || 'https://oauth2.googleapis.com/token';
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: tokenUri,
    iat: now,
    exp: now + 60 * 60,
  })}`;
  const signature = sign('sha256', Buffer.from(body), createPrivateKey(account.private_key));
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${body}.${signature.toString('base64url')}`,
    }),
  });
  if (!res.ok) {
    fail(`アクセストークンをもらえませんでした（${res.status}）。サービスアカウントの鍵が消されていないか確かめてください`);
  }
  return (await res.json()).access_token;
}

class ApiError extends Error {}

/** Google Play の API を呼ぶ。エラーのときは、Google が返した説明（鍵は入っていない）を付けて投げる */
async function call(auth, method, url, { json, file } = {}) {
  const headers = { Authorization: `Bearer ${auth}` };
  let body;
  if (json) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (file) {
    headers['Content-Type'] = 'application/octet-stream';
    body = file;
  }
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 300);
    try {
      message = JSON.parse(text).error?.message ?? message;
    } catch {
      // JSON でなければ、そのまま
    }
    const where = url.replace(UPLOAD, '').replace(API, '').replace(/\?.*$/, '');
    throw new ApiError(`${method} ${where}: ${res.status} ${message}`);
  }
  return text ? JSON.parse(text) : {};
}

/** 編集を1つ作り、.aab を上げ、トラックに版を置いて、確定する。上げた versionCode を返す */
async function publish(auth, file, status) {
  const app = `${API}/${encodeURIComponent(PACKAGE_NAME)}`;
  const edit = await call(auth, 'POST', `${app}/edits`, { json: {} });
  const editUrl = `${app}/edits/${edit.id}`;
  try {
    const bundle = await call(
      auth,
      'POST',
      `${UPLOAD}/${encodeURIComponent(PACKAGE_NAME)}/edits/${edit.id}/bundles?uploadType=media`,
      { file },
    );
    const versionCode = String(bundle.versionCode);
    const notes = (RELEASE_NOTES ?? '').trim().slice(0, 500);
    await call(auth, 'PUT', `${editUrl}/tracks/${TRACK}`, {
      json: {
        track: TRACK,
        releases: [
          {
            versionCodes: [versionCode],
            status,
            ...(notes ? { releaseNotes: [{ language: 'ja-JP', text: notes }] } : {}),
          },
        ],
      },
    });
    await call(auth, 'POST', `${editUrl}:commit`);
    return versionCode;
  } catch (error) {
    // 確定していない編集は捨てる（残しても害はないが、Play Console で開いたときに紛らわしい）
    await call(auth, 'DELETE', editUrl).catch(() => {});
    throw error;
  }
}

const NAMES = { internal: '内部テスト', alpha: 'クローズドテスト' };

const file = readFileSync(AAB);
const auth = await accessToken();
console.log(`${NAMES[TRACK]}（${TRACK}）に送ります: ${PACKAGE_NAME}（${(file.length / 1024 / 1024).toFixed(1)} MB）`);

try {
  const versionCode = await publish(auth, file, 'completed');
  console.log(`送りました: versionCode ${versionCode} を${NAMES[TRACK]}に出しました。テスターには Play ストアから届きます`);
} catch (error) {
  if (!(error instanceof ApiError)) throw error;
  // まだ一度も版を出していないアプリは、下書きしか置けない
  if (/draft app/i.test(error.message)) {
    const versionCode = await publish(auth, file, 'draft').catch((e) => fail(e.message));
    console.log(
      `::warning::このアプリは Play Console でまだ一度も公開していないので、versionCode ${versionCode} を${NAMES[TRACK]}の下書きに置きました。` +
        'Play Console の「テスト」で、この版を手で公開してください（docs/android-release.md）',
    );
  } else if (/: (401|403|404) /.test(error.message)) {
    fail(
      `${error.message}（Play Console に ${PACKAGE_NAME} のアプリがあるか、サービスアカウントを招いて` +
        '「リリース」の権限を付けたかを確かめてください。docs/android-release.md）',
    );
  } else {
    fail(error.message);
  }
}

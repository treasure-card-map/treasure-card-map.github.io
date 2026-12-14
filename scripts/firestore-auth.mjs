// GitHub Actions から Firestore を読むための認証（サービスアカウント）。
// 会員限定化後は未認証RESTでは読めないため、FIREBASE_SERVICE_ACCOUNT が無い場合は
// 黙って未認証にフォールバックせず、エラーで止める（秘密の値はログに出さない）。
import { createSign } from "node:crypto";

let cached = null; // { token, exp }

function b64u(buf) {
  return Buffer.from(buf).toString("base64url");
}

export async function firestoreAuthHeaders() {
  if (cached && Date.now() < cached.exp - 60_000) {
    return { authorization: `Bearer ${cached.token}` };
  }
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT が未設定です。会員限定データは未認証では読めません（GitHub Secrets に登録してください）");
  }
  let sa;
  try { sa = JSON.parse(raw); } catch { throw new Error("FIREBASE_SERVICE_ACCOUNT の形式が正しくありません（JSONではありません）"); }
  if (!sa.client_email || !sa.private_key) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT に client_email / private_key がありません");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(sa.private_key).toString("base64url");
  const jwt = `${header}.${claim}.${signature}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error(`Firestore認証に失敗しました: ${res.status}`);
  const j = await res.json();
  if (!j.access_token) throw new Error("Firestore認証トークンを取得できませんでした");
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return { authorization: `Bearer ${cached.token}` };
}

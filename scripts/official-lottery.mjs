// 公式・まとめの抽選を Firestore の officialLotteries（会員のみ読める）へ移行・整理する。
// 使い方:
//   FIREBASE_SERVICE_ACCOUNT=... node scripts/official-lottery.mjs import-json
//     data/today-lottery.json の全件を officialLotteries へ upsert する（元JSONは消さない）。
//     件数を確認してから、別途 data/today-lottery.json をリポジトリから外すこと。
//     ※旧JSONはGit履歴に残るため、過去分まで完全に非公開にはできない。
//   FIREBASE_SERVICE_ACCOUNT=... node scripts/official-lottery.mjs prune
//     締切が過ぎた officialLotteries を削除する。
//   FIREBASE_SERVICE_ACCOUNT=... node scripts/official-lottery.mjs upsert-file <path>
//     {items:[{name,end,url}]} 形式のJSONを upsert する（3日に1回の定期点検の書き込み先）。
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { firestoreAuthHeaders } from "./firestore-auth.mjs";

const PROJECT = "onepiece-card-map";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const COL = "officialLotteries";

const docId = (x) => createHash("sha256").update(`${x.name}|${x.url}|${x.end}`).digest("hex").slice(0, 32);

async function upsert(items) {
  const headers = { "content-type": "application/json", ...(await firestoreAuthHeaders()) };
  let n = 0;
  for (const x of items) {
    const end = Date.parse(x.end);
    if (!x.name || !x.url || !Number.isFinite(end)) { console.log("スキップ（形式不正）:", x.name || "(名前なし)"); continue; }
    const id = docId(x);
    const body = { fields: {
      name: { stringValue: String(x.name).slice(0, 120) },
      url: { stringValue: String(x.url).slice(0, 500) },
      end: { timestampValue: new Date(end).toISOString() },
      updatedAt: { timestampValue: new Date().toISOString() },
    } };
    const res = await fetch(`${BASE}/${COL}/${id}`, { method: "PATCH", headers, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`officialLotteries への書き込みに失敗: ${res.status}`);
    n++;
  }
  console.log(`officialLotteries へ ${n} 件を登録・更新しました`);
  return n;
}

async function prune() {
  const headers = await firestoreAuthHeaders();
  let token = "", deleted = 0, total = 0;
  const now = Date.now();
  for (let i = 0; i < 50; i++) {
    const res = await fetch(`${BASE}/${COL}?pageSize=300${token ? "&pageToken=" + encodeURIComponent(token) : ""}`, { headers });
    if (!res.ok) throw new Error(`officialLotteries を読めませんでした: ${res.status}`);
    const j = await res.json();
    for (const d of j.documents || []) {
      total++;
      const end = Date.parse(d.fields?.end?.timestampValue || "");
      if (Number.isFinite(end) && end <= now) {
        const del = await fetch(`https://firestore.googleapis.com/v1/${d.name}`, { method: "DELETE", headers });
        if (!del.ok) throw new Error(`期限切れ抽選の削除に失敗: ${del.status}`);
        deleted++;
      }
    }
    if (!j.nextPageToken) break;
    token = j.nextPageToken;
  }
  console.log(`officialLotteries: 全${total}件中、期限切れ${deleted}件を削除しました`);
}

const mode = process.argv[2];
if (mode === "import-json") {
  const data = JSON.parse(readFileSync("data/today-lottery.json", "utf8"));
  await upsert(data.items || []);
} else if (mode === "upsert-file") {
  const data = JSON.parse(readFileSync(process.argv[3], "utf8"));
  await upsert(data.items || data || []);
} else if (mode === "prune") {
  await prune();
} else {
  console.error("使い方: node scripts/official-lottery.mjs import-json | prune | upsert-file <path>");
  process.exit(1);
}

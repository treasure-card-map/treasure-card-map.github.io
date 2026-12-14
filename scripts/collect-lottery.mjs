// 公式のお知らせ一覧から「抽選・再販・予約」のお知らせ（見出しとリンクだけ）を集める
// ・公式サイト（ONE PIECEカードゲーム）の /news/ だけを、週に1回だけ読みに行く
// ・文章は保存しない。見出し・リンク・取った日時だけを data/lottery-candidates.json に書く
// ・robots.txt で /news/ が禁止されていたら、何もせずに終わる
// ・ここで集めたものは「候補」。Firestore officialLotteryCandidates（アプリから読めない）に保存し、人が確認してから officialLotteries へ出す
import { firestoreAuthHeaders } from "./firestore-auth.mjs";

const BASE = "https://www.onepiece-cardgame.com";
const NEWS_PATH = "/news/";
const KEYWORDS = /抽選|再販|予約|応募|受付/;
const UA = "treasure-card-map-lottery-collect (weekly, polite)";
const PROJECT = "onepiece-card-map";

async function save(obj) {
  const headers = { "content-type": "application/json", ...(await firestoreAuthHeaders()) };
  const fields = {
    checkedAt: { timestampValue: obj.checkedAt },
    source: { stringValue: obj.source || "" },
    status: { stringValue: obj.status || "" },
    reason: { stringValue: obj.reason || "" },
    itemsJson: { stringValue: JSON.stringify(obj.items || []).slice(0, 900000) },
  };
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/officialLotteryCandidates/current`;
  const res = await fetch(url, { method: "PATCH", headers, body: JSON.stringify({ fields }) });
  if (!res.ok) throw new Error(`候補の保存に失敗: ${res.status}`);
}

// robots.txt の確認。読めない・禁止のときは集めない（安全側）
async function allowedByRobots() {
  try {
    const res = await fetch(`${BASE}/robots.txt`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
    // robots.txt がない（404）は「禁止なし」として扱う。それ以外で読めないときは集めない
    if (res.status === 404) return { ok: true, reason: "" };
    if (!res.ok) return { ok: false, reason: `robots.txt を読めませんでした（${res.status}）` };
    const text = await res.text();
    // User-agent: * のブロックだけを見る（簡易チェック）
    const blocks = text.split(/\n\s*\n/);
    for (const b of blocks) {
      const lines = b.split("\n").map((l) => l.trim());
      const isStar = lines.some((l) => /^user-agent:\s*\*/i.test(l));
      if (!isStar) continue;
      for (const l of lines) {
        const m = l.match(/^disallow:\s*(\S*)/i);
        if (!m) continue;
        const rule = m[1];
        if (rule === "/" || (rule && NEWS_PATH.startsWith(rule))) return { ok: false, reason: `robots.txt で ${rule} が禁止されています` };
      }
    }
    return { ok: true, reason: "" };
  } catch (e) {
    return { ok: false, reason: `robots.txt の確認に失敗（${e.name || "error"}）` };
  }
}

function clean(s) {
  return s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

// お知らせ一覧の <a> から、キーワードを含む見出しだけを取る（同じサイト内のものだけ）
export function extractItems(html, pageUrl) {
  const items = [];
  const seen = new Set();
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const title = clean(m[2]);
    if (!title || title.length > 120 || !KEYWORDS.test(title)) continue;
    let url;
    try { url = new URL(m[1], pageUrl).href; } catch { continue; }
    if (!url.startsWith(BASE)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    items.push({ title, url });
  }
  return items;
}

const checkedAt = new Date().toISOString();
const rb = await allowedByRobots();
if (!rb.ok) {
  await save({ checkedAt, source: `${BASE}${NEWS_PATH}`, status: "skipped", reason: rb.reason, items: [] });
  console.log(`スキップ：${rb.reason}`);
  process.exit(0);
}

try {
  const res = await fetch(`${BASE}${NEWS_PATH}`, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const items = extractItems(html, `${BASE}${NEWS_PATH}`);
  await save({ checkedAt, source: `${BASE}${NEWS_PATH}`, status: "ok", reason: "", items });
  console.log(`候補 ${items.length} 件`);
} catch (e) {
  await save({ checkedAt, source: `${BASE}${NEWS_PATH}`, status: "error", reason: String(e.message || e), items: [] });
  console.log(`エラー：${e.message || e}`);
}

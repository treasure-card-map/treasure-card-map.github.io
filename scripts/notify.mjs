// お気に入りのお店に「在庫あり」の報告が来たら通知を送る（GitHub Actions で30分ごと）
// ・通知の宛先は、端末の中で暗号化されて保存されている。ここで秘密の鍵（PUSH_KEYS）を使って開く。
// ・前回からあとに来た報告だけを見る。前回の時刻は data/push-state.json に保存（だれの情報も入れない）
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import webpush from "web-push";
import { firestoreAuthHeaders } from "./firestore-auth.mjs";

const PROJECT = "onepiece-card-map";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const APP_URL = "https://treasure-card-map.github.io/";
const STATE = "data/push-state.json";
const HIDE_FLAGS = 3;
const STATUS = { in: "🟦 在庫有り", low: "⭐ 残りわずか" };
const PRODUCTS = { booster: "ブースターパック", extra: "エクストラブースター", premium: "プレミアムブースター", starter: "スタートデッキ", other: "その他" };
for (const p of ["pk_", "nr_"]) for (const k of Object.keys(PRODUCTS).filter((x) => !x.includes("_"))) PRODUCTS[p + k] = PRODUCTS[k];
const val = (f) => f == null ? null : f.stringValue ?? f.timestampValue ?? (f.integerValue != null ? Number(f.integerValue) : f.doubleValue ?? null);

async function runQuery(collection, fields, from, to) {
  const out = [];
  let cursor = null;
  for (let page = 0; page < 20; page++) {
    const q = {
      from: [{ collectionId: collection }],
      select: { fields: fields.map((f) => ({ fieldPath: f })) },
      where: { compositeFilter: { op: "AND", filters: [
        { fieldFilter: { field: { fieldPath: "createdAt" }, op: "GREATER_THAN", value: { timestampValue: from } } },
        { fieldFilter: { field: { fieldPath: "createdAt" }, op: "LESS_THAN_OR_EQUAL", value: { timestampValue: to } } },
      ] } },
      orderBy: [{ field: { fieldPath: "createdAt" }, direction: "ASCENDING" }, { field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: 1000,
    };
    if (cursor) q.startAt = { values: cursor, before: false };
    const res = await fetch(`${BASE}:runQuery`, { method: "POST", headers: { "content-type": "application/json", ...(await firestoreAuthHeaders()) }, body: JSON.stringify({ structuredQuery: q }) });
    if (!res.ok) throw new Error(`${collection} を読めませんでした: ${res.status}`);
    const docs = (await res.json()).filter((x) => x.document).map((x) => x.document);
    for (const d of docs) { const o = { _id: d.name.split("/").pop() }; for (const f of fields) o[f] = val(d.fields?.[f]); out.push(o); }
    if (docs.length < 1000) break;
    const last = docs[docs.length - 1];
    cursor = [{ timestampValue: last.fields.createdAt.timestampValue }, { referenceValue: last.name }];
  }
  return out;
}
// 全部の「いいね」（reports/{id}/likes/{uid}）を、前回からあとの分だけ読む（コレクショングループ）
async function runGroupQuery(collection, from, to) {
  const q = {
    from: [{ collectionId: collection, allDescendants: true }],
    where: { compositeFilter: { op: "AND", filters: [
      { fieldFilter: { field: { fieldPath: "createdAt" }, op: "GREATER_THAN", value: { timestampValue: from } } },
      { fieldFilter: { field: { fieldPath: "createdAt" }, op: "LESS_THAN_OR_EQUAL", value: { timestampValue: to } } },
    ] } },
    limit: 200,
  };
  const res = await fetch(`${BASE}:runQuery`, { method: "POST", headers: { "content-type": "application/json", ...(await firestoreAuthHeaders()) }, body: JSON.stringify({ structuredQuery: q }) });
  if (!res.ok) throw new Error(`${collection} を読めませんでした: ${res.status}`);
  return (await res.json()).filter((x) => x.document).map((x) => x.document.name);
}
async function getDoc(path) {
  const res = await fetch(`${BASE}/${path}`, { headers: await firestoreAuthHeaders() });
  if (!res.ok) return null;
  return (await res.json()).fields || null;
}
// フォローの一覧を読む。field が "follower" なら「その人がフォローしている人」、"followee" なら「その人をフォローしている人」
async function followsOf(field, uid) {
  const other = field === "follower" ? "followee" : "follower";
  const q = { structuredQuery: { from: [{ collectionId: "follows" }], where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: uid } } }, limit: 1000 } };
  const res = await fetch(`${BASE}:runQuery`, { method: "POST", headers: { "content-type": "application/json", ...(await firestoreAuthHeaders()) }, body: JSON.stringify(q) });
  if (!res.ok) throw new Error(`follows を読めませんでした: ${res.status}`);
  return (await res.json()).filter((x) => x.document).map((x) => val(x.document.fields?.[other])).filter(Boolean);
}
async function listSubs() {
  const out = [];
  let token = "";
  for (let i = 0; i < 50; i++) {
    const res = await fetch(`${BASE}/pushSubs?pageSize=300${token ? "&pageToken=" + encodeURIComponent(token) : ""}`, { headers: await firestoreAuthHeaders() });
    if (!res.ok) throw new Error(`pushSubs を読めませんでした: ${res.status}`);
    const j = await res.json();
    for (const d of j.documents || []) out.push({ id: d.name.split("/").pop(), box: val(d.fields?.box), at: val(d.fields?.updatedAt) });
    if (!j.nextPageToken) break;
    token = j.nextPageToken;
  }
  return out;
}

const b64u = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
async function openBox(box, privKey) {
  const [v, epk, iv, ct] = String(box).split(".");
  if (v !== "v1") throw new Error("形式がちがう");
  const { subtle } = globalThis.crypto;
  const pub = await subtle.importKey("raw", b64u(epk), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const bits = await subtle.deriveBits({ name: "ECDH", public: pub }, privKey, 256);
  const hk = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const key = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode("tcm-push-v1") }, hk, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const pt = await subtle.decrypt({ name: "AES-GCM", iv: b64u(iv) }, key, b64u(ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
const kana = (v) => String(v || "").normalize("NFKC").toLowerCase().replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, "");
function distKm(a, b) {
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);

// 鍵の置き場所：①GitHubの秘密（PUSH_KEYS）があればそれ ②なければ一時保管場所（.push-keys.json）③どちらもなければ新しく作る
// 公開してよい半分（アプリが使う）は data/push-public.json に書き出す
const KEY_FILE = ".push-keys.json";
const PUB_FILE = "data/push-public.json";
async function loadKeys() {
  let keys = null;
  if (process.env.PUSH_KEYS) keys = JSON.parse(process.env.PUSH_KEYS);
  else { try { keys = JSON.parse(readFileSync(KEY_FILE, "utf8")); } catch { /* まだない */ } }
  if (!keys) {
    const v = webpush.generateVAPIDKeys();
    const kp = await globalThis.crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    keys = { vapidPublicKey: v.publicKey, vapidPrivateKey: v.privateKey, boxPrivateJwk: await globalThis.crypto.subtle.exportKey("jwk", kp.privateKey) };
    writeFileSync(KEY_FILE, JSON.stringify(keys), { mode: 0o600 });
    console.log("通知用の鍵を新しく作りました");
  }
  const j = keys.boxPrivateJwk;
  const boxPublicKey = Buffer.concat([Buffer.from([4]), b64u(j.x), b64u(j.y)]).toString("base64url");
  const kid = createHash("sha256").update(keys.vapidPublicKey + boxPublicKey).digest("hex").slice(0, 12);
  const pub = JSON.stringify({ kid, vapidPublicKey: keys.vapidPublicKey, boxPublicKey }) + "\n";
  mkdirSync("data", { recursive: true });
  let old = "";
  try { old = readFileSync(PUB_FILE, "utf8"); } catch { /* はじめて */ }
  if (old !== pub) { writeFileSync(PUB_FILE, pub); console.log("公開用の鍵を更新しました:", kid); }
  return keys;
}

async function main() {
  const keys = await loadKeys();
  webpush.setVapidDetails("https://x.com/mapstoiawase", keys.vapidPublicKey, keys.vapidPrivateKey);
  const privKey = await globalThis.crypto.subtle.importKey("jwk", keys.boxPrivateJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);

  let state = {};
  try { state = JSON.parse(readFileSync(STATE, "utf8")); } catch { /* はじめて */ }
  const now = new Date().toISOString();
  const since = state.since && Date.parse(state.since) > Date.now() - 6 * 3600e3 ? state.since : new Date(Date.now() - 3600e3).toISOString();
  const reps = (await runQuery("reports", ["storeId", "status", "product", "itemName", "setCode", "flags", "createdAt", "uid", "nickname"], since, now))
    .filter((r) => ["in", "low"].includes(r.status) && (r.flags || 0) < HIDE_FLAGS && r.storeId);
  console.log(`新しい在庫ありの報告：${reps.length}件（${since} 〜）`);
  const dead = new Set(state.dead || []);
  let sent = 0, gone = 0, bad = 0;
  if (reps.length) {
    const byStore = new Map();
    for (const r of reps) byStore.set(r.storeId, r); // 同じお店は一番新しい報告だけ
    const names = new Map();
    const pos = new Map();
    for (const id of byStore.keys()) {
      const f = await getDoc(`stores/${encodeURIComponent(id)}`);
      if (f) { names.set(id, val(f.name)); pos.set(id, { lat: val(f.lat), lng: val(f.lng) }); }
    }
    for (const sub of await listSubs()) {
      if (dead.has(hash(sub.id + sub.at))) continue;
      let data;
      try { data = await openBox(sub.box, privKey); } catch { bad++; continue; }
      const favs = new Set(Array.isArray(data.f) ? data.f.slice(0, 100) : []);
      // 商品名の通知：登録した言葉（3つまで）が商品名にふくまれ、登録した場所から決めた距離（km）以内のお店
      const words = (Array.isArray(data.k) ? data.k.slice(0, 3) : []).map(kana).filter((w) => w.length >= 2);
      const home = data.p && Number.isFinite(data.p.lat) && Number.isFinite(data.p.lng) ? data.p : null;
      const radius = Math.min(Math.max(Number(data.r) || 30, 5), 300);
      const favHits = [...byStore.values()].filter((r) => favs.has(r.storeId) && names.has(r.storeId));
      const kwHits = words.length && home ? [...byStore.values()].filter((r) => names.has(r.storeId) && !favs.has(r.storeId)
        && words.some((w) => kana([r.itemName, r.setCode].filter(Boolean).join(" ")).includes(w))
        && distKm(home, pos.get(r.storeId)) <= radius) : [];
      const hits = [...favHits, ...kwHits];
      if (!hits.length || !data.s?.endpoint) continue;
      const r = hits[hits.length - 1];
      const body = `${names.get(r.storeId)}：${PRODUCTS[r.product] || ""}${r.itemName ? "「" + r.itemName + "」" : ""} ${STATUS[r.status]}${hits.length > 1 ? `（ほか${hits.length - 1}店）` : ""}`;
      const title = favHits.length ? "❤️ お気に入りのお店に在庫の報告！" : "🔎 さがしている商品の在庫の報告！";
      const payload = JSON.stringify({ title, body, url: `${APP_URL}?s=${encodeURIComponent(r.storeId)}`, tag: "stock" });
      try { await webpush.sendNotification(data.s, payload, { TTL: 6 * 3600, urgency: "normal" }); sent++; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) { dead.add(hash(sub.id + sub.at)); gone++; } else console.log("送れませんでした:", e.statusCode || e.message); }
    }
  }
  console.log(`通知：${sent}件送信、期限切れ${gone}件、読めない宛先${bad}件`);

  // 👥 フォローされたお知らせ：前回からあとに新しくフォローされた人に、通知の宛先があれば送る
  // （通知をオンにしていない人には、宛先がないので何も送らない）
  const newFollows = await runQuery("follows", ["follower", "followee", "followerNickname", "createdAt"], since, now);
  if (newFollows.length) {
    const subsByUid = new Map((await listSubs()).map((x) => [x.id, x]));
    let fsent = 0;
    for (const f of newFollows) {
      const sub = subsByUid.get(f.followee);
      if (!sub || !f.followee || dead.has(hash(sub.id + sub.at))) continue;
      let data;
      try { data = await openBox(sub.box, privKey); } catch { continue; }
      if (!data.s?.endpoint) continue;
      const payload = JSON.stringify({ title: "👥 フォローされました", body: `${f.followerNickname || "名無し"}さんがあなたをフォローしました`, url: APP_URL, tag: "follow" });
      try { await webpush.sendNotification(data.s, payload, { TTL: 24 * 3600, urgency: "low" }); fsent++; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.add(hash(sub.id + sub.at)); }
    }
    console.log(`フォローの通知：${fsent}件送信（新しいフォロー${newFollows.length}件）`);
  }

  // 🤝 相互フォローの人が在庫ありを報告したら、お知らせ（おたがいにフォローし合っている人だけ）
  const mutualReps = new Map(); // 相互フォローの相手 → その相手がフォローし返している人の報告
  const reporters = [...new Set(reps.map((r) => r.uid).filter(Boolean))].slice(0, 50);
  for (const R of reporters) {
    const followers = new Set(await followsOf("followee", R)); // R をフォローしている人
    const mutual = (await followsOf("follower", R)).filter((x) => followers.has(x)); // R がフォローし、R をフォローし返している人
    for (const X of mutual) {
      if (!mutualReps.has(X)) mutualReps.set(X, []);
      mutualReps.get(X).push(...reps.filter((r) => r.uid === R));
    }
  }
  if (mutualReps.size) {
    const sNames = new Map();
    for (const id of new Set([...mutualReps.values()].flat().map((r) => r.storeId))) {
      const f = await getDoc(`stores/${encodeURIComponent(id)}`);
      if (f) sNames.set(id, val(f.name));
    }
    const subsM = new Map((await listSubs()).map((x) => [x.id, x]));
    let msent = 0;
    for (const [X, list] of mutualReps) {
      const sub = subsM.get(X);
      if (!sub || dead.has(hash(sub.id + sub.at))) continue;
      let data;
      try { data = await openBox(sub.box, privKey); } catch { continue; }
      if (!data.s?.endpoint) continue;
      const r = list[list.length - 1];
      const extra = list.length > 1 ? `（ほか${list.length - 1}件）` : "";
      const body = `${r.nickname || "名無し"}さん：${sNames.get(r.storeId) || "お店"} ${PRODUCTS[r.product] || ""} ${STATUS[r.status]}${extra}`;
      const payload = JSON.stringify({ title: "🤝 相互フォローの人が在庫を報告！", body, url: `${APP_URL}?s=${encodeURIComponent(r.storeId)}`, tag: "mutual" });
      try { await webpush.sendNotification(data.s, payload, { TTL: 6 * 3600, urgency: "normal" }); msent++; }
      catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.add(hash(sub.id + sub.at)); else console.log("相互の通知を送れませんでした:", e.statusCode || e.message); }
    }
    console.log(`相互フォローの在庫通知：${msent}件送信`);
  }

  // ☀️ 朝のまとめ：日本時間の7〜9時に1日1回だけ。登録した場所から決めた距離以内の「在庫あり」のお店の数
  const jst = new Date(Date.now() + 9 * 3600e3);
  const today = jst.toISOString().slice(0, 10);
  if (jst.getUTCHours() >= 7 && jst.getUTCHours() < 9 && state.digestDay !== today) {
    state.digestDay = today;
    const from = new Date(Date.now() - 24 * 3600e3).toISOString();
    const day = await runQuery("reports", ["storeId", "status", "product", "flags", "createdAt"], from, now);
    const latest = new Map();
    for (const r of day) { if ((r.flags || 0) >= HIDE_FLAGS || !r.storeId) continue; latest.set(r.storeId + "|" + r.product, r); } // 古い順なので最後が最新
    const inStock = new Map();
    for (const r of latest.values()) if (["in", "low"].includes(r.status)) inStock.set(r.storeId, r);
    const info = new Map();
    for (const id of inStock.keys()) {
      const f = await getDoc(`stores/${encodeURIComponent(id)}`);
      if (f) info.set(id, { name: val(f.name), lat: val(f.lat), lng: val(f.lng) });
    }
    let dsent = 0;
    for (const sub of await listSubs()) {
      if (dead.has(hash(sub.id + sub.at))) continue;
      let data;
      try { data = await openBox(sub.box, privKey); } catch { continue; }
      if (!data.m || !data.s?.endpoint || !data.p || !Number.isFinite(data.p.lat)) continue;
      const radius = Math.min(Math.max(Number(data.r) || 30, 5), 300);
      const near = [...info.values()].map((x) => ({ ...x, d: distKm(data.p, x) })).filter((x) => x.d <= radius).sort((a, b) => a.d - b.d);
      const body = near.length
        ? `${radius}km以内で在庫ありの報告：${near.length}店（${near.slice(0, 3).map((x) => x.name).join("・")}${near.length > 3 ? " ほか" : ""}）`
        : `${radius}km以内の在庫ありの報告は、まだありません。見つけたら最初に報告してみよう！`;
      try {
        await webpush.sendNotification(data.s, JSON.stringify({ title: "☀️ おはよう！今日の在庫まとめ", body, url: APP_URL, tag: "morning" }), { TTL: 3 * 3600, urgency: "low" });
        dsent++;
      } catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.add(hash(sub.id + sub.at)); }
    }
    console.log(`朝のまとめ：${dsent}件送信`);
  }
  // 👍 いいねされたお知らせ：前回からの新しいいいねを、報告した人に送る（失敗しても他の通知は止めない）
  try {
    const names = await runGroupQuery("likes", since, now);
    const subsByUid2 = new Map((await listSubs()).map((x) => [x.id, x]));
    let lsent = 0;
    for (const name of names.slice(0, 100)) {
      const parts = name.split("/");
      const rid = parts[parts.indexOf("reports") + 1], liker = parts[parts.length - 1];
      const rep2 = await getDoc(`reports/${rid}`);
      const owner = rep2?.uid?.stringValue;
      if (!owner || owner === liker) continue;
      const sub = subsByUid2.get(owner);
      if (!sub || dead.has(hash(sub.id + sub.at))) continue;
      let data; try { data = await openBox(sub.box, privKey); } catch { continue; }
      if (!data.s?.endpoint) continue;
      try {
        await webpush.sendNotification(data.s, JSON.stringify({ title: "👍 いいねがつきました", body: "あなたの在庫の報告に、いいねがつきました", url: APP_URL, tag: "like" }), { TTL: 6 * 3600 });
        lsent++;
      } catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.add(hash(sub.id + sub.at)); }
    }
    console.log(`いいね：${lsent}件送信（新しいいいね${names.length}件）`);
  } catch (e) { console.log("いいねのお知らせは飛ばしました:", e.message); }

  // 📢 新機能のお知らせ：data/notices.json に push: true と id がある新しい項目を、通知の宛先全員に一度だけ送る
  let noticesSent = state.noticesSent || [];
  try {
    const notices = JSON.parse(readFileSync("data/notices.json", "utf8")).notices || [];
    const fresh = notices.filter((n) => n.push && n.id && !noticesSent.includes(n.id)).slice(0, 1);
    for (const n of fresh) {
      let nsent = 0;
      for (const sub of await listSubs()) {
        if (dead.has(hash(sub.id + sub.at))) continue;
        let data; try { data = await openBox(sub.box, privKey); } catch { continue; }
        if (!data.s?.endpoint) continue;
        try {
          await webpush.sendNotification(data.s, JSON.stringify({ title: `📢 ${n.title || "お知らせ"}`, body: n.body || "", url: APP_URL, tag: `notice-${n.id}` }), { TTL: 24 * 3600 });
          nsent++;
        } catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.add(hash(sub.id + sub.at)); }
      }
      console.log(`お知らせ（${n.id}）：${nsent}件送信`);
      noticesSent.push(n.id);
    }
  } catch (e) { console.log("お知らせの読み込みに失敗:", e.message); }

  mkdirSync("data", { recursive: true });
  writeFileSync(STATE, JSON.stringify({ since: now, dead: [...dead].slice(-2000), digestDay: state.digestDay || "", noticesSent: noticesSent.slice(-200) }) + "\n");
}
main().catch((e) => { console.error(e.message); process.exit(1); });

// トレジャーカードマップ（非公式） — 画面の動き
// 安全のための決まり：ユーザーが入力した文字は必ず textContent で表示し、HTMLとして扱わない。
import { firebaseConfig, appCheckSiteKey } from "./firebase-config.js";
import { getLang, setLang, startI18n } from "./i18n.js?v=11";
import { haptic, treasureMoment, enableSheetSwipe } from "./ux.js?v=1";

// 他のサイトの中にこのアプリをうめこんで、だまして押させる攻撃（クリックジャッキング）を防ぐ
if (window.top !== window.self) { try { window.top.location.replace(window.self.location.href); } catch { document.documentElement.style.display = "none"; } }

// ---------- インスタ・TikTok・LINEなどのアプリ内ブラウザで開かれたら、ふつうのブラウザ（Safari・Chrome）へ移す ----------
// アプリ内ブラウザでは Googleログインやホーム画面への追加がうまくいかないことが多いため
(function openInRealBrowser() {
  const ua = navigator.userAgent || "";
  if (!/Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|musical_ly|BytedanceWebview|Twitter/i.test(ua)) return;
  const href = location.href;
  const isIOS = /iPhone|iPad|iPod/i.test(ua), isAndroid = /Android/i.test(ua);
  const go = () => {
    if (/Line\//i.test(ua)) { const u = new URL(href); u.searchParams.set("openExternalBrowser", "1"); location.href = u.toString(); return; }
    if (isAndroid) { const u = new URL(href); location.href = `intent://${u.host}${u.pathname}${u.search}${u.hash}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`; return; }
    if (isIOS) location.href = "x-safari-" + href; // iOS 17以降：Safariで開く
  };
  // 最初の1回だけ自動で移る。うまくいかなかったときのために案内も出す
  let tried = false;
  try { tried = sessionStorage.getItem("opmap-ext-tried") === "1"; sessionStorage.setItem("opmap-ext-tried", "1"); } catch { /* なにもしない */ }
  if (!tried) setTimeout(go, 300);
  const show = () => {
    const bar = document.createElement("div");
    bar.className = "inapp-bar";
    const msg = document.createElement("span");
    msg.textContent = "ブラウザで開くと、ログインやホーム画面への追加がスムーズです";
    const btn = document.createElement("button"); btn.type = "button"; btn.textContent = isIOS ? "🧭 Safariで開く" : "🌐 ブラウザで開く"; btn.onclick = go;
    const help = document.createElement("small");
    help.textContent = "開かないときは、右上の「…」から「ブラウザで開く」を選んでね";
    const x = document.createElement("button"); x.type = "button"; x.className = "inapp-x"; x.textContent = "×"; x.setAttribute("aria-label", "閉じる"); x.onclick = () => bar.remove();
    bar.append(msg, btn, help, x);
    document.body.prepend(bar);
  };
  if (document.body) show(); else document.addEventListener("DOMContentLoaded", show);
})();

// ---------- 定数 ----------
const PRODUCT_TYPES = { booster: "ブースターパック", extra: "エクストラブースター", premium: "プレミアムブースター", starter: "スタートデッキ", single: "シングルカード", other: "その他" };
const GAMES = { onepiece: { name: "ワンピースカード", icon: "🏴‍☠️", prefix: "" }, pokemon: { name: "ポケモンカード", icon: "⚡", prefix: "pk_" }, naruto: { name: "ナルトカード", icon: "🍥", prefix: "nr_" } };
const GAME_KEYS = Object.keys(GAMES);
export const PRODUCTS = {};
for (const g of GAME_KEYS) for (const [k, v] of Object.entries(PRODUCT_TYPES)) PRODUCTS[GAMES[g].prefix + k] = v;
export const STATUS = { in: "🟦 在庫有り", low: "⭐ 残りわずか", out: "売り切れ", soon: "入荷予定", na: "取り扱いなし" };
export const SALE = { pack: "バラ売り", box: "BOX", lottery: "抽選", bundle: "抱き合わせ", other: "その他" };
export const LIMIT = { none: "制限なし", p1: "1人1パック", p2: "1人2パック", p3: "1人3パック", p5: "1人5パック", p10: "1人10パック", box1: "1人1BOX" };
// 商品名で探す（ひらがな・カタカナ・全角半角のちがいはあまり気にしない）
const kana = (v) => String(v || "").normalize("NFKC").toLowerCase().replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/\s+/g, "");
export const matchItem = (r, q) => kana([r.itemName, r.cardName, r.setCode, r.note].filter(Boolean).join(" ")).includes(kana(q));
// 「もうなかった」が「まだあった」より多い報告は、売り切れとして扱う
export const effStatus = (r) => (r && (r.gone || 0) > (r.still || 0) && ["in", "low"].includes(r.status) ? "out" : r?.status);
const PREFS = "北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県".split(" ");
const DAYS = 7;            // 何日前までの報告を読むか
const STALE_H = 72;        // これより古い情報は薄く表示
const NATION_H = 5;        // 全国の在庫報告を「直近○時間」として数える
const STAR_H = 12;         // 在庫ありの⭐はこの時間まで。過ぎたら青い丸にする
const HIDE_FLAGS = 3;      // 通報がこの数以上で非表示
const URL_RE = /(https?:\/\/|www\.|\.com|\.jp\b|\.xyz)/i;
// 見えない文字・向きを変える文字（なりすまし対策）。サーバーのルールと同じ
const HIDDEN_RE = /[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/;
// 電話番号・メールアドレス（個人情報の書きこみ防止）。全角数字も半角にしてからチェック
const PII_RE = /(0[0-9]{1,4}-?[0-9]{1,4}-?[0-9]{4}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/;
const NICK_NG = /(運営|公式|管理者|admin|official|support|bandai|バンダイ|トレジャーカードマップ)/i;
// 入力した文章の問題を1つ返す（問題なければ空）
function textProblem(v, { pii = true } = {}) {
  if (URL_RE.test(v) || /[<>]/.test(v)) return "URLや < > は書けません";
  if (HIDDEN_RE.test(v)) return "見えない特殊な文字は使えません";
  if (pii && PII_RE.test(String(v).normalize("NFKC").replace(/[ー－]/g, "-"))) return "電話番号やメールアドレスは書けません（個人情報を守るため）";
  return "";
}

// ---------- 小さな道具 ----------
const $ = (s) => document.querySelector(s);
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
export function timeAgo(ms, now = Date.now()) {
  const m = Math.floor((now - ms) / 60000);
  if (m < 1) return "たった今";
  if (m < 60) return `${m}分前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}時間前`;
  return `${Math.floor(h / 24)}日前`;
}
// 入力のおそうじ：前後の空白と見えない制御文字を消す
export function clean(s, max) {
  return String(s ?? "").replace(/[\u0000-\u0008\u000B-\u001F\u007F​-‏‪-‮⁦-⁩]/g, "").trim().slice(0, max);
}
function distM(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// 投稿できるのは「いる場所から3km以内」のお店だけ（遠くからのウソ報告を防ぐ）
const POST_RANGE_M = 3000;
function getPos() {
  if (S.myPos && Date.now() - S.myPos.t < 60000) return Promise.resolve(S.myPos);
  return new Promise((ok, ng) => {
    if (!navigator.geolocation) return ng(new Error("no-geo"));
    navigator.geolocation.getCurrentPosition((p) => {
      S.myPos = { lat: p.coords.latitude, lng: p.coords.longitude, t: Date.now() };
      ok(S.myPos);
    }, ng, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  });
}
async function nearCheck(pt) {
  // 運営者（Firebaseの admins に登録された人）だけは、距離に関係なく投稿・報告できる
  if (S.isAdmin) return true;
  let me;
  try { me = await getPos(); } catch { toast("投稿するには位置情報の許可が必要です（設定で許可してね）"); return false; }
  const d = distM(me, pt);
  if (d > POST_RANGE_M) { toast(`このお店から${(d / 1000).toFixed(1)}km離れています。投稿は現在地から3km以内のお店だけです`); return false; }
  return true;
}
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
}
function errMsg(e) {
  const c = e?.code || e?.message || "";
  const map = {
    "permission-denied": "連続で投稿できません（報告・お店の登録は5秒・写真は1分に1回まで）。少し待ってからもう一度ためしてね",
    "auth/email-already-in-use": "このメールアドレスはもう登録されています。ログインしてね",
    "auth/invalid-credential": "メールアドレスかパスワードがちがいます",
    "auth/wrong-password": "メールアドレスかパスワードがちがいます",
    "auth/user-not-found": "メールアドレスかパスワードがちがいます",
    "auth/weak-password": "パスワードは8文字以上にしてね",
    "auth/invalid-email": "メールアドレスの形が正しくありません",
    "auth/too-many-requests": "回数が多すぎます。しばらく待ってからためしてね",
    "auth/popup-closed-by-user": "ログインがキャンセルされました",
    "auth/popup-blocked": "ポップアップがブロックされました。もう一度ボタンを押してね",
    "auth/network-request-failed": "通信できませんでした。電波を確認してね",
    already: "もう押しています（1人1回まで）",
    "no-pref": "住所がわかりませんでした。先に「くわしく報告する」から都道府県を選んで報告してね",
    "too-big": "写真が大きすぎて小さくできませんでした。別の写真をためしてね",
    unavailable: "通信できませんでした。電波を確認してね",
  };
  for (const k in map) if (c.includes(k)) return map[k];
  return "うまくいきませんでした。時間をおいてもう一度ためしてね";
}

// ---------- 状態 ----------
// お気に入りのお店（この端末だけに保存。ログイン不要）
const FAV_KEY = "opmap-favs";
function loadFavs() { try { return new Set(JSON.parse(localStorage.getItem(FAV_KEY)) || []); } catch { return new Set(); } }
let favPrev = null; // S初期化後に設定（先に読むとTDZで全体が止まる）
function saveFavs() {
  try { localStorage.setItem(FAV_KEY, JSON.stringify([...S.favs].slice(0, 200))); } catch { /* なにもしない */ }
  if (isMember() && S.backend?.addFavorite && favPrev) {
    for (const id of S.favs) if (!favPrev.has(id)) S.backend.addFavorite(id).catch(() => {});
    for (const id of favPrev) if (!S.favs.has(id)) S.backend.removeFavorite(id).catch(() => {});
  }
  favPrev = new Set(S.favs);
  pushFavsChanged();
}
// フォロー（この端末だけに保存。uid → ニックネーム）
const FOLLOW_KEY = "opmap-follows";
function loadFollows() { try { return JSON.parse(localStorage.getItem(FOLLOW_KEY)) || {}; } catch { return {}; } }
function saveFollows() { try { localStorage.setItem(FOLLOW_KEY, JSON.stringify(S.follows)); } catch { /* なにもしない */ } }
const S = { myStores: new Set(), follows: loadFollows(), isAdmin: false, heat: false, favs: loadFavs(), stilled: new Set(), goned: new Set(), placesMode: "all", places: null, backend: null, user: null, stores: [], reports: [], filter: "all", product: "", pref: "", mode: null, map: null, layer: null, me: null, liked: new Set(), flagged: new Set() };
// 会員＝メール確認済み（Google含む）。未登録・未確認は在庫/口コミ/抽選を取得しない
favPrev = new Set(S.favs);
const isMember = () => !!S.user?.emailVerified;
const logEvent = (name, params) => { try { S.backend?.logEvent?.(name, params); } catch { /* 計測で止めない */ } };
function memberLock(title = "宝物の情報は会員限定です") {
  return el("div", { class: "member-lock" },
    el("img", { class: "lock-art", src: "icons/pirate-treasure.svg", alt: "", width: 96, height: 96 }),
    el("h3", { text: title }),
    el("p", { text: "宝物の情報を確認するには、無料会員登録が必要です！" }),
    el("p", { class: "small", text: "在庫状況・最新の報告・口コミ・抽選情報は、無料会員だけが見られます。" }),
    el("button", { class: "btn", type: "button", text: "🏴‍☠️ 無料会員になって宝物を探そう！", onclick: () => openLogin() }));
}
function applyMemberUi() {
  const m = isMember();
  document.body.classList.toggle("guest", !m);
  document.querySelectorAll('.chip[data-f="stock"], .chip[data-f="today"]').forEach((b) => { b.hidden = !m; });
  const pf = document.querySelector("#productFilter"); if (pf) pf.hidden = !m;
  if (!m) {
    if (S.filter === "stock" || S.filter === "today") S.filter = "all";
    S.product = "";
    const bar = document.querySelector("#stockStrip"); if (bar) bar.hidden = true;
    const lot = document.querySelector("#lotBanner"); if (lot) lot.hidden = true;
    const fav = document.querySelector("#favNews"); if (fav) fav.hidden = true;
    const ln = document.querySelector("#lotNews"); if (ln) ln.hidden = true;
  }
}
async function syncFavorites() {
  if (!isMember() || !S.backend?.listFavorites) return;
  try {
    const cloud = new Set(await S.backend.listFavorites());
    const local = new Set(S.favs);
    // 端末内（未登録時）とクラウドを統合し、足りない分をクラウドへ上げる
    for (const id of local) if (!cloud.has(id)) await S.backend.addFavorite(id).catch(() => {});
    S.favs = new Set([...cloud, ...local].slice(0, 200));
    try { localStorage.setItem(FAV_KEY, JSON.stringify([...S.favs])); } catch {}
  } catch (e) { console.warn(e); }
}

// 店ごとの「いちばん新しい報告」
export function latestFor(reports, storeId, product) {
  for (const r of reports) {
    if (r.storeId !== storeId || (r.flags || 0) >= HIDE_FLAGS) continue;
    if (!inGame(r.product) || (product && r.product !== product)) continue;
    return r;
  }
  return null;
}
export function visibleStores(stores, reports, { filter, product, pref, favs, itemQ }, now = Date.now()) {
  const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
  return stores.filter((s) => {
    if (pref && s.pref !== pref) return false;
    const r = latestFor(reports, s.id, product);
    // 商品名で探す：最新の報告の商品名に入っていて、在庫ありのお店だけ
    if (itemQ && !(r && ["in", "low"].includes(effStatus(r)) && matchItem(r, itemQ))) return false;
    if (filter === "fav") return favs && favs.has(s.id);
    if (filter === "stock") return r && ["in", "low"].includes(effStatus(r)) && now - r.createdAt < STAR_H * 3600e3;
    if (filter === "today") return r && r.createdAt >= startOfDay.getTime();
    return true;
  });
}

// ---------- 地図 ----------
function initMap() {
  S.map = L.map("map", { zoomControl: false, tap: true }).setView([36.2, 138.2], 5);
  // 国土地理院の地図：無料・APIキー不要（出典の表示が必要）
  const gsi = '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">国土地理院</a>';
  // 地図は航空写真だけ（切りかえボタンなし）
  L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg", { minZoom: 5, maxZoom: 19, maxNativeZoom: 18, attribution: gsi }).addTo(S.map);
  // ＋−ボタンは出さない（指2本で拡大・縮小できる）
  // お知らせマーク：地図の右上にいつも表示（新しいお知らせがあると赤い点）
  const NoticeCtl = L.Control.extend({
    onAdd() {
      const b = L.DomUtil.create("button", "notice-mark");
      b.id = "noticeBtn"; b.type = "button";
      b.setAttribute("aria-label", "お知らせを見る");
      b.innerHTML = '<span aria-hidden="true">📢</span><small>お知らせ</small><i class="notice-dot" hidden></i>';
      L.DomEvent.disableClickPropagation(b);
      b.onclick = openNotices;
      return b;
    },
  });
  new NoticeCtl({ position: "topright" }).addTo(S.map);
  checkNoticeDot();
  initMovableButtons();
  S.canvas = L.canvas({ padding: 0.3 });
  S.fk = L.layerGroup().addTo(S.map);
  S.places = L.layerGroup().addTo(S.map);
  S.layer = L.layerGroup().addTo(S.map);
  S.map.attributionControl.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>');
  S.map.on("click", (e) => { if (S.mode === "pick") pickPoint(e.latlng); });
  S.map.on("moveend", () => { renderFukuoka(); clearTimeout(prefTimer); prefTimer = setTimeout(loadPrefData, 400); });
  S.map.on("moveend", () => { renderPlaces(); clearTimeout(placeTimer); placeTimer = setTimeout(loadPlaces, 500); });
}
// 全国のお店のうち、直近NATION_H時間以内の最新報告が「在庫あり」のお店の数
function nationStockCount() {
  const now = Date.now(), seen = new Set();
  let n = 0;
  for (const r of S.reports) {
    if (seen.has(r.storeId) || (r.flags || 0) >= HIDE_FLAGS || !inGame(r.product)) continue;
    seen.add(r.storeId);
    if (["in", "low"].includes(effStatus(r)) && now - r.createdAt < NATION_H * 3600e3) n++;
  }
  return n;
}
function updateNationCount() {
}
function render() {
  updateNationCount();
  S.layer.clearLayers();
  const list = visibleStores(S.stores, S.reports, S);
  const now = Date.now();
  for (const s of list) {
    if (!isMember()) {
      // 未登録：在庫色なしの統一マーカー（宝箱）
      const wrap = el("div", { class: "pinwrap guest-pin" }, el("div", { class: "pin guest", title: s.name }), el("span", { class: "pin-chest", text: "🧰" }), chainOf(s.name) ? cvsBadge(chainOf(s.name)) : null);
      const icon = L.divIcon({ className: "", html: wrap, iconSize: [26, 26], iconAnchor: [13, 26] });
      L.marker([s.lat, s.lng], { icon, title: s.name, keyboard: true }).on("click", () => openStore(s.id)).addTo(S.layer);
      continue;
    }
    const r = latestFor(S.reports, s.id, S.product);
    const old = r && effStatus(r) !== "none" && Date.now() - r.createdAt > 24 * 3600e3; // 在庫の報告が24時間以上前のお店は🟢（取り扱いなしは今まで通り）
    const cls = old ? "old" : r ? effStatus(r) : "none"; // レビューがないお店は今まで通りの表示
    const stale = r && now - r.createdAt > STALE_H * 3600e3;
    const ch = chainOf(s.name);
    // 在庫あり（最近の報告）は⭐マークでひと目で分かるように
    const stock = cls === "in" || cls === "low";
    const star = stock && now - r.createdAt <= STAR_H * 3600e3;
    const aged = stock && !star; // 在庫ありの報告から12時間たったら青い丸
    const fresh = r && Date.now() - r.createdAt < 30 * 60e3; // 30分以内の報告は光らせる
    const wrap = el("div", { class: "pinwrap" + (star ? " has-star" : "") + (fresh ? " fresh" : "") }, el("div", { class: `pin ${aged ? "aged" : cls}${stale ? " stale" : ""}`, title: aged ? "在庫ありの報告から12時間以上たっています" : null }),
      star ? el("span", { class: "pin-star", text: "🟦" }) : null, ch ? cvsBadge(ch) : null,
      null);
    const icon = L.divIcon({ className: "", html: wrap, iconSize: [26, 26], iconAnchor: [13, 26] });
    if (star && !S.map.getPane("stock")) S.map.createPane("stock").style.zIndex = 660; // 在庫ありはほかのお店より前に出す
    L.marker([s.lat, s.lng], { icon, title: s.name, keyboard: true, ...(star ? { pane: "stock" } : {}) }).on("click", () => openStore(s.id)).addTo(S.layer);
  }
  renderPlaces();
  renderFukuoka();
  updateStockStrip();
  if (S.heat) renderHeat();
}

// ---------- 画面の上に「100km以内の在庫あり」を近い順に並べる ----------
// 上のバー：近くの最新の報告（新しい順・お店ごとに最新の1件）。距離は5〜50km（5km単位・最初は50km）
const STRIP_KEY = "opmap-strip-km";
const STRIP_OPTIONS = Array.from({ length: 10 }, (_, i) => (i + 1) * 5);
function stripKm() {
  try { const v = Number(localStorage.getItem(STRIP_KEY)); if (STRIP_OPTIONS.includes(v)) return v; } catch { /* なにもしない */ }
  return 50;
}
// 最新の報告は24時間以内だけ。在庫の状態でもしぼりこめる（すべて／在庫有り／在庫なし／取り扱いなし）
const LATEST_H = 24;
const STRIP_ST_KEY = "opmap-strip-status";
const STRIP_STATUS = [["all", "すべて"], ["in", "🟦在庫有り"], ["out", "在庫なし（売り切れ）"], ["na", "取り扱いなし"]];
const STATUS_GROUP = { in: ["in", "low"], out: ["out"], na: ["na"] };
function stripStatus() {
  try { const v = localStorage.getItem(STRIP_ST_KEY); if (STRIP_STATUS.some(([k]) => k === v)) return v; } catch { /* なにもしない */ }
  return "all";
}
function latestNearby(range, status = stripStatus()) {
  const me = S.myPos;
  if (!me) return [];
  const since = Date.now() - LATEST_H * 3600e3;
  const want = STATUS_GROUP[status];
  const seen = new Set(), list = [];
  for (const r of S.reports) { // 新しい順
    if (!(r.createdAt >= since)) continue; // 24時間より前の報告は出さない
    if ((r.flags || 0) >= HIDE_FLAGS || seen.has(r.storeId)) continue;
    if (!inGame(r.product) || (S.product && r.product !== S.product)) continue;
    seen.add(r.storeId); // お店ごとにいちばん新しい報告だけで判定する
    if (want && !want.includes(effStatus(r))) continue;
    const s = S.stores.find((x) => x.id === r.storeId);
    if (!s) continue;
    const d = distM(me, s) / 1000;
    if (d <= range) list.push({ s, r, d });
  }
  return list; // すでに新しい順
}
const STATUS_LABEL = { in: "在庫あり", low: "残りわずか", out: "売り切れ", soon: "入荷予定", na: "取り扱いなし" };
const STATUS_SHORT = { in: "🟦在庫有り", low: "⭐残りわずか", out: "売り切れ", soon: "入荷予定", na: "取り扱いなし" };
let stripTitleBusy = false;
function updateStockStrip() {
  const bar = $("#stockStrip");
  if (!bar) return;
  if (!isMember()) { bar.hidden = true; document.body.classList.remove("has-strip"); return; }
  // 全国・直近12時間の報告を、お店ごとに最新1件だけ。在庫あり・なし・取り扱いなしを含む
  const now = Date.now(), seen = new Set(), list = [];
  // 在庫の状態の絞りこみは使わず、いつも全部の報告を出す
  for (const r of S.reports) {
    if (seen.has(r.storeId) || (r.flags || 0) >= HIDE_FLAGS || !inGame(r.product)) continue;
    seen.add(r.storeId);
    if (now - r.createdAt > 12 * 3600e3) continue;
    const s = S.stores.find((x) => x.id === r.storeId);
    if (s) list.push({ s, r });
  }
  // 見出しのすぐ下に、新しい報告を3件まで常に出す（お店の名前・状態・報告した人の称号）
  bar.replaceChildren(
    el("button", { class: "strip-head", type: "button", onclick: openRecentReports, "aria-label": "新着の報告の一覧を見る" },
      el("span", { class: "sh-title", text: "🆕 新着の報告" }),
      el("span", { class: "sh-sub", text: "全国・12時間以内" }),
      el("span", { class: "sh-count", text: `${list.length}件` }),
      el("span", { class: "sh-more", text: "一覧 ›" })),
    el("div", { class: "strip-list" },
      ...activeAnnouncements().slice(0, 2).map((a) => {
        const s = S.stores.find((v) => v.id === a.storeId);
        return el("button", { class: "strip-row ann", type: "button", onclick: () => { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } },
          el("span", { class: "sr-top" },
            el("span", { class: "sr-st ann", text: `📣 ${LOT_KIND[a.kind].slice(2)}` }),
            el("b", { class: "sr-name", text: `${s.name}「${a.title}」` }),
            el("span", { class: "sr-time ann-when", text: annWhen(a) })),
          el("span", { class: "sr-who" },
            el("span", { class: "sr-nick", text: `👤 ${a.nickname || "名無し"}` }),
            titleOfUid(a.uid) ? el("span", { class: "sr-title", text: titleOfUid(a.uid) }) : null,
            el("span", { class: "sr-more", text: "告知一覧 ›", onclick: (e) => { e.stopPropagation(); openAnnouncements(); } })));
      }),
      ...(list.length ? [] : [el("div", { class: "strip-row empty", text: "まだ報告はありません。お店で見つけたら報告してね！" })]),
      ...list.slice(0, 3).map((x) => {
        const st = effStatus(x.r);
        const title = titleOfUid(x.r.uid);
        return el("button", { class: `strip-row ${st}`, type: "button",
          onclick: () => { S.map.setView([x.s.lat, x.s.lng], 16); openStore(x.s.id); } },
          el("span", { class: "sr-top" },
            el("span", { class: `sr-st ${st}`, text: STATUS_LABEL[st] || STATUS[st] || "" }),
            el("b", { class: "sr-name", text: x.s.name }),
            el("span", { class: "sr-time", text: timeAgo(x.r.createdAt) })),
          el("span", { class: "sr-who" },
            el("span", { class: "sr-nick", text: `👤 ${x.r.nickname || "名無し"}` }),
            title ? el("span", { class: "sr-title", text: title }) : null));
      })));
  // バーの高さに合わせて、下にある部品の位置をずらす
  requestAnimationFrame(() => document.documentElement.style.setProperty("--strip-extra", `${Math.max(0, bar.offsetHeight - 42)}px`));
  // 称号のデータがまだなら読みこんでから、もう一度かき直す
  const titleRs = [...list.slice(0, 3).map((x) => x.r), ...activeAnnouncements().slice(0, 2)];
  const need = titleRs.some((x) => x.uid && !uidKeys.has(x.uid));
  if (need && !stripTitleBusy) { stripTitleBusy = true; prepTitleKeys(titleRs).finally(() => { stripTitleBusy = false; updateStockStrip(); }); }
  bar.hidden = false;
  document.body.classList.add("has-strip");
}
// 最新の報告の一覧と、距離の設定
async function openLatest() {
  if (!isMember()) return openSheet(memberLock("最新の報告は会員限定です"));
  if (!S.myPos) { try { await getPos(); } catch { return toast("近くの報告を出すには、位置情報を許可してね"); } }
  const sel = el("select", { class: "range-sel", "aria-label": "表示する距離" },
    ...STRIP_OPTIONS.map((v) => el("option", { value: String(v), text: `${v}km以内`, selected: v === stripKm() })));
  const stSel = el("select", { class: "range-sel", "aria-label": "在庫の状態" },
    ...STRIP_STATUS.map(([v, t]) => el("option", { value: v, text: t, selected: v === stripStatus() })));
  const box = el("div");
  const draw = () => {
    const list = latestNearby(stripKm());
    box.replaceChildren(
      el("p", { class: "meta", text: `${list.length}件${list.length > 50 ? "（50件まで表示）" : ""}` }),
      ...(list.length ? list.slice(0, 50).map((x) => storeRow(x.s, x.r, x.d))
        : [el("p", { class: "small", text: `${stripKm()}km以内で、24時間以内の報告はまだありません。距離を広げるか、お店で見つけたら報告してね！` })]));
  };
  sel.onchange = () => { try { localStorage.setItem(STRIP_KEY, sel.value); } catch { /* なにもしない */ } draw(); updateStockStrip(); };
  stSel.onchange = () => { try { localStorage.setItem(STRIP_ST_KEY, stSel.value); } catch { /* なにもしない */ } draw(); updateStockStrip(); };
  draw();
  openSheet(el("h2", { text: "🆕 近くの最新の報告" }),
    el("p", { class: "sub", text: "24時間以内の報告を、新しい順に出しています（お店ごとにいちばん新しい報告）。上のバーには、全国の報告が状態に関係なく全部出ます。" }),
    el("label", { text: "表示する距離" }), sel,
    el("label", { text: "在庫の状態" }), stSel, box,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: closeSheet }));
}

// ---------- 周辺のお店・駅（OpenStreetMap） ----------
// まだ登録されていないお店と駅名を、地図を拡大したときだけ表示する
const PLACE_MIN_ZOOM = 14;   // これ以上拡大したら表示
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const KIND = { station: ["🚉", "駅"], conv: ["🏪", "コンビニ"], books: ["📚", "本屋"], mall: ["🏬", "商業施設"], hobby: ["🃏", "カード・ホビー店"], elec: ["🔌", "家電量販店"] };
export function placeKind(t = {}) {
  if (t.railway === "station") return "station";
  switch (t.shop) {
    case "convenience": return "conv";
    case "books": return "books";
    case "mall": case "department_store": return "mall";
    case "toys": case "games": case "hobby": case "anime": case "video_games": case "collector": return "hobby";
    case "supermarket": return /イオン|aeon/i.test(`${t.name || ""} ${t.brand || ""}`) ? "mall" : null;
    case "electronics": return "elec";
  }
  return null;
}
// コンビニのチェーン（ロゴは使わず、文字と色で見分ける）
const CHAINS = [
  ["seven", "セブン", /セブン|7-?eleven|seven/i, "#ee7c00", "#fff"],
  ["famima", "ファミマ", /ファミリーマート|ファミマ|familymart|family mart/i, "#00973c", "#fff"],
  ["lawson", "ローソン", /ローソン|lawson/i, "#0b5fb0", "#fff"],
  ["ministop", "ミニストップ", /ミニストップ|ministop/i, "#ffd400", "#1d2c6b"],
  ["daily", "デイリー", /デイリーヤマザキ|ヤマザキ|daily ?yamazaki/i, "#d7000f", "#fff"],
  ["seico", "セコマ", /セイコーマート|セコマ|seicomart|seico ?mart/i, "#f08300", "#fff"],
  ["poplar", "ポプラ", /ポプラ|poplar/i, "#b5121b", "#fff"],
  ["newdays", "NewDays", /newdays|ニューデイズ/i, "#00875a", "#fff"],
];
export function chainOf(text) {
  if (!text) return null;
  for (const [key, label, re, bg, fg] of CHAINS) if (re.test(text)) return { key, label, bg, fg };
  return null;
}
export function toPlace(e) {
  const t = e.tags || {};
  const kind = placeKind(t);
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  if (!kind || typeof lat !== "number" || typeof lng !== "number") return null;
  let name = clean(t["name:ja"] || t.name || t.brand || "", 40);
  const branch = clean(t["branch:ja"] || t.branch || "", 20);
  if (branch && !name.includes(branch)) name = clean(`${name} ${branch}`, 40); // 例：ローソン ＋ 天神北店
  if (!name) { if (kind === "station") return null; name = KIND[kind][1]; }
  if (kind === "station" && !name.endsWith("駅")) name += "駅";
  const addr = clean(t["addr:full"] || [t["addr:city"], t["addr:suburb"], t["addr:quarter"], t["addr:neighbourhood"], t["addr:block_number"], t["addr:housenumber"]].filter(Boolean).join(""), 120);
  const tagPref = PREFS.includes(t["addr:province"]) ? t["addr:province"] : "";
  const chain = kind === "conv" ? chainOf([t.brand, t["brand:ja"], t["brand:en"], t.name, t["name:ja"], t["name:en"]].filter(Boolean).join(" ")) : null;
  const hours = clean(t.opening_hours || "", 80);
  return { id: `${e.type}/${e.id}`, kind, name, lat, lng, addr, tagPref, chain, ...(hours ? { hours } : {}) };
}
const placeById = new Map();
const loadedCells = new Set(), loadingCells = new Set();
let placeTimer, placeWarned = false;
const CELL = 0.02; // 約2kmのマスごとに読み込んで覚えておく
function cellsIn(b) {
  const out = [];
  for (let y = Math.floor(b.getSouth() / CELL); y <= Math.floor(b.getNorth() / CELL); y++)
    for (let x = Math.floor(b.getWest() / CELL); x <= Math.floor(b.getEast() / CELL); x++) out.push([y, x]);
  return out;
}
async function fetchPlaces(s, w, n, e) {
  const bb = `${s},${w},${n},${e}`;
  const q = `[out:json][timeout:20];(nwr["shop"~"^(convenience|books|mall|department_store|toys|games|hobby|anime|video_games|collector|electronics)$"](${bb});nwr["shop"="supermarket"]["name"~"イオン|AEON"](${bb});nwr["railway"="station"](${bb}););out center 1500;`;
  return fetchOverpass(q);
}
async function fetchOverpass(q) {
  for (const url of OVERPASS) {
    try {
      const res = await fetch(url, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
      if (res.ok) return (await res.json()).elements || [];
    } catch { /* 次のサーバーを試す */ }
  }
  throw new Error("overpass");
}
async function loadPlaces() {
  if (S.placesMode === "off" || S.map.getZoom() < PLACE_MIN_ZOOM) return;
  const cells = cellsIn(S.map.getBounds()).filter(([y, x]) => !loadedCells.has(`${y}:${x}`) && !loadingCells.has(`${y}:${x}`));
  if (!cells.length || cells.length > 12) return;
  const ys = cells.map((c) => c[0]), xs = cells.map((c) => c[1]);
  const keys = cells.map(([y, x]) => `${y}:${x}`);
  keys.forEach((k) => loadingCells.add(k));
  try {
    const els = await fetchPlaces(Math.min(...ys) * CELL, Math.min(...xs) * CELL, (Math.max(...ys) + 1) * CELL, (Math.max(...xs) + 1) * CELL);
    for (const e of els) { const p = toPlace(e); if (p) placeById.set(p.id, p); }
    keys.forEach((k) => loadedCells.add(k));
    renderPlaces();
  } catch (e) {
    if (!placeWarned) { placeWarned = true; toast("周辺のお店を読み込めませんでした。少しあとで地図を動かしてみてね"); }
  } finally { keys.forEach((k) => loadingCells.delete(k)); }
}
function renderPlaces() {
  if (!S.places) return;
  S.places.clearLayers();
  renderDemo();
  if (S.placesMode === "off" || S.map.getZoom() < PLACE_MIN_ZOOM) return;
  const b = S.map.getBounds().pad(0.2);
  let n = 0;
  for (const p of placeById.values()) {
    if (!b.contains([p.lat, p.lng])) continue;
    if (S.placesMode === "conv" && p.kind !== "conv" && p.kind !== "station") continue;
    if (p.kind !== "station" && isRegistered(p)) continue; // 報告があるお店は色つきピンで出す
    if (++n > 600) break;
    // まだ投稿がないお店は名前を出さない。押すと名前が出る。駅名はいつも表示
    const showName = p.kind === "station";
    // 投稿がないお店はチェーン名も出さず、種類のアイコンだけ（コンビニは🏪）
    const node = el("div", { class: `poi ${p.kind}` }, el("span", { class: "poi-ic", text: KIND[p.kind][0] }), showName ? el("span", { class: "poi-name", text: p.name }) : null);
    const icon = L.divIcon({ className: "", html: node, iconSize: [24, 24], iconAnchor: [12, 12] });
    const station = p.kind === "station";
    const m = L.marker([p.lat, p.lng], { icon, title: p.name, keyboard: false, interactive: !station, zIndexOffset: station ? -300 : p.kind === "conv" ? -100 : -200 });
    if (!station) m.on("click", () => openPlace(p));
    m.addTo(S.places);
  }
}

// ---------- 福岡県のコンビニを全部「⚫」で表示 ----------
// 引いた地図でも県内の未登録コンビニが全部見える。拡大するとチェーン名の札に切り替わる
// 引いた地図での点の色（種類ごと）
const FK_COLOR = { conv: "#111111", books: "#0d9488", mall: "#7c3aed", hobby: "#db2777", elec: "#ea580c" };
const FK_KEY = "opmap-fukuoka-v4";
const FK_TTL = 24 * 3600e3; // 1日覚えておく
let fkPlaces = [];
// ① スマホに覚えている分をすぐ表示 → ② サイトに置いた data/fukuoka.json（毎日自動更新）で最新に
// → ③ それも無いときだけ OpenStreetMap に直接聞く（時間がかかる）
async function loadFukuoka() {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(FK_KEY)); } catch {}
  if (cached && Array.isArray(cached.list)) { setFukuoka(cached.list); renderFukuoka(); renderPlaces(); }
  if (cached && Date.now() - cached.t < FK_TTL && cached.src === "static") return;
  const pack = (els) => els.map(toPlace).filter((p) => p && FK_COLOR[p.kind])
    .map(({ id, kind, name, lat, lng, addr, chain }) => ({ id, kind, name, lat, lng, addr, chain }));
  let list = null, src = "static";
  for (const url of ["data/fukuoka.json", "https://raw.githubusercontent.com/treasure-card-map/treasure-card-map.github.io/main/data/fukuoka.json"]) {
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (res.ok) { const j = await res.json(); if (Array.isArray(j.elements) && j.elements.length) { list = pack(j.elements); break; } }
    } catch { /* 次を試す */ }
  }
  if (!list) {
    if (cached && Date.now() - cached.t < FK_TTL) return;
    src = "overpass";
    try {
      // コンビニ・本屋・商業施設（イオンモールなど）・カード／ホビー店
      list = pack(await fetchOverpass('[out:json][timeout:90];area["ISO3166-2"="JP-40"]->.a;(nwr["shop"~"^(convenience|books|mall|department_store|toys|games|hobby|anime|collector)$"](area.a);nwr["shop"="supermarket"]["name"~"イオン|AEON"](area.a););out center 12000;'));
    } catch {
      if (!cached) toast("福岡県のお店を読み込めませんでした。あとで開き直してみてね");
      return;
    }
  }
  setFukuoka(list);
  try { localStorage.setItem(FK_KEY, JSON.stringify({ t: Date.now(), src, list })); } catch {}
  renderFukuoka(); renderPlaces();
}
function setFukuoka(list) {
  fkPlaces = list.map((p) => ({ ...p, tagPref: "福岡県" }));
  for (const p of fkPlaces) if (!placeById.has(p.id)) placeById.set(p.id, p);
}
// ---------- 全国のコンビニ・ヨドバシ（県ごとのファイルを、地図に映った県だけ読む） ----------
const PREF_MIN_ZOOM = 8;   // これより引いた地図では全国の点は出さない（重くなるため）
let prefIndex = null, prefTimer;
const prefLists = new Map(), prefLoading = new Set();
async function loadPrefIndex() {
  if (prefIndex) return prefIndex;
  try {
    const res = await fetch("data/pref/index.json", { cache: "no-cache" });
    if (res.ok) prefIndex = (await res.json()).prefs || {};
  } catch { /* まだデータがない */ }
  return prefIndex;
}
async function loadPrefData() {
  if (S.placesMode === "off" || S.map.getZoom() < PREF_MIN_ZOOM) return;
  const idx = await loadPrefIndex();
  if (!idx) return;
  const b = S.map.getBounds();
  const want = Object.entries(idx).filter(([code, v]) => code !== "JP-40" && v.bbox &&
    !(v.bbox[0] > b.getNorth() || v.bbox[2] < b.getSouth() || v.bbox[1] > b.getEast() || v.bbox[3] < b.getWest()))
    .map(([code, v]) => [code, v.name]).filter(([code]) => !prefLists.has(code) && !prefLoading.has(code)).slice(0, 6);
  await Promise.all(want.map(async ([code, name]) => {
    prefLoading.add(code);
    try {
      const res = await fetch(`data/pref/${code}.json`);
      if (!res.ok) return;
      const j = await res.json();
      const list = (j.elements || []).map(toPlace).filter((p) => p && FK_COLOR[p.kind])
        .map((p) => ({ ...p, tagPref: p.tagPref || name }));
      prefLists.set(code, list);
      for (const p of list) if (!placeById.has(p.id)) placeById.set(p.id, p);
    } catch { /* 読めなかった県はあとでもう一度 */ } finally { prefLoading.delete(code); }
  }));
  if (want.length) { renderFukuoka(); renderPlaces(); }
}
function* dotPlaces() {
  yield* fkPlaces;
  if (S.map.getZoom() >= PREF_MIN_ZOOM) for (const list of prefLists.values()) yield* list;
}
function renderFukuoka() {
  if (!S.fk) return;
  S.fk.clearLayers();
  renderDemo();
  const z = S.map.getZoom();
  if (S.placesMode === "off" || z >= PLACE_MIN_ZOOM) return;
  const r = z < 9 ? 2.5 : z < 11 ? 3.5 : 5;
  const b = S.map.getBounds().pad(0.1);
  for (const p of dotPlaces()) {
    if (S.placesMode === "conv" && p.kind !== "conv") continue;
    if (!b.contains([p.lat, p.lng]) || isRegistered(p)) continue;
    L.circleMarker([p.lat, p.lng], { renderer: S.canvas, radius: r, weight: 1, color: "#fff", fillColor: "#6b7280", fillOpacity: 0.85 })
      .on("click", () => openPlace(placeById.get(p.id) || p)).addTo(S.fk);
  }
}
// コンビニの目印：チェーン名の札（色は上の表で決めた値だけを使う）
function cvsBadge(c) {
  const b = el("span", { class: "cvs", text: c ? c.label : "🏪 コンビニ" });
  if (c) { b.style.background = c.bg; b.style.color = c.fg; }
  return b;
}
// 「あった／少し／なかった」のかんたん報告ボタン
function quickButtons(onPick) {
  return el("div", { class: "quick" },
    el("p", { class: "quick-q", text: "ワンピースカード、あった？" }),
    el("div", { class: "quick-row" },
      ...[["in", "🟦 あった"], ["low", "⚠️ 少しあった"], ["out", "❌ 売り切れ"], ["na", "🚫 取り扱いなし"]].map(([k, t]) =>
        el("button", { type: "button", class: `q ${k}`, text: t, onclick: () => { haptic(); if (ready()) onPick(k); } }))));
}
// 未登録のお店を、報告や写真のときに自動で登録する（都道府県がわからなければ null）
async function storeForPlace(place, prefFallback = "") {
  const g = await placeGeo(place);
  const pref = g.pref || prefFallback;
  if (!pref) return null;
  const st = await S.backend.ensureStore(osmStoreId(place), { name: place.name, lat: +place.lat.toFixed(6), lng: +place.lng.toFixed(6), address: clean(g.addr || "", 120), pref });
  if (!S.stores.some((x) => x.id === st.id)) { S.stores.push(st); addPrefOption(st.pref); }
  return st;
}
// OpenStreetMapのお店は「osm_node_123」のような決まったIDで保存する（同じお店が二重にできない）
export const osmStoreId = (p) => "osm_" + p.id.replace("/", "_");
function isRegistered(p) {
  const sid = osmStoreId(p);
  return S.stores.some((s) => s.id === sid || (s.name === p.name && distM(s, p) < 60));
}
// 都道府県と住所を調べる（1回だけ）
function placeGeo(p) {
  if (!p.geo) {
    p.geo = geo(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=ja&lat=${p.lat}&lon=${p.lng}`)
      .then((pl) => ({ pref: p.tagPref || prefOf(pl.address), addr: (p.addr && p.addr.length >= 6) ? p.addr : (addrOf(pl.address) || p.addr) }))
      .catch(() => ({ pref: p.tagPref, addr: p.addr }));
  }
  return p.geo;
}
function openPlace(p) {
  // 住所：調べ終わったら書きかえる
  const addrLine = el("p", { class: "addr", text: p.addr ? `📍 ${p.tagPref || ""}${p.addr}` : "📍 住所を調べています…" });
  placeGeo(p).then((g) => {
    const full = `${g.pref || ""}${g.addr || ""}`;
    addrLine.textContent = full ? `📍 ${full}` : "📍 住所がわかりませんでした";
  });
  const repBtn = el("button", { class: "btn sec", type: "button", text: "📝 くわしく報告する", onclick: () => ready() && openReportForm({ id: null, name: p.name }, p) });
  openSheet(
    p.kind === "conv" ? el("div", { class: "sheet-badge" }, cvsBadge(p.chain)) : null,
    el("h2", { text: p.kind === "conv" ? p.name : `${KIND[p.kind][0]} ${p.name}` }),
    el("p", { class: "sub", text: KIND[p.kind][1] }),
    addrLine,
    el("p", { class: "small", text: "まだ在庫の報告がありません。見かけたら最初の報告をしてみよう！" }),
    quickButtons((k) => openReportForm({ id: null, name: p.name }, p, k)),
    repBtn,
    photoSection(null, async () => {
      const st = await storeForPlace(p);
      if (!st) throw new Error("no-pref");
      render();
      return st;
    }, p),
    el("a", { class: "btn ghost", href: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, target: "_blank", rel: "noopener noreferrer", text: "🧭 地図アプリで道案内", style: "text-align:center;text-decoration:none" }),
    el("p", { class: "small", text: "お店の情報：© OpenStreetMap contributors" }),
  );
}

// ---------- 下から出るパネル ----------
function openSheet(...nodes) {
  const body = $("#sheetBody");
  body.replaceChildren(...nodes.filter((n) => n != null && n !== false));
  $("#sheet").hidden = false;
  $("#sheet").scrollTop = 0;
}
function closeSheet() { $("#sheet").hidden = true; }

// ---------- ログインの有効期限：7日間使わなかったら自動でログアウト ----------
const SESSION_KEY = "opmap-last-active";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
function touchSession() { try { localStorage.setItem(SESSION_KEY, String(Date.now())); } catch { /* 保存できない端末 */ } }
function lastActive() {
  try { return Number(localStorage.getItem(SESSION_KEY)) || 0; } catch { return 0; }
}
// 記録がまだない人（この機能を入れる前からログインしていた人）は、今から数える
function sessionExpired() { const t = lastActive(); return t > 0 && Date.now() - t > SESSION_MS; }
async function expireIfIdle() {
  if (!S.user || !sessionExpired()) { if (S.user) touchSession(); return false; }
  try { await S.backend.signOut(); } catch (e) { console.warn(e); }
  try { localStorage.removeItem(SESSION_KEY); } catch { /* なにもしない */ }
  S.user = null; updateAccountBtn();
  toast("7日間使われなかったので、安全のためログアウトしました。もう一度ログインしてね"); S.reports = []; applyMemberUi(); if (S.layer) render();
  return true;
}

// ---------- ログインまわり ----------
function ready() {
  if (!S.user) { openLogin(); return false; }
  if (!S.user.emailVerified) { openVerify(); return false; }
  if (!S.user.nickname) { openNickname(); return false; }
  return true;
}
function busy(btn, fn) {
  return async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await fn(); } catch (e) { console.warn(e); toast(errMsg(e)); } finally { btn.disabled = false; }
  };
}
function openLogin() {
  logEvent("signup_view");
  const email = el("input", { type: "email", autocomplete: "email", inputmode: "email", maxLength: 254, placeholder: "you@example.com" });
  const pw = el("input", { type: "password", autocomplete: "current-password", minLength: 8, maxLength: 128, placeholder: "8文字以上" });
  const g = el("button", { class: "btn sec", type: "button", text: "Googleでログイン" });
  const login = el("button", { class: "btn", type: "button", text: "メールでログイン" });
  const signup = el("button", { class: "btn ghost", type: "button", text: "無料で新規登録" });
  const forgot = el("button", { class: "btn ghost", type: "button", text: "パスワードを忘れた" });
  const check = () => {
    const e = clean(email.value, 254), p = pw.value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw { code: "auth/invalid-email" };
    if (p.length < 8) throw { code: "auth/weak-password" };
    return [e, p];
  };
  g.onclick = busy(g, () => { touchSession(); return S.backend.signInGoogle(); });
  login.onclick = busy(login, () => { const a = check(); touchSession(); return S.backend.signInEmail(...a); });
  signup.onclick = busy(signup, async () => { const a = check(); touchSession(); await S.backend.signUpEmail(...a); toast("確認メールを送りました"); });
  forgot.onclick = busy(forgot, async () => {
    const e = clean(email.value, 254);
    if (!e) return toast("メールアドレスを入れてから押してね");
    await S.backend.resetPassword(e); toast("再設定メールを送りました（登録がある場合）");
  });
  openSheet(
    el("img", { class: "lock-art", src: "icons/pirate-ship.svg", alt: "", width: 120, height: 90 }),
    el("h2", { text: "無料会員になって宝物を探そう！" }),
    el("p", { class: "sub", text: "地図とお店の場所は登録なしで見られます。在庫状況・最新の報告・口コミ・抽選情報は、無料会員だけが見られます。" }),
    el("p", { class: "small", text: "✓ 在庫あり／売り切れが分かる　✓ 口コミ・評価が見られる　✓ 抽選情報が見られる　✓ お気に入りが端末を変えても残る" }),
    g, el("p", { class: "divider", text: "または" }),
    el("label", { text: "メールアドレス" }), email,
    el("label", { text: "パスワード" }), pw,
    login, signup, forgot,
    el("p", { class: "small", text: "公開されるのはニックネームだけです。メールアドレスは他の人に見えません。ログインすると、利用規約とプライバシーポリシーに同意したことになります。" }),
    aboutLink("📄 利用規約・プライバシーポリシーを読む"),
  );
}
function openVerify() {
  const done = el("button", { class: "btn", type: "button", text: "メールのリンクを押した！" });
  const again = el("button", { class: "btn ghost", type: "button", text: "確認メールをもう一度送る" });
  const out = el("button", { class: "btn ghost", type: "button", text: "ログアウト" });
  done.onclick = busy(done, async () => {
    S.user = await S.backend.refreshUser();
    updateAccountBtn();
    if (S.user?.emailVerified) { toast("確認できました！"); if (!S.user.nickname) openNickname(); else closeSheet(); }
    else toast("まだ確認できていません。メールを見てね");
  });
  again.onclick = busy(again, async () => { await S.backend.resendVerification(); toast("送りました"); });
  out.onclick = busy(out, async () => { await S.backend.signOut(); closeSheet(); });
  openSheet(el("h2", { text: "メールを確認してね" }),
    el("p", { class: "sub", text: "なりすまし防止のため、確認メールのリンクを押した人だけ投稿できます。迷惑メールフォルダも見てね。" }),
    done, again, out);
}
// 初回登録の任意項目（すべて「答えない」を選べる）
const GENDER_OPTS = [["none", "答えない"], ["male", "男性"], ["female", "女性"], ["other", "その他"]];
const AGE_OPTS = [["none", "答えない"], ["10s", "10代"], ["20s", "20代"], ["30s", "30代"], ["40s", "40代"], ["50s", "50代"], ["60plus", "60代以上"]];
const PREF_OPTS = [["none", "答えない"], ...PREFS.map((p) => [p, p])];
const optLabel = (opts, v) => (opts.find((o) => o[0] === v) || [])[1] || "";
// 使い方のひとことを、1日1回だけ出すための判定（端末ごと・日本時間の日付）
const HOWTO_KEY = "opmap-howto-day";
const jstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
function howToDue() { try { return localStorage.getItem(HOWTO_KEY) !== jstDay(); } catch { return false; } }
function markHowToShown() { try { localStorage.setItem(HOWTO_KEY, jstDay()); } catch { /* なにもしない */ } }
const TIPS = [
  "地図のピンが青いお店は、在庫ありの報告があるお店です。",
  "地図のピンが赤いお店は、在庫なし（売り切れ）の報告があるお店です。",
  "地図のピンがグレーのお店は、取り扱いなしの報告があるお店です。",
  "「在庫リスト」では、直近5時間の在庫ありのお店を見られます。",
  "画面の下のバーには、全国の直近12時間の報告が出ます。",
  "バーの見出しを押すと、新着の報告を一覧で見られます。",
  "お店を選んで「報告する」を押すと、いまの在庫を教えられます。",
  "報告すると、貢献ポイントがたまります。",
  "貢献ポイントがたまると、称号が上がります。",
  "称号は、右上のニックネームから見られます。",
  "まだだれも登録していないお店を最初に登録すると、「開拓者」になれます。",
  "開拓者になると、1店につき20貢献ポイントもらえます。",
  "「抽選情報」では、いま申し込めるカードの抽選を見られます。",
  "「新商品リスト」では、次に発売される商品の日付がわかります。",
  "お気に入りのお店は、❤️ボタンでいつでも見返せます。",
  "「お気に入り」の絞り込みで、登録したお店だけを表示できます。",
  "「今日の情報」の絞り込みで、今日の報告だけを見られます。",
  "都道府県で絞り込むと、住んでいる地域の情報だけを見られます。",
  "「地域のようす」では、都道府県ごとの在庫の数がわかります。",
  "「周辺：コンビニだけ」にすると、地図にコンビニだけが出ます。",
  "「未登録をかくす」を使うと、まだ登録されていないお店が消えます。",
  "地図を大きく拡大すると、まだ登録されていないお店や駅が出ます。",
  "報告の写真は、お店の在庫がよくわかるように撮ると役立ちます。",
  "写真を選んで、ほかの人の報告にいいね（👍）を押せます。",
  "ほかの人の報告が間違っていたら、通報で教えられます。",
  "「まだあった」「もうなかった」のボタンで、いまの状態を教えられます。",
  "「これから行く」を押すと、お店に向かっている人の数が出ます。",
  "フォローすると、その人の報告をあとで見つけやすくなります。",
  "お互いにフォローし合うと、🤝の印が出ます。",
  "お互いにフォローし合う人が在庫を報告すると、お知らせが届きます。",
  "設定の通知を入れると、お気に入りのお店の新しい報告がわかります。",
  "「ホーム画面に置く」を使うと、アプリをワンタップで開けます。",
  "ダークモードは、設定から切り替えられます。",
  "お店の登録は、現在地から3km以内のお店だけできます。",
  "報告のメモに、電話番号やメールアドレスは書けません。",
  "「マイページ」では、自分の報告と貢献ポイントを確かめられます。",
  "「ランキング」では、報告の多い人の順位が見られます。",
  "友だちを招待すると、1人につき50ベリーもらえます（最大5人まで）。",
  "招待された友だちが新規登録を完了すると、ベリーが入ります。",
  "「メニュー」から、使い方や利用規約を見られます。",
  "よくある質問は、「メニュー」から見られます。",
  "ニックネームは、報告といっしょにほかの人に見えます。本名は使わないでね。",
  "メールアドレスは、ほかの人には見えません。",
  "「アカウントを削除」をすると、自分の報告と写真がまとめて消えます。",
  "報告は、本当にいまの状態を教えてね。ウソは地図を見る人が困ります。",
  "店舗の在庫は、お店によって時間がかわります。見つけたら、すぐ報告してね。",
  "在庫の報告が古いと、ピンが薄く見えます。新しい情報がありがたいです。",
  "「抽選」は、自分で登録すると、ほかの人にも見えるようになります。",
  "お店の情報は、みんなで作る地図です。知っているお店を登録してね。",
  "いい報告をすると、ほかの人の役に立って、ポイントもたまります。",
];
// 運営からのお知らせ（data/notices.json を編集して出す。全員が見られる）
// ---------- 長押しで動かせるボタン（位置はこの端末に保存） ----------
const BTN_POS_KEY = "tcm_btn_pos";
const MOVABLE = ["#noticeBtn", "#locateBtn", "#instaShareFab", "#xShareFab", "#addStoreBtn"];
function loadBtnPos() { try { return JSON.parse(localStorage.getItem(BTN_POS_KEY)) || {}; } catch { return {}; } }
function saveBtnPos(p) { try { localStorage.setItem(BTN_POS_KEY, JSON.stringify(p)); } catch { /* なにもしない */ } }
// 画面の外に出ないように場所を整える（x・yは画面の幅・高さに対する割合）
function placeBtn(b, p) {
  if (!p) { b.classList.remove("moved"); b.style.left = b.style.top = ""; return; }
  b.classList.add("moved");
  const w = b.offsetWidth, h = b.offsetHeight;
  const x = Math.min(Math.max(4, p.x * innerWidth), innerWidth - w - 4);
  const y = Math.min(Math.max(4, p.y * innerHeight), innerHeight - h - 4);
  b.style.left = `${Math.round(x)}px`; b.style.top = `${Math.round(y)}px`;
}
function initMovableButtons() {
  const pos = loadBtnPos();
  for (const sel of MOVABLE) {
    const b = document.querySelector(sel);
    if (!b || b.dataset.movable) continue;
    b.dataset.movable = "1";
    b.classList.add("movable");
    if (pos[sel]) placeBtn(b, pos[sel]);
    let timer = 0, drag = false, sx = 0, sy = 0, dx = 0, dy = 0, justMoved = false;
    const cancel = () => { clearTimeout(timer); timer = 0; };
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    b.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      sx = e.clientX; sy = e.clientY;
      cancel();
      timer = setTimeout(() => {
        timer = 0; drag = true;
        const r = b.getBoundingClientRect();
        dx = sx - r.left; dy = sy - r.top;
        b.classList.add("moved", "dragging");
        b.style.left = `${r.left}px`; b.style.top = `${r.top}px`;
        try { b.setPointerCapture(e.pointerId); } catch { /* なにもしない */ }
        try { navigator.vibrate?.(20); } catch { /* なにもしない */ }
      }, 450);
    });
    b.addEventListener("pointermove", (e) => {
      if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel();
      if (!drag) return;
      e.preventDefault();
      placeBtn(b, { x: (e.clientX - dx) / innerWidth, y: (e.clientY - dy) / innerHeight });
    });
    const end = () => {
      cancel();
      if (!drag) return;
      drag = false; justMoved = true;
      b.classList.remove("dragging");
      const r = b.getBoundingClientRect();
      const all = loadBtnPos(); all[sel] = { x: r.left / innerWidth, y: r.top / innerHeight }; saveBtnPos(all);
      setTimeout(() => { justMoved = false; }, 400);
    };
    b.addEventListener("pointerup", end);
    b.addEventListener("pointercancel", end);
    // 動かした直後は、ボタンを押したことにしない
    b.addEventListener("click", (e) => { if (justMoved) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }
  addEventListener("resize", () => { const p = loadBtnPos(); for (const sel of MOVABLE) { const b = document.querySelector(sel); if (b && p[sel]) placeBtn(b, p[sel]); } });
}
function resetBtnPos() {
  saveBtnPos({});
  for (const sel of MOVABLE) { const b = document.querySelector(sel); if (b) placeBtn(b, null); }
  toast("ボタンの位置を元に戻しました");
}
// どのお知らせを見たか（端末ごとに記録）。見ていないものは「NEW」にする
const NOTICE_SEEN_KEY = "tcm_notice_seen";
const noticeKey = (n) => n ? String(n.id || (n.date || "") + (n.title || "")) : "";
async function loadNotices() {
  try {
    const res = await fetch("data/notices.json", { cache: "no-cache" });
    return res.ok ? ((await res.json()).notices || []) : [];
  } catch { return []; }
}
function seenNotices(list) {
  let raw = ""; try { raw = localStorage.getItem(NOTICE_SEEN_KEY) || ""; } catch { /* なにもしない */ }
  try { const a = JSON.parse(raw); if (Array.isArray(a)) return new Set(a); } catch { /* 古い形式 */ }
  // 古い形式（最後に見た1件だけ）：それより前のお知らせは見たことにする
  const i = list.findIndex((n) => noticeKey(n) === raw);
  return new Set(i < 0 ? [] : list.slice(i).map(noticeKey));
}
function markNoticesSeen(list) {
  try { localStorage.setItem(NOTICE_SEEN_KEY, JSON.stringify(list.slice(0, 50).map(noticeKey))); } catch { /* なにもしない */ }
}
function setNoticeBadge(n) {
  const dot = document.querySelector(".notice-dot");
  if (!dot) return;
  dot.hidden = !n;
  dot.textContent = n ? "NEW" : "";
  document.querySelector("#noticeBtn")?.classList.toggle("has-new", !!n);
}
async function checkNoticeDot() {
  const list = await loadNotices();
  const seen = seenNotices(list);
  setNoticeBadge(list.filter((n) => !seen.has(noticeKey(n))).length);
}
async function openNotices() {
  openSheet(el("h2", { text: "📢 お知らせ" }), el("p", { class: "sub", text: "読み込み中…" }));
  const list = await loadNotices();
  const seen = seenNotices(list);
  markNoticesSeen(list);
  setNoticeBadge(0);
  openSheet(el("h2", { text: "📢 お知らせ" }),
    ...(list.length ? list.map((n) => {
      const isNew = !seen.has(noticeKey(n));
      return el("div", { class: `report notice-item${isNew ? " is-new" : ""}` },
        el("div", { class: "meta" }, isNew ? el("span", { class: "notice-new", text: "🆕 新着" }) : null, el("span", { text: n.date || "" })),
        el("b", { text: n.title || "" }),
        el("p", { class: "small notice-body", text: n.body || "" }));
    }) : [el("p", { class: "small", text: "お知らせはまだありません。" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: closeSheet }));
}
// 今日のひとこと（登録者向け・50パターンを1日に1つずつ）
function showHowTo() {
  const day = Math.floor((Date.now() + 9 * 3600e3) / 864e5);
  const tip = TIPS[day % TIPS.length];
  openSheet(el("h2", { text: "💡 今日のひとこと" }),
    el("p", { class: "how-tip", text: tip }),
    el("button", { class: "btn", type: "button", text: "はじめる", onclick: closeSheet }));
}
// 既存の登録者向け：任意項目の入力（あとで、でいつでも閉じられる）
function openExtraProfile() {
  const mkSel = (opts, label) => el("select", { class: "range-sel", "aria-label": label },
    ...opts.map(([v, t]) => el("option", { value: v, text: t })));
  const genderSel = mkSel(GENDER_OPTS, "性別");
  const ageSel = mkSel(AGE_OPTS, "年齢");
  const prefSel = mkSel(PREF_OPTS, "利用する都道府県");
  const save = el("button", { class: "btn", type: "button", text: "保存する" });
  save.onclick = busy(save, async () => {
    await S.backend.setProfileExtra({ gender: genderSel.value, ageGroup: ageSel.value, prefecture: prefSel.value });
    toast("保存しました。ありがとうございます");
    closeSheet();
  });
  const later = el("button", { class: "btn ghost", type: "button", text: "あとで" });
  later.onclick = () => closeSheet();
  openSheet(el("h2", { text: "お願い（任意）" }),
    el("p", { class: "sub", text: "利用する地域の傾向を知りたいので、次の3つを任意で教えてください。「答えない」でもOKです。運営者だけが見られ、ほかの人には表示しません。" }),
    el("label", { text: "性別" }), genderSel,
    el("label", { text: "年齢" }), ageSel,
    el("label", { text: "利用する都道府県" }), prefSel,
    save, later);
}
function openNickname(after) {
  const firstTime = !S.user?.nickname;
  const input = el("input", { type: "text", maxLength: 20, placeholder: "例：お宝ハンター", value: S.user?.nickname || "" });
  const mkSel = (opts, label) => el("select", { class: "range-sel", "aria-label": label },
    ...opts.map(([v, t]) => el("option", { value: v, text: t })));
  const genderSel = mkSel(GENDER_OPTS, "性別");
  const ageSel = mkSel(AGE_OPTS, "年齢");
  const prefSel = mkSel(PREF_OPTS, "利用する都道府県");
  const save = el("button", { class: "btn", type: "button", text: "決定" });
  save.onclick = busy(save, async () => {
    const n = clean(input.value, 20);
    if (!n) return toast("ニックネームを入れてね");
    if (/@/.test(n)) return toast("記号の @ は使えません");
    if (textProblem(n)) return toast(textProblem(n));
    if (NICK_NG.test(n)) return toast("運営・公式とまちがえやすい名前は使えません");
    const extra = firstTime ? { gender: genderSel.value, ageGroup: ageSel.value, prefecture: prefSel.value } : {};
    await S.backend.setNickname(n, extra);
    S.user = { ...S.user, nickname: n };
    if (firstTime) { claimInviteOnce(); logEvent("signup_complete"); syncFavorites(); }
    updateAccountBtn(); toast("ニックネームを保存しました");
    after ? after() : closeSheet();
    if (firstTime) maybeWelcome();
  });
  const extraNodes = firstTime ? [
    el("p", { class: "sub", text: "次の3つは任意です。「答えない」を選べます。運営者だけが見られ、ほかの人には表示しません。" }),
    el("label", { text: "性別" }), genderSel,
    el("label", { text: "年齢" }), ageSel,
    el("label", { text: "利用する都道府県" }), prefSel] : [];
  openSheet(el("h2", { text: "ニックネーム" }), el("p", { class: "sub", text: "報告といっしょに表示されます（20文字まで）。本名はやめておこう。" }),
    el("label", { text: "ニックネーム" }), input, ...extraNodes, save);
}
// 好きな冒険スタイル（オリジナル表現。以前の保存値がある場合は「その他」としてそのまま保持）
const PROFILE_CHARS = ["宝探し名人", "地図を読むのが好き", "コンビニ巡り派", "書店巡り派", "家電量販店巡り派", "シングルカード収集家", "BOX開封派", "抽選ハンター", "のんびり航海派", "スピード重視派"];
// 写真を、まん中で切り取って240×240の画像にする（無料のまま保存できる大きさ）
async function photoToIcon(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // 航海日誌で大きく出すので、なるべく大きく保存する。ただし保存できる大きさ（約58,000文字）を超えないように、少しずつ小さく・軽くする
    const m = Math.min(img.naturalWidth, img.naturalHeight);
    for (const size of [240, 200, 160, 128]) {
      const c = document.createElement("canvas");
      c.width = size; c.height = size;
      c.getContext("2d").drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) / 2, m, m, 0, 0, size, size);
      for (const q of [0.85, 0.7, 0.55]) {
        let out = c.toDataURL("image/webp", q);
        if (!out.startsWith("data:image/webp")) out = c.toDataURL("image/jpeg", q);
        if (out.length <= 58000) return out;
      }
    }
    throw new Error("画像が大きすぎます");
  } finally { URL.revokeObjectURL(url); }
}
// ---------- ホーム画面に追加（Android・PCは1タップ。iPhoneは手順を案内） ----------
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; });
function isInstalled() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}
// 上に出す、目立つ「ホーム画面に置く」バナー（ホーム画面から開いているときと、閉じたあとは出さない）
function initHomeBanner() {
  const b = $("#homeBanner");
  if (!b || isInstalled()) return;
  let off = false;
  try { off = localStorage.getItem("homeBannerOff") === "1"; } catch { /* 保存できなくても出す */ }
  if (off) return;
  b.hidden = false;
  $("#homeBannerGo").onclick = () => addToHome();
  $("#homeBannerX").onclick = () => {
    b.hidden = true;
    try { localStorage.setItem("homeBannerOff", "1"); } catch { /* ok */ }
  };
}
// ---------- 近くの在庫のお知らせ（アプリを開いている間だけ・この端末の中だけで計算） ----------
const NEAR_KEY = "nearAlertOn", NEAR_M = 500;
const nearAlerted = new Map(); // お店ID → 最後に知らせた時刻（同じお店は3時間に1回まで）
let nearAudio = null;
function nearAlertOn() { try { return localStorage.getItem(NEAR_KEY) === "1"; } catch { return false; } }
function beepNear() {
  try {
    if (!nearAudio) nearAudio = new (window.AudioContext || window.webkitAudioContext)();
    const o = nearAudio.createOscillator(), g = nearAudio.createGain();
    o.frequency.value = 880; g.gain.value = 0.25;
    o.connect(g); g.connect(nearAudio.destination);
    o.start(); o.stop(nearAudio.currentTime + 0.5);
  } catch { /* 音が出せなくても、画面の表示は出す */ }
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch { /* ok */ }
}
function checkNearbyAlert() {
  if (!nearAlertOn() || !S.myPos) return;
  const hits = latestNearby(NEAR_M / 1000, "in");
  for (const h of hits) {
    const last = nearAlerted.get(h.s.id) || 0;
    if (Date.now() - last < 3 * 3600e3) continue;
    nearAlerted.set(h.s.id, Date.now());
    beepNear();
    toast(`📍 近くに在庫有り：${h.s.name}（約${Math.round(h.d * 1000)}m）`);
    return;
  }
}
function toggleNearAlert() {
  const on = !nearAlertOn();
  try { localStorage.setItem(NEAR_KEY, on ? "1" : "0"); } catch { /* ok */ }
  if (on) {
    // iPhoneは、音を出すのに画面のタップが必要なので、ここで準備する
    try { if (!nearAudio) nearAudio = new (window.AudioContext || window.webkitAudioContext)(); if (nearAudio.resume) nearAudio.resume(); } catch { /* ok */ }
    if (!navigator.geolocation) toast("この端末では現在地が使えません");
    else toast("近くの在庫を、画面を開いている間お知らせします");
  } else toast("近くのお知らせを止めました");
  openAccount();
}
function addToHome() {
  if (isInstalled()) return toast("もうホーム画面にあります");
  if (installPrompt) {
    installPrompt.prompt();
    installPrompt.userChoice.finally(() => { installPrompt = null; });
    return;
  }
  openSheet(el("h2", { text: "📲 ホーム画面に追加" }),
    el("p", { class: "sub", text: "iPhoneは、次の手順で追加できます。（Safariで開いているときだけ）" }),
    el("ol", {},
      el("li", { text: "画面の下の「共有」ボタン（四角から矢印が出ているマーク）を押す" }),
      el("li", { text: "「ホーム画面に追加」を選ぶ" }),
      el("li", { text: "「追加」を押す。ホーム画面に「トレカマップ」が出ます" })),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openAccount }));
}
function openProfileEdit() {
  if (!ready()) return;
  let icon = "";
  const preview = el("div", { class: "icon-now" });
  const isPhoto = (v) => v && v.startsWith("data:image/");
  const showPreview = () => {
    preview.replaceChildren(isPhoto(icon) ? el("img", { class: "icon-photo", src: icon, alt: "選んだ写真" }) : el("span", { class: "icon-emoji", text: icon || "未選択" }));
  };
  const file = el("input", { type: "file", accept: "image/*" });
  file.onchange = async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    try { icon = await photoToIcon(f); showPreview(); }
    catch (e) { console.warn(e); msg.textContent = "写真を読み込めませんでした。別の写真で試してください。"; }
  };
  const bio = el("input", { type: "text", maxlength: "60", placeholder: "例：週末に地元の店を回っています" });
  let character = "";
  const charSel = el("select", { "aria-label": "好きな冒険スタイル" }, el("option", { value: "", text: "選ばない" }),
    ...PROFILE_CHARS.map((c) => el("option", { value: c, text: c })), el("option", { value: "__other", text: "その他（自分で入力）" }));
  const charOther = el("input", { type: "text", maxlength: "20", placeholder: "キャラ名を入力（20文字まで）", hidden: true });
  charSel.onchange = () => { charOther.hidden = charSel.value !== "__other"; };
  const msg = el("p", { class: "small", text: "" });
  const save = el("button", { class: "btn", type: "button", text: "保存する", onclick: async () => {
    if (!icon) return (msg.textContent = "アイコンを選んでください");
    const b = bio.value.trim();
    if (b.length > 60) return (msg.textContent = "自己紹介は60文字までです");
    const ch = charSel.value === "__other" ? charOther.value.trim() : charSel.value;
    if (charSel.value === "__other" && !ch) return (msg.textContent = "キャラ名を入力してください");
    save.disabled = true;
    try { await S.backend.saveMyProfile({ icon, bio: b, character: ch }); S.myIcon = icon; updateAccountBtn(); toast("保存しました"); openAccount(); }
    catch (e) { console.warn(e); save.disabled = false; msg.textContent = `保存できませんでした（${String(e?.code || e?.message || "不明").slice(0, 60)}）`; }
  } });
  S.backend.getMyProfile().then((p) => { icon = p.icon || ""; bio.value = p.bio || ""; const pc = p.character || ""; if (PROFILE_CHARS.includes(pc)) { charSel.value = pc; } else if (pc) { charSel.value = "__other"; charOther.value = pc; charOther.hidden = false; } showPreview(); }).catch(() => { showPreview(); });
  openSheet(el("h2", { text: "アイコンと自己紹介" }),
    el("p", { class: "sub", text: "写真フォルダの写真をアイコンにできます。自己紹介は60文字まで。" }),
    el("label", { text: "今のアイコン" }), preview,
    el("label", { text: "写真フォルダから選ぶ" }), file,
    el("label", { text: "好きな冒険スタイル" }), charSel, charOther,
    el("label", { text: "自己紹介" }), bio, msg, save,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openAccount }));
}
// 航海日誌（WANTEDポスター）の部品：写真・名前・懸賞金。背景の手配書画像（icons/wanted-poster.jpg）の上に置く
function voyageCard(name) {
  const frame = el("div", { class: "w-frame" }, el("img", { src: "icons/straw-hat.svg", alt: "" }));
  const wName = el("div", { class: "w-name", text: name || "名無し" });
  // 名前が長いときは、文字を小さくして枠の中に収める（最小でも約3.5%の大きさ）
  const nameLen = [...(name || "名無し")].length;
  wName.style.fontSize = `${Math.max(3.5, Math.min(9, 68 / nameLen)).toFixed(2)}cqw`;
  const wBounty = el("div", { class: "w-bounty", text: "฿ …-" });
  const poster = el("div", { class: "voyage-card wanted-poster", role: "img", "aria-label": `${name || "名無し"}の手配書風プロフィール` },
    frame, wName, wBounty);
  return { poster, frame, wBounty, wName };
}
function setPosterIcon(frame, icon) {
  if (!icon) return;
  frame.replaceChildren(icon.startsWith("data:image/") ? el("img", { src: icon, alt: "" }) : el("span", { class: "w-emoji", text: icon }));
}
// ---------- マイページの部品（アイコン・題名・説明・矢印／スイッチ） ----------
function mpRow(icon, title, sub, onclick, color = "blue", toggle) {
  const right = toggle === undefined ? el("span", { class: "mp-chev", text: "›" })
    : el("span", { class: "mp-switch" + (toggle ? " on" : ""), role: "switch", "aria-checked": toggle ? "true" : "false" });
  return el("button", { class: "mp-row", type: "button", onclick },
    el("span", { class: `mp-ic ${color}`, text: icon }),
    el("span", { class: "mp-body" }, el("b", { text: title }), sub ? el("small", { text: sub }) : null),
    right);
}
function mpGroup(title, ...rows) {
  return el("section", { class: "mp-group" }, el("h3", { class: "mp-group-h", text: title }), el("div", { class: "mp-list" }, ...rows));
}
async function openAccount() {
  if (!S.user || !S.user.emailVerified || !S.user.nickname) return void ready();
  const stat = el("div", { class: "stat" }, el("div", {}, el("b", { text: "…" }), "報告"), el("div", {}, el("b", { text: "…" }), "もらった👍"), el("div", {}, el("b", { text: "…" }), "開拓"));
  const nick = mpRow("🏷", "ニックネームを変える", "地図に出る名前", null, "blue");
  const out = el("button", { class: "mp-text-btn", type: "button", text: "ログアウト" });
  const del = el("button", { class: "mp-text-btn danger", type: "button", text: "アカウントを削除" });
  nick.addEventListener("click", () => openNickname(openAccount));
  out.onclick = busy(out, async () => { await S.backend.signOut(); closeSheet(); toast("ログアウトしました"); });
  del.onclick = openDeleteAccount;
  const titleLine = el("p", { class: "title-line", text: "" });
  const ptBig = el("p", { class: "pt-big", text: "貢献ポイント … pt" });
  const ptFill = el("div", { class: "pt-fill" });
  const ptBar = el("div", { class: "pt-bar", role: "progressbar", "aria-label": "次の称号までの進み具合" }, ptFill);
  const ptNext = el("p", { class: "pt-next", text: "" });
  const badgeBox = el("div", { class: "badges" });
  const shareSub = el("span", { class: "mp-cta-sub", text: "1日後に+100pt" });
  const shareLine = el("button", { class: "mp-cta insta", type: "button", onclick: () => openInstaShare(openAccount) },
    el("span", { class: "mp-cta-ic", text: "📸" }), el("span", { class: "mp-cta-t", text: "インスタでシェア" }), shareSub);
  const acc = voyageCard(S.user.nickname);
  const profText = el("p", { class: "note", text: "" });
  const followersBtn = el("button", { class: "btn sec", type: "button", text: "フォロワー …人", onclick: () => openFollowList("followers") });
  const followingBtn = el("button", { class: "btn sec", type: "button", text: "フォロー中 …人", onclick: () => openFollowList("following") });
  const followLine = el("div", { class: "follow-counts" }, followersBtn, followingBtn);
  const titleTable = el("div", { class: "title-list" },
    el("h3", { text: "称号一覧" }),
    ...TITLES.map((t, i) => el("div", { class: "title-row" + (myTitle()?.name === t.name ? " now" : "") },
      el("span", { text: `${t.icon} ${t.name}` }),
      el("span", { class: "title-pt", text: `${t.pt.toLocaleString("ja-JP")}pt〜${i + 1 < TITLES.length ? (TITLES[i + 1].pt - 1).toLocaleString("ja-JP") + "pt" : ""}` }))));
  openSheet(el("h2", { text: "📖 マイページ（航海日誌）" }), el("img", { class: "lock-art", src: "icons/pirate-compass.svg", alt: "", width: 72, height: 72 }), acc.poster, followLine, profText, titleLine, ptBig, ptBar, ptNext, titleTable, el("p", { class: "sub", text: "報告1回＝10pt、👍1つ＝5pt、開拓1店＝20pt、招待1人＝50ベリー（最大5人まで）、ミッション1つ＝5pt、インスタでシェア＝100ポイント（1回・1日後）" }), stat,
    el("h3", { class: "mini-h", text: "🎖 バッジ" }), badgeBox,
    // ポイントがもらえる2つ（目立つカード）
    el("div", { class: "mp-cta-grid" },
      el("button", { class: "mp-cta invite", type: "button", onclick: openInvite },
        el("span", { class: "mp-cta-ic", text: "🎁" }), el("span", { class: "mp-cta-t", text: "友だちを招待" }), el("span", { class: "mp-cta-sub", text: "1人ごとに+50ベリー" })),
      shareLine),
    // 運営からのメッセージ（未読があれば赤い印）
    el("button", { class: "mp-msg" + (welcomeSeen() ? "" : " unread"), type: "button", onclick: openWelcome },
      el("span", { class: "mp-ic red", text: "💌" }),
      el("span", { class: "mp-body" }, el("b", { text: "運営からのメッセージ" }), el("small", { text: welcomeSeen() ? "改善してほしい点もここから送れます" : "新しいメッセージが届いています" })),
      welcomeSeen() ? el("span", { class: "mp-chev", text: "›" }) : el("span", { class: "mp-dot", text: "1" })),
    mpGroup("📚 あなたの記録",
      mpRow("❤️", "お気に入り店舗", "よく行くお店をすぐ開ける", openFavorites, "red"),
      mpRow("🗂", "自分の口コミ履歴", "これまでの報告を見る", () => openUserPage(S.user.uid), "blue"),
      mpRow("🏆", "月間ランキング・表彰", "今月の順位をチェック", openRanking, "gold"),
      mpRow("🏴", "開拓者ランキング", "最初にお店を登録した人", openPioneers, "green")),
    mpGroup("⚙️ プロフィール・設定",
      mpRow("✏️", "アイコンと自己紹介", "手配書の写真と紹介文", openProfileEdit, "gold"),
      nick,
      mpRow("📍", "近くの在庫のお知らせ", "画面を開いている間お知らせ", toggleNearAlert, "green", nearAlertOn()),
      mpRow("📲", "ホーム画面に追加", "アプリのようにすぐ開ける", addToHome, "blue")),
    S.isAdmin ? mpGroup("🛠 運営者", mpRow("🛠", "運営者の管理画面", "", openAdmin, "gold")) : null,
    el("div", { class: "mp-footer" }, aboutLink("ℹ️ このアプリについて・規約"), out, del),
    el("details", { class: "hall" }, el("summary", { class: "small", text: "あなたのユーザーID（運営者の設定に使います）" }),
      el("p", { class: "small", style: "user-select:all;word-break:break-all", text: S.backend.isDemo ? "me" : S.user.uid })));
  // 自分のフォロワー数・フォロー中の数
  if (!S.backend.isDemo) S.backend.followCounts(S.user.uid).then((c) => { followersBtn.textContent = `フォロワー ${c.followers}人`; followingBtn.textContent = `フォロー中 ${c.following}人`; }).catch(() => {});
  // 航海日誌の写真・キャラ・自己紹介（自分のプロフィールから読む）
  S.backend.getMyProfile().then((p) => {
    setPosterIcon(acc.frame, p.icon);
    profText.textContent = [p.character ? `好きな冒険スタイル：${p.character}` : "", p.bio || ""].filter(Boolean).join("\n");
  }).catch(() => {});
  try {
    const st = await S.backend.myStats();
    const b = stat.querySelectorAll("b");
    const pioneered = S.stores.filter((s) => s.createdBy && s.createdBy === S.user.uid).length;
    b[0].textContent = st.reports; b[1].textContent = st.likes; b[2].textContent = pioneered;
    let shareAt = 0;
    try { shareAt = await S.backend.myShare(); } catch { /* 読めなくても続ける */ }
    const pt = st.reports * 10 + st.likes * 5 + pioneered * PIONEER_PT + shareBonus(shareAt) + await inviteBerry(S.user.uid);
    shareSub.textContent = !shareAt ? `1日後に+${SHARE_PT}pt`
      : shareBonus(shareAt) ? `+${SHARE_PT}pt 受け取りずみ✓`
      : `あと${Math.ceil((SHARE_WAIT_MS - (Date.now() - shareAt)) / 3600e3)}時間で+${SHARE_PT}pt`;
    saveMyTitle(pt);
    const t = titleFor(pt);
    titleLine.textContent = t.next ? `${t.icon} ${t.name}（次の「${t.next.name}」まであと${t.next.pt - pt}pt）` : `${t.icon} ${t.name}`;
    ptBig.textContent = `貢献ポイント ${pt} pt`;
    acc.wBounty.textContent = `฿ ${pt.toLocaleString("ja-JP")}-`;
    const pct = t.next ? Math.max(0, Math.min(100, ((pt - t.pt) / (t.next.pt - t.pt)) * 100)) : 100;
    ptFill.style.width = `${Math.round(pct)}%`;
    ptBar.setAttribute("aria-valuenow", String(Math.round(pct)));
    ptNext.textContent = t.next ? `次の称号「${t.next.icon} ${t.next.name}」まであと ${t.next.pt - pt} ポイント（${Math.round(pct)}%）` : "いまの最高の称号です！";
    let times = [];
    try { times = await S.backend.myReportTimes(); } catch { /* 読めなくてもバッジは出す */ }
    const streak = bestStreak(times);
    badgeBox.replaceChildren(...BADGES.map((x) => {
      const got = x.test({ reports: st.reports, likes: st.likes, pioneered, streak });
      return el("div", { class: "badge-item" + (got ? " got" : ""), title: x.hint },
        el("span", { class: "b-ic", text: got ? x.icon : "🔒" }), el("span", { class: "b-name", text: x.name }), el("span", { class: "b-hint", text: x.hint }));
    }));
  } catch (e) {
    console.warn(e);
    // 読めなかった時は、自動で作られた数字（data/titles.json）を出す。なければ前に保存した貢献ポイントを出す
    const fs = await titleStatsFromFile();
    if (fs) {
      const b = stat.querySelectorAll("b");
      b[0].textContent = fs.reports ?? 0; b[1].textContent = fs.likes ?? 0; b[2].textContent = fs.pioneer ?? 0;
      const txt = `貢献ポイント ${Number(fs.pt || 0).toLocaleString("ja-JP")} pt`;
      ptBig.textContent = txt; acc.wBounty.textContent = `฿ ${Number(fs.pt || 0).toLocaleString("ja-JP")}-`;
      saveMyTitle(fs.pt || 0);
    }
    // 読めなかった時は、前に保存した貢献ポイントを出す（なければ読めなかったと出す）
    if (fs) return;
    const saved = myTitle();
    const txt = saved && Number.isFinite(saved.pt) ? `貢献ポイント ${saved.pt.toLocaleString("ja-JP")} pt` : `貢献ポイントを読めませんでした（${String(e?.code || e?.message || "不明").slice(0, 60)}）`;
    ptBig.textContent = txt;
    acc.wBounty.textContent = saved && Number.isFinite(saved.pt) ? `฿ ${saved.pt.toLocaleString("ja-JP")}-` : "฿ …-";
    titleLine.textContent = saved ? `${saved.icon} ${saved.name}` : "";
  }
}
// ---------- 運営からのお礼メッセージ（登録した人に1回だけ自動で表示。マイページからいつでも読める） ----------
const WELCOME_V = "1"; // 文章を大きく変えたときに数字を上げると、もう一度みんなに表示される
const welcomeKey = () => `opmap-welcome-${S.backend?.isDemo ? "me" : S.user?.uid || ""}`;
function welcomeSeen() { try { return localStorage.getItem(welcomeKey()) === WELCOME_V; } catch { return true; } }
function markWelcomeSeen() { try { localStorage.setItem(welcomeKey(), WELCOME_V); } catch { /* なにもしない */ } updateAccountBtn(); }
// 登録が終わった人に、まだ見ていなければ自動で開く（ほかの画面を開いているときはじゃましない）
function maybeWelcome(tries = 0) {
  if (!S.user?.emailVerified || !S.user?.nickname || welcomeSeen() || tries > 40) return;
  setTimeout(() => {
    if (welcomeSeen()) return;
    // ほかの画面やXのお知らせが出ているあいだは待って、閉じたら表示する
    const busyNow = !$("#sheet").hidden || $("#xModal")?.hidden === false || $("#guide")?.hidden === false;
    if (busyNow) return maybeWelcome(tries + 1);
    openWelcome();
  }, tries ? 3000 : 1200);
}
function openWelcome() {
  markWelcomeSeen();
  const appUrl = "https://treasure-card-map.github.io/";
  const fb = el("textarea", { maxLength: 300, placeholder: "例：お店の探し方がわかりにくい／〇〇の機能がほしい（300文字まで・URL不可）" });
  const sendFb = el("button", { class: "btn", type: "button", text: "💡 改善点を送る" });
  sendFb.onclick = busy(sendFb, async () => {
    if (!ready()) return;
    const t = clean(fb.value, 300);
    if (!t) return toast("改善点やご意見を書いてね");
    { const why = textProblem(t); if (why) return toast(why); }
    try { await S.backend.sendFeedback(t); } catch (e) {
      if (e?.code === "permission-denied") return toast("送信は1分に1回までです。少し待ってからもう一度送ってね");
      throw e;
    }
    fb.value = ""; toast("ありがとうございます！運営に届きました🙏");
  });
  openSheet(el("h2", { text: "💌 運営からのメッセージ" }),
    el("img", { src: "icons/mascot.jpg", alt: "トレジャーカードマップのキャラクター", style: "width:64%;max-width:260px;display:block;margin:4px auto 8px;border-radius:28px;box-shadow:0 3px 12px #0003" }),
    el("p", { class: "sub", text: "トレジャーカードマップ運営より" }),
    el("div", { class: "report" },
      el("p", { text: `${S.user?.nickname || ""}さん、トレジャーカードマップに登録していただき、ありがとうございます！🏴‍☠️` }),
      el("p", { text: "みなさんの在庫報告のおかげで、地図がどんどん便利になっています。見つけた在庫やBOX・シングルの情報を、気軽に報告してもらえるとうれしいです。" }),
      el("p", { text: "📣 もしよければ、X（@mapstoiawase）のフォローやインスタのストーリー、友だち・カード仲間への紹介でアプリを広めていただけると、とても助かります。" }),
      el("p", { text: "💡 使っていて「わかりにくい」「こんな機能がほしい」と思ったことがあれば、下から気軽に教えてください。いただいた声はすべて運営が読み、改善に使わせていただきます。" }),
      el("p", { class: "meta", text: "これからもよろしくお願いします！" })),
    xShareBtn("ワンピースカードの在庫をみんなで報告できる地図アプリ「トレジャーカードマップ」を使ってます！ #ワンピースカード #ワンピカ", appUrl),
    el("a", { class: "btn sec", href: "https://x.com/mapstoiawase", target: "_blank", rel: "noopener noreferrer", style: "text-align:center;text-decoration:none", text: "𝕏 運営アカウントをフォロー" }),
    el("button", { class: "btn sec", type: "button", text: "📸 インスタのストーリーでシェア", onclick: () => openInstaShare(openWelcome) }),
    el("button", { class: "btn sec", type: "button", text: "🎁 友だちを招待する", onclick: openInvite }),
    el("h3", { class: "mini-h", text: "💡 改善点・ご意見を送る" }),
    el("p", { class: "small", text: "運営だけが読みます。ほかの人には表示されません。" }),
    fb, sendFb,
    el("button", { class: "btn ghost", type: "button", text: "とじる", onclick: closeSheet }));
}

// ---------- 招待キャンペーンの案内（登録者全員に1回だけ自動で表示） ----------
const inviteCampaignKey = () => `opmap-invite-campaign-20261225-${S.backend?.isDemo ? "me" : S.user?.uid || ""}`;
function inviteCampaignSeen() { try { return localStorage.getItem(inviteCampaignKey()) === "1"; } catch { return true; } }
function markInviteCampaignSeen() { try { localStorage.setItem(inviteCampaignKey(), "1"); } catch { /* なにもしない */ } }
// 登録が終わった人に、まだ見ていなければ自動で開く（ほかの画面を開いているときはじゃましない）
function maybeInviteCampaign(tries = 0) {
  if (!S.user?.emailVerified || !S.user?.nickname || inviteCampaignSeen() || tries > 40) return;
  setTimeout(() => {
    if (inviteCampaignSeen()) return;
    const busyNow = !$("#sheet").hidden || $("#xModal")?.hidden === false || $("#guide")?.hidden === false;
    if (busyNow) return maybeInviteCampaign(tries + 1);
    openInviteCampaign();
  }, tries ? 3000 : 2500);
}
function openInviteCampaign() {
  markInviteCampaignSeen();
  logEvent("invite_campaign_show");
  const url = `${APP_URL}?ref=${encodeURIComponent(S.backend.isDemo ? "demo" : S.user.uid)}`;
  const text = "ワンピースカードの在庫を地図でみんなで報告し合えるアプリ「トレジャーカードマップ」に招待するよ🗺 店舗検索は登録なし、在庫・口コミ・抽選は無料会員で見られるよ！";
  const shareBtn = typeof navigator.share === "function"
    ? el("button", { class: "btn", type: "button", text: "📣 招待リンクを共有する" })
    : null;
  if (shareBtn) shareBtn.onclick = async () => {
    try { await navigator.share({ title: "トレジャーカードマップ", text, url }); logEvent("invite_campaign_click", { method: "web_share" }); }
    catch { /* 共有をやめたときは何もしない */ }
  };
  const copy = el("button", { class: "btn sec", type: "button", text: "🔗 招待リンクをコピー" });
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast("コピーしました"); logEvent("invite_campaign_click", { method: "copy" }); }
    catch { toast("コピーできませんでした"); }
  };
  openSheet(el("h2", { text: "🎁 招待キャンペーン" }),
    el("img", { src: "icons/mascot.jpg", alt: "トレジャーカードマップのキャラクター", style: "width:52%;max-width:220px;display:block;margin:4px auto 8px;border-radius:28px;box-shadow:0 3px 12px #0003" }),
    el("p", { class: "sub", text: "友だちを1人招待すると50ベリーもらえるよ！最大5人まで（最大250ベリー）です。" }),
    el("p", { class: "sub", text: "あなたの招待リンクから友だちが新規登録を完了すると、ベリーが入ります。招待リンクはマイページの「友だちを招待」からも送れます。" }),
    shareBtn,
    xShareBtn(`${text}\n${TAGS}`, url),
    lineShareBtn(text, url),
    copy,
    el("p", { class: "small", text: "※ リンクには、あなたを見分けるための番号（ユーザーID）が入ります。メールアドレスは入りません。" }),
    el("button", { class: "btn ghost", type: "button", text: "とじる", onclick: closeSheet }));
}

// ---------- 右上に出す自分の称号（ポイントから決める。30分ごとに読み直す） ----------
const titleKey = () => `opmap-title-${S.backend?.isDemo ? "me" : S.user?.uid || ""}`;
function myTitle() { try { const t = JSON.parse(localStorage.getItem(titleKey()) || "null"); return t && t.icon && t.name ? t : null; } catch { return null; } }
function saveMyTitle(pt) {
  const t = titleFor(pt);
  try { localStorage.setItem(titleKey(), JSON.stringify({ icon: t.icon, name: t.name, pt, at: Date.now() })); } catch { /* なにもしない */ }
  updateAccountBtn();
}
async function refreshMyTitle(force = false) {
  if (!S.user?.emailVerified || !S.user?.nickname) return;
  const t = myTitle();
  if (!force && t && Number.isFinite(t.pt) && Date.now() - (t.at || 0) < 30 * 60e3) return;
  try {
    const st = await S.backend.myStats();
    let shareAt = 0;
    try { shareAt = await S.backend.myShare(); } catch { /* なくても計算する */ }
    const pioneered = S.stores.filter((x) => x.createdBy && x.createdBy === S.user.uid).length;
    saveMyTitle(st.reports * 10 + st.likes * 5 + pioneered * PIONEER_PT + shareBonus(shareAt) + await inviteBerry(S.user.uid));
  } catch (e) {
    console.warn(e);
    // 自分で計算できなかった時は、自動で作られた数字（data/titles.json）を使う
    const pt = await titlePtFromFile();
    if (pt !== null) saveMyTitle(pt);
  }
}
async function titlePtFromFile() {
  try {
    const res = await fetch("data/titles.json", { cache: "no-cache" });
    if (!res.ok) return null;
    const j = await res.json();
    const v = j.users?.[await myUserKey()] ?? j.users?.[S.user?.uid];
    return v == null ? 0 : Number.isFinite(v) ? v : Number.isFinite(v.pt) ? v.pt : 0;
  } catch { return null; }
}
// 自動で作られた数字（報告・もらった・開拓）。読めない時の代わりに使う
async function titleStatsFromFile() {
  try {
    const res = await fetch("data/titles.json", { cache: "no-cache" });
    const j = await res.json();
    const v = j.users?.[await myUserKey()] ?? j.users?.[S.user?.uid];
    return v && typeof v === "object" ? v : null;
  } catch { return null; }
}
// ---------- 称号とバッジ ----------
const TITLES = [
  { pt: 0, icon: "🏝️", name: "港の見習い" }, { pt: 10000, icon: "⛵", name: "小さな帆船の船員" }, { pt: 30000, icon: "🧭", name: "航海の見習い" },
  { pt: 60000, icon: "🍳", name: "船のコック" }, { pt: 100000, icon: "🩺", name: "船医見習い" }, { pt: 150000, icon: "🗺️", name: "地図職人" },
  { pt: 220000, icon: "⚓", name: "甲板長" }, { pt: 300000, icon: "🎯", name: "見張り番" }, { pt: 400000, icon: "🌊", name: "青い海の航海士" },
  { pt: 550000, icon: "🐋", name: "大海原の冒険者" }, { pt: 700000, icon: "🔥", name: "嵐を越えた船長" }, { pt: 900000, icon: "🏯", name: "宝島を目指す船長" },
  { pt: 1200000, icon: "💎", name: "伝説の海図師" }, { pt: 1600000, icon: "🌅", name: "宝物を追う冒険家" }, { pt: 2000000, icon: "👑", name: "七つの海の船長" },
];
function titleFor(pt) {
  let i = 0;
  TITLES.forEach((t, k) => { if (pt >= t.pt) i = k; });
  return { ...TITLES[i], next: TITLES[i + 1] || null };
}
const BADGES = [
  { icon: "🎉", name: "はじめての報告", hint: "報告1回", test: (x) => x.reports >= 1 },
  { icon: "📝", name: "報告マスター", hint: "報告10回", test: (x) => x.reports >= 10 },
  { icon: "🏅", name: "報告の達人", hint: "報告50回", test: (x) => x.reports >= 50 },
  { icon: "💎", name: "報告レジェンド", hint: "報告100回", test: (x) => x.reports >= 100 },
  { icon: "👍", name: "みんなの味方", hint: "👍を10個もらう", test: (x) => x.likes >= 10 },
  { icon: "🏴", name: "はじめての開拓", hint: "開拓1店", test: (x) => x.pioneered >= 1 },
  { icon: "🗾", name: "大開拓者", hint: "開拓10店", test: (x) => x.pioneered >= 10 },
  { icon: "🔥", name: "3日連続", hint: "3日続けて報告", test: (x) => x.streak >= 3 },
  { icon: "⚡", name: "7日連続", hint: "7日続けて報告", test: (x) => x.streak >= 7 },
];
// 日本時間で何日続けて報告したか（いちばん長い記録）
function bestStreak(times) {
  const days = [...new Set(times.map((t) => Math.floor((t + 9 * 3600e3) / 864e5)))].sort((a, b) => a - b);
  let best = 0, run = 0;
  days.forEach((d, i) => { run = i && d === days[i - 1] + 1 ? run + 1 : 1; best = Math.max(best, run); });
  return best;
}

// ---------- 入荷しやすい曜日・時間帯（6時間ごとに自動集計した data/trends.json） ----------
let trendsCache = null;
async function loadTrends() {
  if (trendsCache) return trendsCache;
  try { const res = await fetch("data/trends.json", { cache: "no-cache" }); const j = res.ok ? await res.json() : {}; trendsCache = j.stores || {}; S.sold = j.sold || {}; } catch { trendsCache = {}; S.sold = {}; }
  return trendsCache;
}
const WD = ["日", "月", "火", "水", "木", "金", "土"], SLOT = ["朝", "昼", "夕方", "夜", "深夜"];
function trendText(t) {
  if (!t || t.n < 3) return "";
  const top = (arr, names) => { const m = Math.max(...arr); return arr.map((v, i) => (v === m && m > 0 ? names[i] : null)).filter(Boolean).slice(0, 2).join("・"); };
  return `📈 入荷の報告が多いのは「${top(t.wd, WD)}曜日」の「${top(t.slot, SLOT)}」（最近60日・${t.n}件）`;
}

// ---------- 発売日カレンダー（data/releases.json） ----------
let releasesCache = null;
async function loadReleases() {
  if (releasesCache) return releasesCache;
  try { const res = await fetch("data/releases.json", { cache: "no-cache" }); releasesCache = res.ok ? (await res.json()).items || [] : []; } catch { releasesCache = []; }
  return releasesCache;
}
// 日本時間の「今日」から何日後か（0＝今日、1＝明日、マイナス＝発売ずみ）
function daysUntil(date) {
  const today = Math.floor((Date.now() + 9 * 3600e3) / 864e5);
  return Math.round(Date.parse(date + "T00:00:00+09:00") / 864e5 + 9 / 24) - today;
}
async function openCalendar() {
  const list = (await loadReleases()).map((x) => ({ ...x, d: daysUntil(x.date) })).filter((x) => x.d >= -7).sort((a, b) => a.d - b.d);
  const label = (d) => (d === 0 ? "🎉 今日発売" : d === 1 ? "⏰ 明日発売" : d < 0 ? "発売中" : `あと${d}日`);
  openSheet(el("h2", { text: "📅 発売日カレンダー" }),
    el("p", { class: "sub", text: "公式サイトで発表された発売日です。発売日の前日と当日は、アプリを開いたときにお知らせします。" }),
    ...(list.length ? list.map((x) => el("div", { class: "rel-row" + (x.d <= 1 ? " soon" : "") },
      el("div", {}, el("b", { text: x.name }), el("div", { class: "meta", text: `${x.date.replace(/-/g, "/")}（${WD[new Date(x.date + "T00:00:00+09:00").getDay()]}）${x.code ? "・" + x.code : ""}` })),
      el("div", { class: "rel-right" }, el("span", { class: "rel-left", text: label(x.d) }),
        x.d >= 0 ? el("button", { class: "s-chip", type: "button", text: "📅 カレンダーに追加", onclick: () => addToCalendar(x) }) : null)))
      : [el("p", { class: "small", text: "いま発表されている発売予定はありません。" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}
// 発売日の前日・当日は、全員に必ず出す（閉じるボタンなし）
async function showReleaseBanner() {
  const b0 = $("#releaseBanner");
  // 日本時間の20時以降は出さない（20時で消える）
  const jstHour = new Date(Date.now() + 9 * 3600e3).getUTCHours();
  if (jstHour >= 20) { if (b0) b0.hidden = true; return; }
  const soon = (await loadReleases()).map((x) => ({ ...x, d: daysUntil(x.date) })).filter((x) => x.d === 0 || x.d === 1);
  if (!soon.length) return;
  const x = soon[0];
  const names = soon.filter((y) => y.d === x.d).map((y) => `「${y.name}」`).join("・");
  const b = $("#releaseBanner");
  b.querySelector("span").textContent = `📅 ${x.d === 0 ? "今日" : "明日"}は${names}の発売日！`;
  b.hidden = false;
  b.querySelector("span").onclick = x.d === 0 ? openReleaseDay : openCalendar;
  const close = b.querySelector("button");
  if (close) close.hidden = true; // 強制表示：閉じられない
}

// 情報の新しさ：30分以内＝新鮮、3時間以内＝ふつう、それより前＝古め
function ageClass(t) { const m = (Date.now() - t) / 60e3; return m < 30 ? "age-new" : m < 180 ? "age-mid" : "age-old"; }

// ---------- 近くの在庫あり・お気に入り ----------
function storeRow(s, r, distKm) {
  const st = r ? effStatus(r) : null;
  return el("div", { class: "feed-item", role: "button", tabindex: "0", onclick: () => { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } },
    el("div", { class: "row", style: "display:flex;justify-content:space-between;gap:8px" },
      el("b", { text: (S.favs.has(s.id) ? "❤️ " : "") + s.name }), el("span", { class: "meta", text: distKm != null ? `${distKm < 1 ? Math.round(distKm * 1000) + "m" : distKm.toFixed(1) + "km"}` : "" })),
    r ? el("div", {}, el("span", { class: `badge ${st}`, text: STATUS[st] }), " ", itemLabel(r) || PRODUCTS[r.product] || "",
      r.limit && r.limit !== "none" ? el("span", { class: "meta", text: `・${LIMIT[r.limit]}` }) : null,
      el("span", { class: `meta age ${ageClass(r.createdAt)}`, text: `・${timeAgo(r.createdAt)}` }))
      : el("div", { class: "meta", text: `最近${DAYS}日の報告はまだありません` }));
}
// 在庫がある報告のリスト：距離（10〜300km・全国）と並び順（近い順・新しい順）を選べる
// 直近の在庫リストの1行：コンビニ名・在庫情報・報告した人の称号
let titleUsers = null;
async function loadTitleUsers() {
  if (titleUsers) return titleUsers;
  try { const res = await fetch("data/titles.json", { cache: "no-cache" }); titleUsers = res.ok ? (await res.json()).users || {} : {}; }
  catch { titleUsers = {}; }
  return titleUsers;
}
// data/titles.json は uid をそのまま使わず、ハッシュにした名前（userKey）で保存されている
const uidKeys = new Map();
async function prepTitleKeys(reports) {
  await loadTitleUsers();
  for (const r of reports) {
    if (r.uid && !crypto?.subtle) { uidKeys.set(r.uid, ""); continue; }
    if (!r.uid || uidKeys.has(r.uid)) continue;
    try {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tcm-user-key-v1:" + r.uid));
      uidKeys.set(r.uid, [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24));
    } catch { uidKeys.set(r.uid, ""); }
  }
}
function titleOfUid(uid) {
  if (!uid) return null;
  // 自分の報告は、右上と同じ最新の称号を使う
  const mine = uid === S.user?.uid ? myTitle() : null;
  if (mine) return `${mine.icon} ${mine.name}`;
  const v = titleUsers?.[uidKeys.get(uid)] ?? titleUsers?.[uid];
  const pt = v == null ? 0 : Number.isFinite(v) ? v : Number.isFinite(v.pt) ? v.pt : 0; // まだ集計前の人は最初の称号
  const t = titleFor(pt);
  return `${t.icon} ${t.name}`;
}
function nearbyRow(s, r, distKm) {
  const st = effStatus(r);
  const title = titleOfUid(r.uid);
  const addr = [s.pref, s.address].filter(Boolean).join("");
  return el("div", { class: "report", role: "button", tabindex: "0", onclick: () => { closeSheet(); S.map.setView([s.lat, s.lng], 16); openStore(s.id); } },
    el("b", { text: `🏪 ${s.name}` }),
    addr ? el("div", { class: "meta", text: `📍 ${addr}` }) : null,
    el("div", { class: "small", text: `${PRODUCTS[r.product] || r.product}・${STATUS[st] || ""}${r.itemName ? "・" + r.itemName : ""}` }),
    el("div", { class: "meta", text: `${r.nickname || "名無し"}${title ? "（" + title + "）" : ""}・${timeAgo(r.createdAt)}${distKm != null ? "・" + distKm.toFixed(1) + "km" : ""}` }));
}
// 全ユーザーの新着報告（直近12時間・全部の状態・新しい順）
async function openRecentReports() {
  if (!isMember()) return openSheet(memberLock());
  openSheet(el("h2", { text: "🆕 新着の報告（直近12時間）" }), el("p", { class: "sub", text: "読み込み中…" }));
  await prepTitleKeys(S.reports);
  const now = Date.now();
  const list = S.reports.filter((r) => now - r.createdAt <= 12 * 3600e3 && (r.flags || 0) < HIDE_FLAGS && inGame(r.product))
    .map((r) => ({ r, s: S.stores.find((x) => x.id === r.storeId) }))
    .filter((x) => x.s);
  const rows = list.slice(0, 100).map((x) => nearbyRow(x.s, x.r, null));
  openSheet(el("h2", { text: "🆕 新着の報告（直近12時間）" }),
    el("p", { class: "sub", text: "全ユーザーの報告を、新しい順に出しています（在庫あり・在庫なし・取り扱いなしを含む）。" }),
    el("p", { class: "meta", text: `${list.length}件${list.length > 100 ? "（100件まで表示）" : ""}` }),
    ...(rows.length ? rows : [el("p", { class: "small", text: "直近12時間の報告はまだありません。" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: closeSheet }));
}
async function openNearby() {
  if (!isMember()) return openSheet(memberLock());
  openSheet(el("h2", { text: "📋 在庫ありの報告リスト" }), el("p", { class: "sub", text: "現在地を調べています…" }));
  let me = null;
  try { me = await getPos(); } catch { /* 位置がわからないときは「全国・新しい順」で出す */ }
  // 初期値は「全国・新しい順」。距離や並び順は利用者が変えた設定を覚えて使う
  let km = "all", sort = "new";
  try {
    const v = localStorage.getItem("opmap-near-km");
    if (v) km = v === "all" ? "all" : Math.min(300, Math.max(10, Number(v) || 30));
    sort = localStorage.getItem("opmap-near-sort") || "new";
  } catch { /* なにもしない */ }
  if (!me) { km = "all"; sort = "new"; }
  await loadTitleUsers();
  const sel = el("select", { class: "range-sel", "aria-label": "探す範囲", disabled: !me },
    ...Array.from({ length: 30 }, (_, i) => (i + 1) * 10).map((v) => el("option", { value: String(v), text: `${v}km以内` })),
    el("option", { value: "all", text: "全国" }));
  sel.value = String(km);
  const sortSel = el("select", { class: "range-sel", "aria-label": "並び順" },
    el("option", { value: "near", text: "近い順", disabled: !me }), el("option", { value: "new", text: "新しい順" }));
  sortSel.value = sort;
  const box = el("div");
  const q = el("input", { type: "search", class: "item-q", placeholder: "🔎 商品名で探す（例：最強の戦士）", value: S.itemQ || "", enterkeyhint: "search" });
  q.oninput = () => { S.itemQ = q.value.trim(); syncItemChip(); render(); draw(); };
  const draw = () => {
    const now = Date.now();
    const seen = new Set();
    const list = [];
    for (const r of S.reports) { // 新しい順に並んでいる
      if ((r.flags || 0) >= HIDE_FLAGS || seen.has(r.storeId)) continue;
      if (!inGame(r.product) || (S.product && r.product !== S.product)) continue;
      seen.add(r.storeId); // お店ごとに一番新しい報告だけ
      if (!["in", "low"].includes(effStatus(r)) || now - r.createdAt > NATION_H * 3600e3) continue;
      if (S.itemQ && !matchItem(r, S.itemQ)) continue;
      const s = S.stores.find((x) => x.id === r.storeId);
      if (!s) continue;
      const d = me ? distM(me, s) / 1000 : null;
      if (km !== "all" && d != null && d > km) continue;
      list.push({ s, r, d });
    }
    if (sort === "near" && me) list.sort((a, b) => a.d - b.d);
    box.replaceChildren(
      el("p", { class: "meta", text: `${list.length}件${list.length > 50 ? "（50件まで表示）" : ""}` }),
      ...(list.length ? list.slice(0, 50).map((x) => nearbyRow(x.s, x.r, x.d))
        : [el("p", { class: "small", text: `${km === "all" ? "全国" : km + "km以内"}の直近${NATION_H}時間の在庫情報はまだありません。範囲を広げるか、見つけたら報告してね！` })]));
  };
  sel.onchange = () => { km = sel.value === "all" ? "all" : Number(sel.value); try { localStorage.setItem("opmap-near-km", String(km)); } catch { /* なにもしない */ } draw(); };
  sortSel.onchange = () => { sort = sortSel.value; try { localStorage.setItem("opmap-near-sort", sort); } catch { /* なにもしない */ } draw(); };
  draw();
  openSheet(el("h2", { text: "📋 在庫ありの報告リスト" }),
    el("p", { class: "sub", text: `最近${STAR_H}時間に「在庫あり」「残りわずか」と報告されたお店です（お店ごとに最新の報告）。${me ? "" : "位置情報を許可すると距離で絞りこめます。"}` }),
    q,
    el("div", { class: "two-sel" }, el("div", {}, el("label", { text: "現在地からの距離" }), sel), el("div", {}, el("label", { text: "並び順" }), sortSel)),
    box,
    el("button", { class: "btn ghost", type: "button", text: "閉じる", onclick: closeSheet }));
}
function openFavorites() {
  markFavSeen(); $("#favNews").hidden = true;
  const list = S.stores.filter((s) => S.favs.has(s.id));
  const me = S.myPos;
  openSheet(el("h2", { text: "❤️ お気に入りのお店" }),
    el("p", { class: "sub", text: "お店の画面の「🤍」で追加できます（この端末に保存）。" }),
    ...(list.length ? list.map((s) => storeRow(s, latestFor(S.reports, s.id, S.product), me ? distM(me, s) / 1000 : null))
      : [el("p", { class: "small", text: "まだお気に入りがありません。よく行くお店を開いて「🤍 お気に入り」を押してね。" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- 表示（ダークモード） ----------
const THEME_KEY = "opmap-theme";
const THEMES = { auto: "スマホに合わせる", light: "白", dark: "海（青）", gray: "グレー" };
function getTheme() { try { return localStorage.getItem(THEME_KEY) || "auto"; } catch { return "auto"; } }
function applyTheme() {
  const t = getTheme();
  const dark = t === "dark" || t === "gray" || (t === "auto" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.tone = t === "gray" ? "gray" : "";
}
function cycleTheme(btn) {
  const order = ["auto", "light", "dark", "gray"];
  const next = order[(order.indexOf(getTheme()) + 1) % order.length];
  try { localStorage.setItem(THEME_KEY, next); } catch { /* なにもしない */ }
  applyTheme();
  if (btn) btn.textContent = `🌙 表示：${THEMES[next]}`;
}

// ---------- 電波が弱いときの一時保存 ----------
const QUEUE_KEY = "opmap-queue";
function readQueue() { try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch { return []; } }
function writeQueue(q) { try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(0, 10))); } catch { /* なにもしない */ } }
function queueReport(payload) { writeQueue([...readQueue(), { payload, at: Date.now() }]); }
let flushing = false;
async function flushQueue() {
  if (flushing || !navigator.onLine || !S.user) return;
  const q = readQueue().filter((x) => Date.now() - x.at < 6 * 3600e3); // 6時間より古いものは送らない（情報が古くなるため）
  if (!q.length) { writeQueue([]); return; }
  flushing = true;
  let sent = 0;
  try {
    while (q.length) {
      const { payload } = q[0];
      try { const rep = await S.backend.addReport(payload); S.reports.unshift(rep); sent++; }
      catch (e) { if (e?.code === "unavailable") break; console.warn(e); } // 送れないものは捨てる（ルール違反など）
      q.shift(); writeQueue(q);
      if (q.length) await new Promise((ok) => setTimeout(ok, 5500)); // 連投制限（5秒）に合わせて少し待つ
    }
  } finally { flushing = false; }
  if (sent) { render(); toast(`📶 保存していた報告を${sent}件送りました`); }
}
window.addEventListener("online", () => flushQueue());

// ---------- 営業時間（OpenStreetMapのデータ） ----------
const DAY_JA = { Mo: "月", Tu: "火", We: "水", Th: "木", Fr: "金", Sa: "土", Su: "日", PH: "祝" };
function hoursJa(h) {
  if (!h) return "";
  if (/^24\/7$/.test(h.trim())) return "24時間営業";
  return h.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (m) => DAY_JA[m]).replace(/\boff\b/gi, "休み").replace(/;\s*/g, "／").replace(/,/g, "・");
}
function hoursFor(s) {
  let best = null, bd = 60; // 60m以内で一番近い、時間の情報があるお店
  for (const p of placeById.values()) {
    if (!p.hours) continue;
    const d = distM(s, p);
    if (d < bd) { bd = d; best = p; }
  }
  return best ? hoursJa(best.hours) : "";
}

// ---------- 地域ごとのまとめ ----------
function openRegions() {
  const now = Date.now(), today = Math.floor((now + 9 * 3600e3) / 864e5);
  const by = {};
  const seen = new Set();
  for (const r of S.reports) {
    const s = S.stores.find((x) => x.id === r.storeId);
    const pref = s?.pref || "不明";
    const x = by[pref] || (by[pref] = { stock: 0, today: 0, stores: 0 });
    if (Math.floor((r.createdAt + 9 * 3600e3) / 864e5) === today) x.today++;
    if (seen.has(r.storeId)) continue;
    seen.add(r.storeId);
    if (["in", "low"].includes(effStatus(r)) && now - r.createdAt < STAR_H * 3600e3) x.stock++;
  }
  for (const s of S.stores) { const x = by[s.pref || "不明"]; if (x) x.stores++; }
  const list = Object.entries(by).sort((a, b) => b[1].stock - a[1].stock || b[1].today - a[1].today);
  openSheet(el("h2", { text: "📊 地域のようす" }),
    el("p", { class: "sub", text: `都道府県ごとの「🟦在庫ありのお店（最近${STAR_H}時間）」と「今日の報告」の数です。` }),
    ...(list.length ? list.map(([pref, x]) => el("div", { class: "pioneer-row" },
      el("span", { class: "name", text: pref }), el("span", { class: "cnt", text: `🟦${x.stock}店` }), el("span", { class: "meta", text: `今日${x.today}件` })))
      : [el("p", { class: "small", text: "まだ報告がありません。" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- BOX実績店・シングルカード（決まった種類の報告だけを、10分間スマホに保存して読み込み回数をへらす） ----------
const LIST_CACHE_MS = 10 * 60e3;
async function cachedReports(field, value) {
  const key = `opmap-cache-${field}-${value}`;
  try {
    const c = JSON.parse(localStorage.getItem(key) || "null");
    if (c && Date.now() - c.at < LIST_CACHE_MS && Array.isArray(c.list)) return c.list;
  } catch { /* 保存がこわれていたら読み直す */ }
  const list = await S.backend.listReportsBy(field, value, 1000);
  // 保存するのは表示に使う項目だけ
  const slim = list.map((r) => ({ id: r.id, storeId: r.storeId, product: r.product, status: r.status, itemName: r.itemName || "", cardName: r.cardName || "", price: r.price, flags: r.flags || 0, gone: r.gone || 0, still: r.still || 0, createdAt: r.createdAt }));
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), list: slim })); } catch { /* 保存できなくても表示はする */ }
  return slim;
}
function goStore(s) { closeSheet(); S.map.setView([s.lat, s.lng], 16); openStore(s.id); }
const fmtDate = (t) => { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };

async function openBoxStores(prefPick = "") {
  if (!isMember()) return openSheet(memberLock());
  openSheet(el("h2", { text: "📦 BOX（箱売り）実績店" }), el("p", { class: "small", text: "読み込み中…" }));
  let list;
  try { list = await cachedReports("saleType", "box"); } catch (e) { return openSheet(el("h2", { text: "📦 BOX（箱売り）実績店" }), el("p", { class: "small", text: errMsg(e) }), el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed })); }
  // お店ごとに、いちばん新しいBOX報告を1つだけ使う
  const byStore = new Map();
  for (const r of list) {
    if ((r.flags || 0) >= HIDE_FLAGS) continue;
    const s = S.stores.find((x) => x.id === r.storeId);
    if (!s) continue;
    const cur = byStore.get(s.id);
    if (!cur || r.createdAt > cur.r.createdAt) byStore.set(s.id, { s, r });
  }
  const groups = {};
  for (const x of byStore.values()) (groups[x.s.pref || "不明"] ||= []).push(x);
  // 福岡県を先頭に、あとは北から順番
  const order = ["福岡県", ...PREFS.filter((p) => p !== "福岡県"), "不明"].filter((p) => groups[p]);
  const sel = el("select", {}, el("option", { value: "", text: "すべての都道府県" }), ...order.map((p) => el("option", { value: p, text: `${p}（${groups[p].length}）`, selected: p === prefPick })));
  sel.onchange = () => openBoxStores(sel.value);
  const shown = prefPick ? order.filter((p) => p === prefPick) : order;
  openSheet(el("h2", { text: "📦 BOX（箱売り）実績店" }),
    el("p", { class: "sub", text: "みんなの報告で「BOX」が売られていたお店を、県ごとにまとめています。" }),
    el("p", { text: `全国 ${byStore.size} 店舗` }),
    order.length ? sel : null,
    ...(shown.length ? shown.flatMap((p) => [
      el("h3", { class: "mini-h", text: `${p}　${groups[p].length}` }),
      ...groups[p].sort((a, b) => b.r.createdAt - a.r.createdAt).map(({ s, r }) =>
        el("div", { class: "feed-item", role: "button", tabindex: "0", onclick: () => goStore(s) },
          el("b", { text: s.name }),
          el("div", { class: "meta", text: `📦 BOX${normItem(r.itemName) ? "・" + normItem(r.itemName) : ""}・${fmtDate(r.createdAt)}` })))])
      : [el("p", { class: "small", text: "まだBOXの報告がありません。お店で「売り方：BOX」を選んで報告すると、ここにのります。" })]),
    el("p", { class: "small", text: "※ 過去に売られていたという記録です。いま在庫があるとは限りません。" }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

async function openSingles(q = "") {
  if (!isMember()) return openSheet(memberLock());
  openSheet(el("h2", { text: "🃏 シングルを探す" }), el("p", { class: "small", text: "読み込み中…" }));
  let list;
  try { list = await cachedReports("product", singleKey()); } catch (e) { return openSheet(el("h2", { text: "🃏 シングルを探す" }), el("p", { class: "small", text: errMsg(e) }), el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed })); }
  const since = Date.now() - 30 * 864e5; // 価格は変わりやすいので30日以内だけ
  const rows = list.filter((r) => r.cardName && r.createdAt >= since && (r.flags || 0) < HIDE_FLAGS && effStatus(r) !== "out" && r.status !== "na")
    .map((r) => ({ r, s: S.stores.find((x) => x.id === r.storeId) })).filter((x) => x.s);
  const input = el("input", { type: "search", maxLength: 30, placeholder: "カード名で検索（例：ルフィ）", value: q, enterkeyhint: "search" });
  const box = el("div", {});
  const draw = () => {
    const k = kana(input.value);
    const hit = rows.filter((x) => !k || kana(x.r.cardName).includes(k))
      .sort((a, b) => (Number.isInteger(a.r.price) ? a.r.price : 1e9) - (Number.isInteger(b.r.price) ? b.r.price : 1e9) || b.r.createdAt - a.r.createdAt);
    box.replaceChildren(...(hit.length ? hit.slice(0, 100).map(({ r, s }) =>
      el("div", { class: "feed-item", role: "button", tabindex: "0", onclick: () => goStore(s) },
        el("div", { class: "row" }, el("b", { text: normItem(r.cardName) }), el("b", { text: Number.isInteger(r.price) ? yen(r.price) : "価格なし" })),
        el("div", { class: "meta", text: `${s.name}（${s.pref || ""}）・${timeAgo(r.createdAt)}` })))
      : [el("p", { class: "small", text: rows.length ? "見つかりませんでした。" : "まだシングルカードの報告がありません。お店で「商品：シングルカード」を選んで報告してね。" })]));
  };
  input.oninput = draw; draw();
  openSheet(el("h2", { text: "🃏 シングルを探す" }),
    el("p", { class: "sub", text: "みんなが見つけたシングルカードと価格です（最近30日・安い順）。" }),
    input, box,
    el("p", { class: "small", text: "※ 価格は報告したときのものです。お店で確認してね。" }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- フォロワー・フォロー中の一覧（名前を押すとその人のページへ） ----------
// 相互フォロー：自分がフォローしていて、相手も自分をフォローしている人の一覧（5分ほど覚えておく）
async function mutualIds(force = false) {
  const me = S.user?.uid;
  if (!me || S.backend.isDemo) return new Set();
  if (!force && S.mutualCache?.uid === me && Date.now() - S.mutualCache.at < 5 * 60e3) return S.mutualCache.set;
  const [fers, fol] = await Promise.all([S.backend.listFollowers(me), S.backend.listMyFollows()]);
  const have = new Set(fers.map((x) => x.uid));
  const set = new Set(fol.map((x) => x.uid).filter((u) => have.has(u)));
  S.mutualCache = { uid: me, at: Date.now(), set };
  return set;
}
async function openFollowList(kind) {
  const uid = S.user?.uid;
  if (!uid || S.backend.isDemo) return;
  const box = el("div", {}, el("p", { class: "meta", text: "読み込み中…" }));
  openSheet(el("h2", { text: kind === "followers" ? "👥 フォロワー" : "👥 フォロー中" }), box,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openAccount }));
  try {
    const list = kind === "followers" ? await S.backend.listFollowers(uid) : await S.backend.listMyFollows();
    const ms = await mutualIds().catch(() => new Set());
    box.replaceChildren(...(list.length
      ? list.map((x) => el("button", { class: "btn sec", type: "button", text: (x.nickname || "名無し") + (ms.has(x.uid) ? " 🤝相互" : ""), onclick: () => openUserPage(x.uid, x.nickname || "") }))
      : [el("p", { class: "small", text: kind === "followers" ? "まだフォロワーはいません。" : "まだ誰もフォローしていません。" })]));
  } catch {
    box.replaceChildren(el("p", { class: "small", text: "読み込めませんでした。少し待ってからもう一度ためしてね" }));
  }
}

// ---------- フォロー中の人の報告 ----------
function openFollowing() {
  if (!isMember()) return openSheet(memberLock());
  const ids = Object.keys(S.follows);
  const reps = S.reports.filter((r) => S.follows[r.uid] && (r.flags || 0) < HIDE_FLAGS).slice(0, 50);
  openSheet(el("h2", { text: "👥 フォロー中の人の報告" }),
    el("p", { class: "sub", text: ids.length ? `フォロー中：${ids.map((u) => S.follows[u]).join("、")}` : "報告の「👤 フォロー」を押すと、その人の報告をここで見られます。" }),
    ...(reps.length ? reps.map((r) => { const s = S.stores.find((x) => x.id === r.storeId); return s ? storeRow(s, r, S.myPos ? distM(S.myPos, s) / 1000 : null) : null; })
      : [el("p", { class: "small", text: ids.length ? `最近${DAYS}日の報告はまだありません。` : "" })]),
    ids.length ? el("details", { class: "hall" }, el("summary", { text: "フォローをやめる" }),
      ...ids.map((u) => el("button", { class: "btn ghost", type: "button", text: `${S.follows[u]}さんのフォローをやめる`,
        onclick: async () => { if (!socialReady()) return; await toggleFollow(u, S.follows[u]); openFollowing(); } }))) : null,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- フォロー（アカウントに保存。ログインしたとき一覧を読み直す） ----------
async function syncFollows() {
  try {
    const list = await S.backend.listMyFollows();
    S.follows = Object.fromEntries(list.map((x) => [x.uid, x.nickname]));
    saveFollows();
  } catch (e) { console.warn(e); }
}
function socialReady() {
  if (S.backend.isDemo) { toast("このフォロー・レビュー機能は、本番のアプリでだけ使えます"); return false; }
  return ready();
}
async function toggleFollow(uid, nickname, btn) {
  if (S.follows[uid]) {
    await S.backend.unfollow(uid); delete S.follows[uid];
    toast("フォローをやめました");
  } else {
    await S.backend.follow(uid, nickname || "名無し"); S.follows[uid] = nickname || "名無し";
    toast(`${nickname || "名無し"}さんをフォローしました（メニューの「フォロー中」で報告を見られます）`);
  }
  saveFollows();
  if (btn) btn.textContent = S.follows[uid] ? "👥 フォロー中" : "👤 フォロー";
}

// ---------- レビュー（お店のシングルカードの写真つき） ----------
const storeNameOf = (id) => S.stores.find((x) => x.id === id)?.name || "お店";
const RATING_FIELDS = [["ratingOverall", "総合評価", true], ["ratingEase", "購入のしやすさ", false], ["ratingStock", "商品の品揃え", false], ["ratingMood", "店舗の雰囲気", false]];
const stars = (n) => "★★★★★".slice(0, n || 0) + "☆☆☆☆☆".slice(0, 5 - (n || 0));
function ratingSummary(rs) {
  const parts = [];
  for (const [k, label] of RATING_FIELDS) {
    const vals = rs.map((x) => x[k]).filter((v) => Number.isInteger(v) && v >= 1 && v <= 5);
    if (vals.length) parts.push(`${label} ${(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1)}（${vals.length}件）`);
  }
  return parts.join("・");
}
function reviewSection(s) {
  const list = el("div", { class: "reviews" }, el("p", { class: "small", text: "読み込み中…" }));
  const avg = el("p", { class: "meta rating-avg", text: "" });
  const add = el("button", { class: "btn sec", type: "button", text: "✍️ 口コミを書く" });
  add.onclick = () => { if (socialReady()) openReviewForm(s); };
  const box = el("div", { class: "photos" },
    el("p", { class: "meta", style: "margin-top:14px", text: "⭐ 口コミ・評価" }), avg, add, list);
  S.backend.listStoreReviews(s.id).then((rs) => {
    const show = rs.filter((x) => (x.flags || 0) < HIDE_FLAGS).slice(0, 20);
    avg.textContent = ratingSummary(show) || "評価はまだありません";
    const mine = show.find((x) => S.user && x.uid === (S.backend.isDemo ? "me" : S.user.uid));
    if (mine) add.textContent = "✍️ 自分の口コミを編集する";
    add.onclick = () => { if (socialReady()) openReviewForm(s, mine || null); };
    list.replaceChildren(...(show.length ? show.map((rv) => reviewItem(rv)) : [el("p", { class: "small", text: "まだ口コミがありません" })]));
  }).catch(() => list.replaceChildren(el("p", { class: "small", text: "口コミを読み込めませんでした" })));
  return box;
}
function reviewItem(rv, storeName = "") {
  const mine = !!S.user && rv.uid === (S.backend.isDemo ? "me" : S.user.uid);
  const photos = el("div", { class: "review-photos" });
  if (rv.photoCount) S.backend.reviewImages(rv.id).then((list) => photos.replaceChildren(...list.map((src) => el("img", { class: "review-img", src, alt: "お店の写真", loading: "lazy" })))).catch(() => {});
  const flag = el("button", { type: "button", text: "🚩 通報", disabled: mine });
  flag.onclick = busy(flag, async () => {
    if (!socialReady()) return;
    if (!confirmInline(flag)) return;
    await S.backend.flagDoc("reviews", rv.id); flag.textContent = "🚩 通報済み"; flag.disabled = true;
    toast("通報しました。ありがとう！");
  });
  const edit = mine ? el("button", { type: "button", text: "✏️ 編集" }) : null;
  if (edit) edit.onclick = () => { const st = S.stores.find((x) => x.id === rv.storeId); if (st) openReviewForm(st, rv); };
  const del = mine || S.isAdmin ? el("button", { type: "button", text: mine ? "🗑 削除" : "🛠 削除（運営）" }) : null;
  if (del) del.onclick = busy(del, async () => {
    if (!confirmInline(del)) return;
    await S.backend.deleteReview(rv.id); toast("口コミを削除しました");
    del.closest(".review")?.remove();
  });
  const ratingLine = RATING_FIELDS.filter(([k]) => rv[k]).map(([k, label]) => `${label} ${stars(rv[k])}`).join("　");
  return el("div", { class: "report review" },
    el("div", { class: "row" }, el("b", { class: rv.uid && !S.backend.isDemo ? "tap" : "", text: rv.nickname || "名無し",
      onclick: rv.uid && !S.backend.isDemo ? () => openUserPage(rv.uid, rv.nickname) : null }), el("span", { class: "meta", text: timeAgo(rv.createdAt) })),
    storeName ? el("div", { class: "meta", text: `🏪 ${storeName}` }) : null,
    ratingLine ? el("p", { class: "rating-line", text: ratingLine }) : null,
    rv.text ? el("p", { class: "note", text: rv.text }) : null,
    photos,
    el("div", { class: "acts" }, flag, edit, del));
}
function openReviewForm(s, existing = null) {
  const text = el("textarea", { maxLength: 200, placeholder: "例：棚の右側にシングルカードが並んでいました（200文字まで・URL不可）", value: existing?.text || "" });
  const ratingInputs = {};
  const ratingNodes = RATING_FIELDS.map(([k, label, required]) => {
    const sel = el("select", { "aria-label": label },
      ...(required ? [] : [el("option", { value: "", text: "評価しない" })]),
      ...[5, 4, 3, 2, 1].map((n) => el("option", { value: String(n), text: `${stars(n)} ${n}` })));
    sel.value = existing?.[k] ? String(existing[k]) : (required ? "5" : "");
    ratingInputs[k] = sel;
    return el("div", {}, el("label", { text: label + (required ? "（必須）" : "（任意）") }), sel);
  });
  const picked = el("p", { class: "small", text: existing ? "写真は編集では変更できません（削除して投稿し直してください）" : "写真は2枚までです（まだ選んでいません）" });
  const preview = el("div", { class: "review-photos" });
  const input = el("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  let files = [];
  const choose = existing ? null : el("button", { type: "button", class: "btn sec", text: "📷 写真を選ぶ（2枚まで）", onclick: () => ready() && input.click() });
  input.onchange = () => {
    const all = [...(input.files || [])];
    input.value = "";
    if (all.length > 2) toast("写真は2枚までです。最初の2枚を使います");
    files = all.slice(0, 2);
    preview.replaceChildren(...files.map((f) => el("img", { class: "review-img", src: URL.createObjectURL(f), alt: "選んだ写真" })));
    picked.textContent = files.length ? `${files.length}枚選びました` : "写真は2枚までです（まだ選んでいません）";
  };
  const send = el("button", { class: "btn", type: "button", text: existing ? "編集を保存する" : "投稿する" });
  send.onclick = busy(send, async () => {
    if (!socialReady()) return;
    const body = clean(text.value, 200);
    if (!body) return toast("口コミの文章を書いてね");
    { const why = textProblem(body); if (why) return toast("文章に" + why); }
    const ratings = {};
    for (const [k] of RATING_FIELDS) { const v = Number(ratingInputs[k].value); if (v >= 1 && v <= 5) ratings[k] = v; }
    if (!ratings.ratingOverall) return toast("総合評価を選んでね");
    if (existing) {
      await S.backend.updateReview(existing.id, { text: body, ratings });
      logEvent("review_submit");
      toast("口コミを編集しました！");
      closeSheet(); openStore(s.id);
      return;
    }
    if (files.some((f) => !/^image\//.test(f.type) || f.size > 25 * 1024 * 1024)) return toast("写真のファイルを選んでね（25MBまで）");
    if (files.length && !(await nearCheck(s))) return;
    send.textContent = "⏳ 写真を小さくしています…";
    try {
      const photos = [];
      for (const f of files) photos.push(encodeImage(await loadImage(f), PHOTO_MAX, PHOTO_LIMIT).data);
      send.textContent = "⏳ 送信中…";
      const firstReview = await isFirstReview();
      await S.backend.addReview({ storeId: s.id, text: body, photos, ratings });
      logEvent("review_submit");
      toast("口コミを投稿しました！");
      if (firstReview) openFirstReviewShare(s.id);
      else { closeSheet(); openStore(s.id); }
    } finally { send.textContent = "投稿する"; }
  });
  openSheet(el("h2", { text: existing ? "口コミを編集する" : "口コミを書く" }), el("p", { class: "sub", text: s.name + "（1人1店舗1件まで）" }),
    ...ratingNodes,
    el("label", { text: "自由コメント（200文字まで）" }), text,
    el("div", { class: "warn", text: "見たままの情報だけ書いてね。ウソの情報・転売の呼びかけ・人の顔や個人情報が写った写真は禁止です。" }),
    choose, input, picked, preview, send);
}
// ---------- 初めての口コミ投稿の直後だけ、SNS共有・招待の案内を1回出す ----------
// 表示済みフラグは運営メッセージ（welcome）と同じく、ユーザーIDごとのlocalStorageに残す。
// 過去に口コミ済みの既存会員は、投稿前に自分の口コミ件数を確認するので出ない。
const firstReviewShareKey = () => `opmap-first-review-share-${S.backend?.isDemo ? "me" : S.user?.uid || ""}`;
function firstReviewShareSeen() { try { return localStorage.getItem(firstReviewShareKey()) === "1"; } catch { return true; } }
function markFirstReviewShareSeen() { try { localStorage.setItem(firstReviewShareKey(), "1"); } catch { /* なにもしない */ } }
async function isFirstReview() {
  if (!S.user || firstReviewShareSeen()) return false;
  try {
    const mine = await S.backend.listUserReviews(S.backend.isDemo ? "me" : S.user.uid);
    return mine.length === 0;
  } catch { return false; }
}
function openFirstReviewShare(storeId) {
  markFirstReviewShareSeen();
  logEvent("first_review_share_show");
  const url = `${APP_URL}?ref=${encodeURIComponent(S.backend.isDemo ? "demo" : S.user.uid)}`;
  const text = "ワンピカードの在庫・抽選が地図で分かる『トレジャーカードマップ』を使ってみた！店舗検索は登録なし、在庫・口コミ・抽選は無料会員で見られるよ🗺️ #ワンピースカード #ワンピカード";
  const shareBtn = typeof navigator.share === "function"
    ? el("button", { class: "btn", type: "button", text: "📣 SNSで友だちに教える" })
    : null;
  if (shareBtn) shareBtn.onclick = async () => {
    try { await navigator.share({ title: "トレジャーカードマップ", text, url }); logEvent("first_review_share_click", { method: "web_share" }); }
    catch { /* 共有をやめたときは何もしない */ }
  };
  const copy = el("button", { class: "btn sec", type: "button", text: "🔗 リンクをコピー" });
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast("コピーしました"); logEvent("first_review_share_click", { method: "copy" }); }
    catch { toast("コピーできませんでした"); }
  };
  openSheet(el("h2", { text: "🎉 最初のレビューありがとう！" }),
    el("img", { src: "icons/mascot.jpg", alt: "トレジャーカードマップのキャラクター", style: "width:52%;max-width:220px;display:block;margin:4px auto 8px;border-radius:28px;box-shadow:0 3px 12px #0003" }),
    el("p", { class: "sub", text: "あなたの口コミが、カードを探す仲間の宝の地図になります。よければSNSで友だちにも教えてあげてね🏴‍☠️" }),
    el("p", { class: "sub", text: "🎁 この招待リンクから友だちが新規登録すると、1人につき50ベリーもらえます（最大5人まで）。" }),
    shareBtn,
    xShareBtn(text, url),
    lineShareBtn(text, url),
    copy,
    el("p", { class: "small", text: "※ リンクには、あなたを見分けるための番号（ユーザーID）が入ります。メールアドレスは入りません。" }),
    el("button", { class: "btn ghost", type: "button", text: "とじる", onclick: () => { closeSheet(); openStore(storeId); } }));
}
// ほかの人のプロフィール（自分の場合は「レビュー履歴」）：WANTEDポスター風
// 貢献ポイント＝ポイント（報告×10＋👍×5＋開拓×20）。他の人のシェアボーナスは本人しか分からないので、ここには入らない
async function openUserPage(uid, nickname = "") {
  if (S.backend.isDemo) return toast("プロフィールは本番のアプリでだけ見られます");
  const mine = !!S.user && uid === S.user.uid;
  const { poster, frame, wBounty } = voyageCard(nickname);
  const bio = el("p", { class: "note", text: "" });
  const count = el("p", { class: "meta", text: "読み込み中…" });
  const folBtn = mine ? null : el("button", { type: "button", class: "btn sec", text: S.follows[uid] ? "👥 フォロー中" : "👤 フォロー" });
  if (folBtn) folBtn.onclick = busy(folBtn, async () => {
    if (!socialReady()) return;
    await toggleFollow(uid, nickname, folBtn);
    const c = await S.backend.followCounts(uid);
    count.textContent = `フォロワー ${c.followers}人・フォロー中 ${c.following}人`;
  });
  const folList = el("div");
  // 運営者だけ：その人がフォローしている人の一覧
  const folingBox = el("div");
  const revBox = el("div", { class: "reviews" }, el("p", { class: "small", text: "読み込み中…" }));
  openSheet(el("h2", { text: mine ? "🗂 自分の航海日誌・レビュー履歴" : "👤 航海日誌（プロフィール）" }),
    poster, count, bio, folBtn, folList, ...(S.isAdmin && !mine ? [folingBox] : []), el("h3", { class: "mini-h", text: mine ? "⭐ 書いたレビュー" : "⭐ レビュー" }), revBox);
  if (S.isAdmin && !mine) {
    S.backend.listFollowingOf(uid).then((ing) => folingBox.replaceChildren(ing.length
      ? el("details", { class: "hall" }, el("summary", { text: `フォロー中を見る（${ing.length}人）` }), el("p", { class: "small", text: ing.map((x) => x.nickname).join("、") }))
      : el("p", { class: "small", text: "フォロー中の人はいません" }))).catch(() => folingBox.replaceChildren(el("p", { class: "small", text: "読めませんでした" })));
  }
  try {
    const [p, c, fl, rs, st] = await Promise.all([
      S.backend.getPublicProfileOf(uid), S.backend.followCounts(uid), S.backend.listFollowers(uid), S.backend.listUserReviews(uid), S.backend.publicStats(uid),
    ]);
    if (p.icon) frame.replaceChildren(p.icon.startsWith("data:image/") ? el("img", { src: p.icon, alt: "" }) : el("span", { class: "w-emoji", text: p.icon }));
    let bonus = 0;
    if (mine) { try { bonus = shareBonus(await S.backend.myShare()); } catch { /* 読めなくても続ける */ } }
    const berry = st.reports * 10 + st.likes * 5 + st.pioneered * PIONEER_PT + bonus + await inviteBerry(uid);
    wBounty.textContent = `฿ ${berry.toLocaleString("ja-JP")}-`;
    bio.textContent = [p.character ? `好きな冒険スタイル：${p.character}` : "", p.bio || ""].filter(Boolean).join("\n");
    count.textContent = `フォロワー ${c.followers}人・フォロー中 ${c.following}人`;
    if (!mine && (await mutualIds().catch(() => new Set())).has(uid)) count.textContent += "　🤝 相互フォロー";
    folList.replaceChildren(fl.length
      ? el("details", { class: "hall" }, el("summary", { text: `フォロワーを見る（${fl.length}人）` }), el("p", { class: "small", text: fl.map((x) => x.nickname).join("、") }))
      : el("p", { class: "small", text: "まだフォロワーはいません" }));
    const shown = rs.filter((x) => (x.flags || 0) < HIDE_FLAGS).slice(0, 50);
    revBox.replaceChildren(...(shown.length ? shown.map((rv) => reviewItem(rv, storeNameOf(rv.storeId)))
      : [el("p", { class: "small", text: mine ? "まだレビューを書いていません" : "まだレビューがありません" })]));
  } catch (e) { console.warn(e); count.textContent = ""; wBounty.textContent = ""; revBox.replaceChildren(el("p", { class: "small", text: "読み込めませんでした" })); }
}

// ---------- 在庫ヒートマップ（在庫ありの報告が多い地域を色の濃さで） ----------
function renderHeat() {
  if (!S.heatLayer) S.heatLayer = L.layerGroup().addTo(S.map);
  S.heatLayer.clearLayers();
  if (!S.heat) return;
  const now = Date.now(), seen = new Set();
  for (const r of S.reports) {
    if (seen.has(r.storeId)) continue;
    seen.add(r.storeId);
    if (!["in", "low"].includes(effStatus(r)) || now - r.createdAt > STAR_H * 3600e3) continue;
    const s = S.stores.find((x) => x.id === r.storeId);
    if (!s) continue;
    L.circle([s.lat, s.lng], { radius: 4000, stroke: false, fillColor: "#ef4444", fillOpacity: 0.18, interactive: false, renderer: S.canvas }).addTo(S.heatLayer);
    L.circle([s.lat, s.lng], { radius: 1500, stroke: false, fillColor: "#f97316", fillOpacity: 0.22, interactive: false, renderer: S.canvas }).addTo(S.heatLayer);
  }
}

// ---------- 発売日モード（発売日の当日だけ、今日の報告をまとめて表示） ----------
async function releaseToday() { return (await loadReleases()).find((x) => daysUntil(x.date) === 0) || null; }
async function openReleaseDay() {
  const rel = await releaseToday();
  const start = Math.floor((Date.now() + 9 * 3600e3) / 864e5) * 864e5 - 9 * 3600e3; // 日本時間の今日0時
  const seen = new Set(), rows = [];
  for (const r of S.reports) {
    if (r.createdAt < start || seen.has(r.storeId) || (r.flags || 0) >= HIDE_FLAGS) continue;
    seen.add(r.storeId);
    const s = S.stores.find((x) => x.id === r.storeId);
    if (s) rows.push(storeRow(s, r, S.myPos ? distM(S.myPos, s) / 1000 : null));
  }
  openSheet(el("h2", { text: `🎉 発売日モード${rel ? "：" + rel.name : ""}` }),
    el("p", { class: "sub", text: "今日（0時から）報告されたお店です。見つけたらどんどん報告してね！" }),
    ...(rows.length ? rows : [el("p", { class: "small", text: "今日の報告はまだありません。一番乗りのチャンス！" })]),
    el("button", { class: "btn ghost", type: "button", text: "閉じる", onclick: closeSheet }));
}

// ---------- 運営者の管理画面（通報の確認・削除、利用状況） ----------
// 登録者の伸び（運営者だけ）：累計・直近7日・直近30日・今日の数字と、直近30日の日別グラフ、週ごとの数
function signupBlock(series) {
  const head = el("h3", { class: "mini-h", text: "📈 登録者の伸び（日本時間・直近30日）" });
  if (!series || !series.days?.length) return [head, el("p", { class: "small", text: "取得できませんでした。" })];
  const ds = series.days;
  const md = (s) => s.slice(5).replace("-", "/");
  const stat = (k, v, sub) => el("div", { class: "admin-stat" }, el("span", { class: "k", text: k }), el("b", { text: v }), sub ? el("span", { class: "k", text: sub }) : null);
  // 週ごとの合計：[直近7日, その前の7日, …]
  const wk = [0, 1, 2, 3].map((i) => { const end = ds.length - 7 * i; return ds.slice(Math.max(0, end - 7), end).reduce((a, d) => a + d.count, 0); });
  const diff = wk[0] - wk[1];
  const cards = el("div", { class: "admin-stats" },
    stat("累計登録者", `${series.total}人`),
    stat("直近7日", `${wk[0]}人`, `前の7日より ${diff >= 0 ? "+" : ""}${diff}人`),
    stat("直近30日", `${ds.reduce((a, d) => a + d.count, 0)}人`),
    stat("今日（日本時間）", `${ds[ds.length - 1].count}人`));
  const max = Math.max(1, ...ds.map((d) => d.count));
  const chart = el("div", { class: "signup-chart" }, ...ds.map((d) => el("div", { class: "signup-bar", title: `${md(d.date)}：${d.count}人（累計${d.cumulative}人）` },
    el("i", { style: `height:${d.count ? Math.max(4, Math.round((d.count / max) * 100)) : 0}%` }))));
  const axis = el("div", { class: "signup-axis" }, el("span", { text: md(ds[0].date) }), el("span", { text: md(ds[ds.length - 1].date) }));
  const weeks = el("p", { class: "meta", text: `週ごとの新規登録（直近の週から）：${wk.map((n) => `${n}人`).join("、")}` });
  const recent = ds.slice(-7).reverse().map((d) => el("div", { class: "meta", text: `${md(d.date)}：+${d.count}人（累計${d.cumulative}人）` }));
  return [head, cards, chart, axis, weeks, ...recent];
}
async function openAdmin(skipReauth = false) {
  if (!S.isAdmin) return toast("運営者だけが使えます");
  if (!skipReauth && !S.backend.isDemo) return reauthSheet("🔐 管理画面の本人確認", () => openAdmin(true));
  openSheet(el("h2", { text: "🛠 運営者の管理画面" }), el("p", { class: "sub", text: "読み込み中…" }));
  // 管理画面のデータを、まとめて同時に読む（順番に待つと時間がかかるため）
  // 8秒以内に返らないものは「取得できません」扱いにして、画面は必ず出す
  const within = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("時間切れ")), 8000))]);
  const [flagR, statR, sumR, ucR, usersR, recentR] = await Promise.allSettled([
    within(S.backend.adminFlagged()),
    within(fetch("data/stats.json", { cache: "no-cache" }).then((res) => (res.ok ? res.json() : null))),
    within(S.backend.adminSummary()),
    within(S.backend.adminUserCounts()),
    within(S.backend.listRecentUsers(50)),
    within(S.backend.listRecentUserLotteries(7)),
  ]);
  const pick = (r, d) => (r.status === "fulfilled" ? r.value : d);
  const f = pick(flagR, { reports: [], photos: [] });
  const st = pick(statR, null);
  const sum = pick(sumR, null), sumErr = sumR.status !== "fulfilled";
  const uc = pick(ucR, null), ucErr = ucR.status !== "fulfilled";
  const repRow = (r) => {
    const s = S.stores.find((x) => x.id === r.storeId);
    const del = el("button", { class: "btn ghost danger", type: "button", text: "🗑 この報告を削除" });
    del.onclick = busy(del, async () => {
      if (!confirmInline(del)) return;
      await S.backend.deleteReport(r.id); S.reports = S.reports.filter((x) => x.id !== r.id); render(); toast("削除しました"); openAdmin(true);
    });
    return el("div", { class: "report" },
      el("div", { class: "row" }, el("b", { text: `🚩${r.flags}件　${s ? s.name : "（お店不明）"}` }), el("span", { class: "meta", text: timeAgo(r.createdAt) })),
      el("div", { class: "meta", text: [STATUS[r.status], itemLabel(r), r.nickname || "名無し"].filter(Boolean).join("・") }),
      r.note ? el("p", { class: "note", text: r.note }) : null, del);
  };
  const phRow = (p) => {
    const del = el("button", { class: "btn ghost danger", type: "button", text: "🗑 この写真を削除" });
    del.onclick = busy(del, async () => { if (!confirmInline(del)) return; await S.backend.deletePhoto(p.id); toast("削除しました"); openAdmin(true); });
    return el("div", { class: "report" }, el("b", { text: `🚩${p.flags}件　${p.nickname || "名無し"}・${timeAgo(p.createdAt)}` }),
      p.thumb ? el("img", { src: p.thumb, alt: "通報された写真", style: "max-width:100%;border-radius:8px;margin:6px 0" }) : null, del);
  };
  // 新しく登録した人（ニックネームと登録日。運営者だけ）
  const users = pick(usersR, []);
  const userRows = users.map((u) => el("div", { class: "report" },
    // 名前をタップすると、その人のプロフィール（フォロー・レビュー）を開く
    el("button", { class: "btn sec", type: "button", text: u.nickname || "（ニックネームなし）", onclick: () => openUserPage(u.uid, u.nickname || "") }),
    el("div", { class: "meta", text: [u.createdAt ? `登録：${new Date(u.createdAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : "", u.prefecture && u.prefecture !== "none" ? `📍${u.prefecture}` : "", u.ageGroup && u.ageGroup !== "none" ? optLabel(AGE_OPTS, u.ageGroup) : "", u.gender && u.gender !== "none" ? optLabel(GENDER_OPTS, u.gender) : ""].filter(Boolean).join("・") })));
  // みんなの抽選投稿（直近7日・登録者名つき・運営者だけ）
  const recent = pick(recentR, []);
  const recentNames = {};
  try {
    await Promise.all([...new Set(recent.map((x) => x.uid))].map(async (u) => { recentNames[u] = await S.backend.getUserNickname(u).catch(() => ""); }));
  } catch { /* 名前が取れなくても一覧は出す */ }
  const recentRow = (x) => {
    const deadline = new Date(x.end).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    const del = el("button", { class: "btn ghost danger", type: "button", text: "🗑 この投稿を削除" });
    del.onclick = busy(del, async () => {
      if (!confirmInline(del)) return;
      await S.backend.deleteUserLottery(x.id); toast("削除しました"); openAdmin(true);
    });
    return el("div", { class: "report" },
      el("b", { text: x.title }),
      el("div", { class: "meta", text: `締切 ${deadline}・${timeAgo(x.createdAt)}` }),
      // 登録者の名前をタップすると、その人のプロフィールを開く
      el("button", { class: "btn sec", type: "button", text: `登録者：${recentNames[x.uid] || "（名前なし）"}`, onclick: () => openUserPage(x.uid, recentNames[x.uid] || "") }),
      el("a", { href: x.url, target: "_blank", rel: "noopener", text: x.url }),
      del);
  };
  // みんなからの改善点・ご意見（運営者だけ）
  let fbs = [];
  try { fbs = await S.backend.adminFeedback(); } catch (e) { console.warn(e); }
  const fbRow = (x) => {
    const del = el("button", { class: "btn ghost danger", type: "button", text: "🗑 削除" });
    del.onclick = busy(del, async () => { if (!confirmInline(del)) return; await S.backend.adminDeleteFeedback(x.id); toast("削除しました"); openAdmin(true); });
    return el("div", { class: "report" },
      el("div", { class: "row" }, el("b", { text: x.nickname || "名無し" }), el("span", { class: "meta", text: timeAgo(x.createdAt) })),
      el("p", { class: "note", text: x.text }), del);
  };
  const days = (st?.days || []).slice(-14);
  const max = Math.max(1, ...days.map((d) => d.reports));
  // 登録者の推移は重いので、画面を先に出して、あとから読んで差し込む
  const growthSlot = el("div", {}, el("p", { class: "small", text: "登録者の推移を読み込み中…" }));
  S.backend.adminSignupSeries(30).then((s2) => growthSlot.replaceChildren(...signupBlock(s2))).catch(() => growthSlot.replaceChildren());
  openSheet(el("h2", { text: "🛠 運営者の管理画面" }),
    el("h3", { class: "mini-h", text: "📊 いまの数字（運営者だけ）" }),
    el("div", { class: "admin-stats" },
      el("div", { class: "admin-stat admin-total" }, el("span", { class: "k", text: "登録者数（合計）" }),
        el("b", { text: ucErr ? "取得できません" : uc && uc.total != null ? `${uc.total}人` : "-" }),
        el("span", { class: "k", text: "ニックネームを決めた人の数" })),
      el("div", { class: "admin-stat" }, el("span", { class: "k", text: "本日の新規登録（日本時間0時から）" }),
        el("b", { text: ucErr ? "取得できません" : uc && uc.today != null ? `${uc.today}人` : "-" })),
      el("div", { class: "admin-stat" }, el("span", { class: "k", text: "報告した人（最近60日）" }), el("b", { text: sumErr ? "取得できません" : sum ? `${sum.reporters}人` : "-" })),
      el("div", { class: "admin-stat" }, el("span", { class: "k", text: "本日の報告件数（日本時間0時から）" }), el("b", { text: sumErr ? "取得できません" : sum ? `${sum.todayReports}件` : "-" }))),
    (ucErr || sumErr) ? el("p", { class: "small", text: "取得できない数字があります。通信状態と、運営者としてログインしているかを確認してください。" }) : null,
    growthSlot,
    el("h3", { class: "mini-h", text: `💡 みんなからの改善点・ご意見（${fbs.length}件・新しい順）` }),
    ...(fbs.length ? fbs.map(fbRow) : [el("p", { class: "small", text: "まだ届いていません。" })]),
    el("h3", { class: "mini-h", text: `👥 新しく登録した人（${users.length}人・新しい順）` }),
    ...(userRows.length ? userRows : [el("p", { class: "small", text: "登録した人はまだいません。" })]),
    el("h3", { class: "mini-h", text: `📝 みんなの抽選投稿（直近7日・${recent.length}件）` }),
    ...(recent.length ? recent.map(recentRow) : [el("p", { class: "small", text: "直近7日の投稿はありません。" })]),
    el("h3", { class: "mini-h", text: `🚩 通報された報告（${f.reports.length}件）` }),
    ...(f.reports.length ? f.reports.map(repRow) : [el("p", { class: "small", text: "通報された報告はありません。" })]),
    el("h3", { class: "mini-h", text: `🚩 通報された写真（${f.photos.length}件）` }),
    ...(f.photos.length ? f.photos.map(phRow) : [el("p", { class: "small", text: "通報された写真はありません。" })]),
    el("h3", { class: "mini-h", text: "📊 利用状況（最近14日）" }),
    st ? el("p", { class: "meta", text: `合計：報告${st.total?.reports ?? "-"}件・報告があったお店${st.total?.stores ?? "-"}店` }) : null,
    sum ? el("p", { class: "meta", text: `報告した人：${sum.reporters}人（最近60日）` }) : null,
    ...(days.length ? days.map((d) => el("div", { class: "stat-bar" },
      el("span", { class: "d", text: d.date.slice(5).replace("-", "/") }),
      el("span", { class: "bar", style: `width:${Math.round((d.reports / max) * 100)}%` }),
      el("span", { class: "v", text: `${d.reports}件` })))
      : [el("p", { class: "small", text: "利用状況は6時間ごとに集計されます。" })]),
    el("button", { class: "btn ghost", type: "button", text: "閉じる", onclick: closeSheet }));
}

// ---------- (2) ワンタップ報告：いちばん近いお店を自動で選ぶ ----------
// ---------- ゲーム切り替え（ワンピース／ポケモンカード／ナルトカード） ----------
const GAME_KEY = "opmap-game";
function currentGame() { return S.game || "onepiece"; }
function gameOf(product) { return GAME_KEYS.find((g) => GAMES[g].prefix && String(product || "").startsWith(GAMES[g].prefix)) || "onepiece"; }
function inGame(product) { return gameOf(product) === currentGame(); }
// 抽選・みんなの投稿など。タイトル区分（gameType）がない古いデータはワンピース扱い
function docInGame(x) { return (x?.gameType || "onepiece") === currentGame(); }
function productsOf(game) { return Object.fromEntries(Object.entries(PRODUCTS).filter(([k]) => gameOf(k) === game)); }
function isSingleKey(k) { return String(k || "").endsWith("single"); }
function singleKey(game = currentGame()) { return GAMES[game].prefix + "single"; }
function defaultProduct(game = currentGame()) { return GAMES[game].prefix + "booster"; }
function fillProductFilter() {
  const pf = $("#productFilter");
  pf.replaceChildren(el("option", { value: "", text: "全商品" }), ...Object.entries(productsOf(currentGame())).map(([k, v]) => el("option", { value: k, text: v })));
  pf.value = S.product || "";
}
function applyGame() {
  document.documentElement.dataset.game = currentGame();
  const b = $("#gameBtn");
  if (b) b.textContent = `${GAMES[currentGame()].icon} ${GAMES[currentGame()].name} ▸`;
  fillProductFilter();
}
function setGame(g) {
  S.game = g;
  S.product = "";
  try { localStorage.setItem(GAME_KEY, S.game); } catch { /* なにもしない */ }
  applyGame(); render();
  toast(`${GAMES[S.game].icon} ${GAMES[S.game].name}の在庫を表示します`);
}
function openGamePicker() {
  const opts = GAME_KEYS.map((g) => el("button", { type: "button", class: "btn" + (g === currentGame() ? "" : " sec"), text: GAMES[g].icon + " " + GAMES[g].name + (g === currentGame() ? "（表示中）" : ""), onclick: () => { closeSheet(); if (g !== currentGame()) setGame(g); } }));
  openSheet(el("h2", { text: "🎴 カードを選ぶ" }), el("p", { class: "sub", text: "選んだカードの在庫だけを地図に表示します。" }), ...opts);
}
function loadGame() { try { const v = localStorage.getItem(GAME_KEY); return GAMES[v] ? v : "onepiece"; } catch { return "onepiece"; } }

const LAST_PRODUCT_KEY = "opmap-last-product";
function lastProduct() { try { const v = localStorage.getItem(LAST_PRODUCT_KEY); return PRODUCTS[v] && !isSingleKey(v) && inGame(v) ? v : defaultProduct(); } catch { return defaultProduct(); } }
async function openHere() {
  let me;
  try { me = await getPos(); } catch { return toast("位置情報を許可すると、いるお店を自動で選べます"); }
  const cands = [
    ...S.stores.map((s) => ({ s, d: distM(me, s) })),
    ...[...placeById.values()].filter((p) => p.kind !== "station" && !isRegistered(p)).map((p) => ({ p, d: distM(me, p) })),
  ].filter((x) => x.d <= 300).sort((a, b) => a.d - b.d).slice(0, 4);
  if (!cands.length) {
    if (S.map.getZoom() < PLACE_MIN_ZOOM) { S.map.setView([me.lat, me.lng], 17); loadPlaces(); }
    return toast("300m以内にお店が見つかりませんでした。地図からお店を選んでね");
  }
  const pick = (x) => {
    const name = x.s ? x.s.name : x.p.name;
    const box = el("div", { class: "here-card" },
      el("div", { class: "row" }, el("b", { text: name }), el("span", { class: "meta", text: `${Math.round(x.d)}m` })),
      el("div", { class: "here-btns" },
        ...[["in", "🟦 あった"], ["low", "⭐ 残りわずか"], ["out", "❌ なかった"]].map(([st, label]) => {
          const b = el("button", { class: `btn here ${st}`, type: "button", text: label });
          b.onclick = busy(b, () => quickReport(x, st));
          return b;
        })),
      el("button", { class: "btn ghost small-btn", type: "button", text: "くわしく報告する（商品名・購入制限など）",
        onclick: () => (x.s ? openReportForm(x.s, null, "in") : openReportForm({ id: null, name: x.p.name, lat: x.p.lat, lng: x.p.lng }, x.p, "in")) }));
    return box;
  };
  openSheet(el("h2", { text: "📍 いるお店で報告" }),
    el("p", { class: "sub", text: `近い順に${cands.length}件。${PRODUCTS[lastProduct()]}の在庫を、ボタン1つで報告できます。` }),
    ...cands.map(pick));
}
async function quickReport(x, status) {
  if (!ready()) return;
  if (!(await nearCheck(x.s || x.p))) return;
  let s = x.s;
  if (!s) {
    s = await storeForPlace(x.p);
    if (!s) return openReportForm({ id: null, name: x.p.name, lat: x.p.lat, lng: x.p.lng }, x.p, status); // 都道府県が分からないときは通常の画面で
    render();
  }
  const payload = { storeId: s.id, product: lastProduct(), setCode: "", status, saleType: "pack", note: "" };
  if (!navigator.onLine) { queueReport(payload); closeSheet(); return toast("📶 電波がないので、報告をスマホに保存しました。つながったら自動で送ります"); }
  const rep = await S.backend.addReport(payload);
  S.reports.unshift(rep); render(); openStore(s.id); afterReport(rep, s);
}

// ---------- (7)(10) 報告のあと：取り消しボタン（10秒）と、近くの未報告のお店 ----------
let postTimer;
function afterReport(rep, s) {
  logEvent("report_submit");
  try { localStorage.setItem(LAST_PRODUCT_KEY, rep.product); } catch { /* なにもしない */ }
  S.myStores.add(rep.storeId); myRepCache = null;
  setTimeout(() => refreshMyTitle(true), 1500); // ポイントが増えたので称号を読み直す
  if (["in", "low"].includes(rep.status)) treasureMoment(10); else haptic(15);
  const bar = $("#postBar");
  const undo = el("button", { type: "button", class: "undo", text: "取り消す" });
  undo.onclick = busy(undo, async () => {
    await S.backend.deleteReport(rep.id);
    S.reports = S.reports.filter((x) => x.id !== rep.id); render(); openStore(s.id);
    bar.hidden = true; toast("報告を取り消しました");
  });
  // 1km以内で、まだ報告がないお店（開拓のチャンス）
  let next = null;
  const me = S.myPos || s;
  for (const p of placeById.values()) {
    if (p.kind === "station" || isRegistered(p)) continue;
    const d = distM(me, p);
    if (d <= 1000 && (!next || d < next.d)) next = { p, d };
  }
  const nextBox = next ? el("div", { class: "next" }, `🏴 近くに未報告のお店：${next.p.name}（${Math.round(next.d)}m）`,
    el("button", { type: "button", text: "見る", onclick: () => { bar.hidden = true; closeSheet(); S.map.setView([next.p.lat, next.p.lng], 17); openPlace(next.p); } })) : null;
  bar.replaceChildren(el("div", { class: "row" }, el("b", { text: "✅ 報告ありがとう！ +10pt" }), undo), nextBox);
  bar.hidden = false;
  clearTimeout(postTimer); postTimer = setTimeout(() => { bar.hidden = true; }, next ? 15000 : 10000);
  undo.disabled = false; setTimeout(() => { undo.disabled = true; undo.textContent = "取り消しは終了"; }, 10000);
}

// ---------- (8) 最近見たお店 ----------
const RECENT_KEY = "opmap-recent";
function readRecent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } }
function pushRecent(id) { try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 10))); } catch { /* なにもしない */ } }
function openRecent() {
  const list = readRecent().map((id) => S.stores.find((s) => s.id === id)).filter(Boolean);
  openSheet(el("h2", { text: "🕘 最近見たお店" }),
    ...(list.length ? list.map((s) => storeRow(s, latestFor(S.reports, s.id, S.product), S.myPos ? distM(S.myPos, s) / 1000 : null))
      : [el("p", { class: "small", text: "まだありません。お店を開くとここに残ります（最大10件）。" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- (9) 文字・ボタンの大きさ ----------
const BIG_KEY = "opmap-big-text";
function bigText() { try { return localStorage.getItem(BIG_KEY) === "1"; } catch { return false; } }
function setBigText(on) { try { localStorage.setItem(BIG_KEY, on ? "1" : "0"); } catch { /* なにもしない */ } document.documentElement.classList.toggle("big-text", on); }

// ---------- (1) お気に入りの新着まとめ ----------
const FAV_SEEN_KEY = "opmap-fav-seen";
function favSeen() { try { return Number(localStorage.getItem(FAV_SEEN_KEY)) || 0; } catch { return 0; } }
function markFavSeen() { try { localStorage.setItem(FAV_SEEN_KEY, String(Date.now())); } catch { /* なにもしない */ } }
let favNewsShown = false;
function showFavNews() {
  if (!isMember()) return;
  if (favNewsShown || !S.favs.size) return;
  const seen = favSeen();
  if (!seen) { markFavSeen(); return; } // はじめての日は数えない
  const news = S.reports.filter((r) => S.favs.has(r.storeId) && r.createdAt > seen && (r.flags || 0) < HIDE_FLAGS);
  favNewsShown = true;
  if (!news.length) return;
  const stock = news.filter((r) => ["in", "low"].includes(effStatus(r))).length;
  const b = $("#favNews");
  b.querySelector("span").textContent = `❤️ お気に入りのお店に新しい報告が${news.length}件${stock ? `（🟦在庫あり${stock}件）` : ""}`;
  b.hidden = false;
  b.querySelector("span").onclick = () => { b.hidden = true; markFavSeen(); openFavorites(); };
  b.querySelector("button").onclick = () => { b.hidden = true; markFavSeen(); };
}

// ---------- (5) はじめての人向けガイド ----------
const GUIDE_KEY = "opmap-guide-done";
const GUIDE = [
  { icon: "🏴‍☠️", title: "海賊たちよ、次の宝物を探しに行こう！", text: "地図とお店の場所は登録なしで見られます。在庫・口コミ・抽選は無料会員だけの宝物の情報です。" },
  { icon: "📍", title: "見つけたらワンタップで報告", text: "お店で「📍 いるお店で報告」を押して「あった／なかった」を選ぶだけ。ログインが必要です（無料）。" },
  { icon: "🧰", title: "報告で貢献ポイント・称号がもらえる", text: "報告10pt・👍5pt・開拓20pt。月間ランキングで表彰されます。右下の🧭メニューから、いろいろな機能を使えます。" },
];
function openGuide(i = 0) {
  const g = GUIDE[i];
  const m = $("#guide");
  m.querySelector(".g-ic").textContent = g.icon;
  m.querySelector("h2").textContent = g.title;
  m.querySelector("p").textContent = g.text;
  m.querySelector(".g-dots").textContent = GUIDE.map((_, k) => (k === i ? "●" : "○")).join(" ");
  const next = m.querySelector(".g-next");
  next.textContent = i < GUIDE.length - 1 ? "次へ" : "はじめる！";
  next.onclick = () => (i < GUIDE.length - 1 ? openGuide(i + 1) : closeGuide());
  m.querySelector(".g-skip").onclick = closeGuide;
  m.hidden = false;
}
function closeGuide() { $("#guide").hidden = true; try { localStorage.setItem(GUIDE_KEY, "1"); } catch { /* なにもしない */ } }

// ---------- (3) 商品名で探しているときの表示 ----------
function syncItemChip() {
  const c = $("#itemQChip");
  if (!c) return;
  c.hidden = !S.itemQ;
  c.textContent = S.itemQ ? `🔎 ${S.itemQ} ×` : "";
}

function aboutLink(text = "ℹ️ このアプリについて・プライバシー・規約") {
  return el("a", { class: "btn ghost", href: "about.html", text });
}
// 重要操作の再認証（パスワード方式は入力、Google方式はポップアップ）
function reauthSheet(title, next) {
  const providers = S.backend.authProviders ? S.backend.authProviders() : [];
  const isGoogle = providers.includes("google.com") && !providers.includes("password");
  const pw = isGoogle ? null : el("input", { type: "password", autocomplete: "current-password", placeholder: "パスワードを入力" });
  const go = el("button", { class: "btn", type: "button", text: isGoogle ? "Googleで再確認する" : "再確認する" });
  go.onclick = busy(go, async () => {
    try { await S.backend.reauthenticate(pw ? pw.value : ""); await next(); }
    catch { toast("再確認できませんでした。パスワードを確認してね"); }
  });
  openSheet(el("h2", { text: title }), el("p", { class: "sub", text: "安全のため、本人確認をもう一度お願いします。" }), pw, go,
    el("button", { class: "btn ghost", type: "button", text: "やめる", onclick: closeSheet }));
}
function openDeleteAccount() {
  const yes = el("button", { class: "btn danger", type: "button", text: "削除する（元に戻せません）" });
  const no = el("button", { class: "btn ghost", type: "button", text: "やめる" });
  no.onclick = openAccount;
  yes.onclick = () => reauthSheet("🔐 アカウント削除の本人確認", async () => {
    const myUid = S.user?.uid || "me";
    try {
      await S.backend.deleteAccount();
    } catch (e) {
      if (e?.code === "auth/requires-recent-login") {
        toast("安全のため、もう一度本人確認をしてから削除してね");
        return;
      }
      throw e;
    }
    S.user = null; S.reports = S.reports.filter((r) => r.uid !== myUid);
    updateAccountBtn(); closeSheet(); toast("アカウントを削除しました。ご利用ありがとうございました");
    loadData();
  });
  openSheet(el("h2", { text: "アカウントを削除しますか？" }),
    el("p", { class: "sub", text: "メールアドレス・ニックネーム・あなたの報告・あなたの写真がすべて消えます。👍や通報の「押した印」は不正防止のため残ります。登録したお店はみんなの地図のデータなので残ります。" }),
    yes, no);
}
// ホーム（地図の上）に、今の称号と次の称号までを出す
function renderHomeTitle() {
  const box = $("#homeTitle");
  if (!box) return;
  const t = myTitle();
  if (!S.user || !S.user.nickname) { box.hidden = true; return; }
  if (!t || !Number.isFinite(t.pt)) { // まだ称号が読めていない時は「読み込み中」を出す
    box.replaceChildren(el("span", { class: "ht-name", text: "称号を読み込み中…" }), el("span", { class: "ht-pt", text: "貢献ポイント ---pt" }));
    box.hidden = false; return;
  }
  const next = TITLES.find((x) => x.pt > t.pt);
  box.replaceChildren(
    el("span", { class: "ht-name", text: `${t.icon} ${t.name}` }),
    el("span", { class: "ht-pt", text: `貢献ポイント ${t.pt.toLocaleString("ja-JP")}pt` }),
    el("span", { class: "ht-next", text: next ? `次の称号まで あと${(next.pt - t.pt).toLocaleString("ja-JP")}pt` : "最高の称号です" }));
  box.hidden = false;
}
function updateAccountBtn() {
  const b = $("#accountBtn");
  if (!S.user) return void (b.textContent = "ログイン");
  if (!S.user.nickname) return void (b.textContent = "設定");
  const ic = S.myIcon || "";
  const face = ic.startsWith("data:image/") ? el("img", { class: "acct-icon", src: ic, alt: "" }) : el("span", { text: ic || "👤" });
  const t = myTitle();
  b.replaceChildren(face, el("span", { class: "acct-txt" },
    el("span", { class: "acct-nick", text: `${S.user.nickname.slice(0, 8)}${S.user.emailVerified && !welcomeSeen() ? " 💌" : ""}` }),
    t ? el("span", { class: "acct-title" }, `${t.icon} ${t.name}`, Number.isFinite(t.pt) ? el("b", { class: "acct-pt", text: ` ${t.pt.toLocaleString("ja-JP")}pt` }) : null) : null));
  b.title = t ? `称号：${t.name}${Number.isFinite(t.pt) ? `・${t.pt}pt` : ""}` : "";
  renderHomeTitle();
  // ログインボタンの横にも称号を出す
  const tt = $("#topTitle");
  if (tt) {
    tt.hidden = !S.user?.nickname;
    tt.replaceChildren(...(t ? [
      el("span", { class: "tt-name", text: `${t.icon} ${t.name}` }),
      el("span", { class: "tt-pt", text: `貢献ポイント ${Number.isFinite(t.pt) ? t.pt.toLocaleString("ja-JP") : "---"}pt` }),
    ] : [
      el("span", { class: "tt-name", text: "称号を読み込み中…" }),
      el("span", { class: "tt-pt", text: "貢献ポイント ---pt" }),
    ]));
  }
}
// 自分のアイコンを読んで、右上のボタンに出す
function loadMyIcon() {
  if (!S.user || !S.user.nickname) return;
  S.backend.getMyProfile().then((p) => { S.myIcon = p.icon || ""; updateAccountBtn(); }).catch(() => {});
}

// ---------- お店のパネル ----------
// ---------- Xでシェア ----------
const APP_URL = "https://treasure-card-map.github.io/";
const TAGS = "#ワンピースカード #ワンピカ #トレジャーカードマップ";
function xShareBtn(text, url) {
  const href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
  return el("a", { class: "btn x-share", href, target: "_blank", rel: "noopener noreferrer", text: "𝕏 でシェア" });
}
// ---------- 開拓者（そのお店を最初に地図に登録した人） ----------
const PIONEER_PT = 20; // 開拓1店＝20pt
const INVITE_PT = 50, INVITE_CAP = 5; // 招待：友だちが新規登録を完了すると招待者に50ベリー、最大5人まで（最大250ベリー）
async function inviteBerry(uid) {
  try { return Math.min(await S.backend.inviteCountOf(uid), INVITE_CAP) * INVITE_PT; } catch { return 0; }
}
const SHARE_PT = 100, SHARE_WAIT_MS = 864e5; // インスタでシェア：押してから1日後に100ポイント（1人1回）
const shareBonus = (at) => (at && Date.now() - at >= SHARE_WAIT_MS ? SHARE_PT : 0);
function pioneerOf(s) {
  if (s.pioneer) return s.pioneer;
  // 古いお店：登録した人の報告が読み込めていれば、その名前を使う
  const r = S.reports.find((x) => x.uid && x.uid === s.createdBy && x.nickname);
  return r ? r.nickname : "";
}
function pioneerRanking() {
  const count = new Map();
  for (const s of S.stores) {
    const n = pioneerOf(s);
    if (n) count.set(n, (count.get(n) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]);
}
function openPioneers() {
  if (!isMember()) return openSheet(memberLock());
  const list = pioneerRanking();
  const me = S.user?.nickname;
  const myRank = me ? list.findIndex(([n]) => n === me) : -1;
  const medal = (i) => ["🥇", "🥈", "🥉"][i] || `${i + 1}位`;
  openSheet(el("h2", { text: "🏴 開拓者ランキング" }),
    el("p", { class: "sub", text: "まだだれも登録していないお店を、最初に地図に登録した人が「開拓者」です。1店につき20ポイント！" }),
    me ? el("p", { class: "pioneer-me", text: myRank >= 0 ? `あなた（${me}）：${myRank + 1}位・${list[myRank][1]}店` : `あなた（${me}）：まだ開拓なし。緑の円の中の未登録のお店に報告してみよう！` }) : null,
    ...(list.length ? list.slice(0, 30).map(([n, c], i) => el("div", { class: "pioneer-row" + (n === me ? " me" : "") },
      el("span", { class: "rank", text: medal(i) }), el("span", { class: "name", text: n }), el("span", { class: "cnt", text: `${c}店` })))
      : [el("p", { class: "small", text: "まだ開拓者がいません。最初の開拓者になろう！" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- 月間ランキングと表彰（集計は GitHub Actions が6時間ごとに data/ranking.json に保存） ----------
let rankingCache = null;
async function loadRanking() {
  if (rankingCache && Date.now() - rankingCache.t < 10 * 60e3) return rankingCache.data;
  const res = await fetch("data/ranking.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("まだランキングがありません");
  rankingCache = { t: Date.now(), data: await res.json() };
  return rankingCache.data;
}
const monthLabel = (ym) => { const [y, m] = String(ym || "").split("-"); return y ? `${y}年${Number(m)}月` : ""; };
const medal = (i) => ["🥇", "🥈", "🥉"][i] || `${i + 1}位`;
async function myUserKey() {
  if (!S.user?.uid || !crypto?.subtle) return "";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("tcm-user-key-v1:" + S.user.uid));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}
function rankRows(list, me, myKey = "") {
  return list.map((x, i) => el("div", { class: "pioneer-row" + ((myKey && x.key === myKey) || x.name === me ? " me" : "") },
    el("span", { class: "rank", text: medal(i) }),
    el("span", { class: "name" },
      x.name, x.reports != null ? el("small", { class: "rank-sub", text: ` 報告${x.reports}・👍${x.likes}・開拓${x.pioneer}` }) : null),
    el("span", { class: "cnt", text: `${x.pt}pt` })));
}
async function openRanking(p) {
  if (!isMember()) return openSheet(memberLock());
  const period = typeof p === "string" ? p : "month";
  const tabs = el("div", { class: "tabs" }, ...[["week", "今週"], ["month", "月間"], ["total", "総合"]].map(([k, t]) =>
    el("button", { class: "btn " + (k === period ? "sec" : "ghost"), type: "button", text: t, onclick: () => openRanking(k) })));
  openSheet(el("h2", { text: "🏆 ランキング" }), tabs, el("p", { class: "sub", text: "読み込み中…" }));
  let d;
  try { d = await loadRanking(); } catch {
    return openSheet(el("h2", { text: "🏆 ランキング" }), tabs, el("p", { class: "sub", text: "ランキングはまだ集計されていません。6時間ごとに更新されます。" }),
      el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  }
  const me0 = S.user?.nickname; const myKey = await myUserKey();
  if (period !== "month") {
    const board = period === "week" ? d.weekly : d.total;
    const title = period === "week" ? `今週（${board?.label || ""}）` : "総合（ずっと）";
    const list = board?.top || [];
    return openSheet(el("h2", { text: "🏆 ランキング" }), tabs,
      el("p", { class: "sub", text: period === "week" ? "月曜0時（日本時間）から集計。毎週月曜にリセットします。" : "はじめからの貢献ポイントの合計ポイントです。" }),
      el("h3", { text: title }),
      ...(list.length ? rankRows(list, me0, myKey) : [el("p", { class: "small", text: "まだポイントがありません。一番乗りのチャンス！" })]),
      el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  }
  const me = S.user?.nickname;
  const cur = d.current || { top: [] }, last = d.last || { top: [] };
  const myIdx = me ? cur.top.findIndex((x) => x.name === me) : -1;
  const upd = d.updated ? new Date(d.updated) : null;
  const share = last.top.length ? xShareBtn(
    `🏆 ${monthLabel(last.month)}のトレジャーカードマップ 月間ランキング\n` +
    last.top.slice(0, 3).map((x, i) => `${["🥇", "🥈", "🥉"][i]} ${x.name}さん ${x.pt}pt`).join("\n") +
    `\n在庫報告ありがとうございました！\n${TAGS}`, APP_URL) : null;
  openSheet(el("h2", { text: "🏆 ランキング" }), tabs,
    el("p", { class: "sub", text: `報告1回＝10pt・👍1つ＝5pt・開拓1店＝20pt。毎月1日にリセット。上位の人は毎月ここで表彰します（賞品なし・名誉だけ）。${upd ? `（${upd.getMonth() + 1}/${upd.getDate()} ${upd.getHours()}時 更新）` : ""}` }),
    el("h3", { text: monthLabel(cur.month) }),
    me ? el("p", { class: "pioneer-me", text: myIdx >= 0 ? `あなた（${me}）：${myIdx + 1}位・${cur.top[myIdx].pt}pt` : `あなた（${me}）：まだランク外。報告や開拓でptをためよう！` }) : null,
    ...(cur.top.length ? rankRows(cur.top, me0, myKey) : [el("p", { class: "small", text: "今月はまだだれも貢献ポイントを集めていません。一番乗りのチャンス！" })]),
    last.top.length ? el("h3", { text: `🎉 ${monthLabel(last.month)}の表彰` }) : null,
    ...(last.top.length ? rankRows(last.top.slice(0, 3), me0, myKey) : []),
    share,
    (d.hall || []).length > 1 ? el("details", { class: "hall" }, el("summary", { text: "📜 歴代の表彰" }),
      ...d.hall.map((h) => el("p", { class: "small" }, `${monthLabel(h.month)}：`,
        ...h.top.flatMap((x, i) => [el("span", { text: `${["🥇", "🥈", "🥉"][i]}${x.name}（${x.pt}pt）` }), " "])))) : null,
    el("button", { class: "btn ghost", type: "button", text: "🏴 開拓者ランキング（ずっと）", onclick: openPioneers }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// LINEで送る（友だちを選んで送れる）
function lineShareBtn(text, url) {
  return el("a", { class: "btn line-share", href: `https://line.me/R/share?text=${encodeURIComponent(text.replace(/\n#.*$/s, "") + "\n" + url)}`, target: "_blank", rel: "noopener noreferrer", text: "LINEで送る" });
}

function storeShareText(s, reps) {
  const r = [...reps].sort((a, b) => b.createdAt - a.createdAt)[0];
  // お店の名前や場所は入れない（どこにいるか分からないように）
  const item = r && itemLabel(r) ? `「${itemLabel(r)}」` : "ワンピースカード";
  const head = r && ["in", "low"].includes(r.status) ? `🎉 ${item}を見つけた！` : `🗺 ${item}の在庫をチェック中！`;
  return `${head}\nみんなでシェアしてカード集めよう！\n在庫を報告し合える地図アプリ「トレジャーカードマップ」はこちら👇\n${TAGS}`;
}

async function openStore(id) {
  const s = S.stores.find((x) => x.id === id);
  if (!s) return;
  logEvent("store_view");
  pushRecent(id);
  if (!isMember()) {
    const ch0 = chainOf(s.name);
    const hrs0 = hoursFor(s);
    const fav0 = el("button", { class: "fav-btn" + (S.favs.has(s.id) ? " on" : ""), type: "button", text: S.favs.has(s.id) ? "❤️ お気に入り" : "🤍 お気に入り" });
    fav0.onclick = () => { S.favs.has(s.id) ? S.favs.delete(s.id) : S.favs.add(s.id); saveFavs(); fav0.classList.toggle("on", S.favs.has(s.id)); fav0.textContent = S.favs.has(s.id) ? "❤️ お気に入り" : "🤍 お気に入り"; };
    openSheet(ch0 ? el("div", { class: "sheet-badge" }, cvsBadge(ch0)) : null,
      el("img", { class: "lock-art", src: "icons/pirate-island.svg", alt: "", width: 110, height: 80 }),
      el("h2", { text: s.name }),
      el("p", { class: "addr", text: `📍 ${[s.pref, s.address].filter(Boolean).join("") || "住所未登録"}` }),
      hrs0 ? el("p", { class: "hours", text: `🕒 営業時間：${hrs0}` }) : null,
      fav0,
      memberLock("🏝️ 宝島を見つけた！"),
      el("a", { class: "btn ghost", href: `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`, target: "_blank", rel: "noopener noreferrer", text: "🧭 地図アプリで道案内", style: "text-align:center;text-decoration:none" }));
    return;
  }
  const reps = S.reports.filter((r) => r.storeId === id);
  const ids = reps.map((r) => r.id);
  const reportBtn = el("div", {}, quickButtons((k) => openReportForm(s, null, k)),
    el("button", { class: "btn sec", type: "button", text: "📝 くわしく報告する", onclick: () => ready() && openReportForm(s) }));
  const gmap = el("a", { class: "btn ghost", href: `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`, target: "_blank", rel: "noopener noreferrer", text: "🧭 地図アプリで道案内", style: "text-align:center;text-decoration:none" });
  const listBox = el("div");
  const ch = chainOf(s.name);
  const fav = el("button", { class: "fav-btn" + (S.favs.has(s.id) ? " on" : ""), type: "button", text: S.favs.has(s.id) ? "❤️ お気に入り" : "🤍 お気に入り" });
  fav.onclick = () => {
    S.favs.has(s.id) ? S.favs.delete(s.id) : S.favs.add(s.id); saveFavs();
    fav.classList.toggle("on", S.favs.has(s.id)); fav.textContent = S.favs.has(s.id) ? "❤️ お気に入り" : "🤍 お気に入り";
    toast(S.favs.has(s.id) ? "お気に入りに追加しました" : "お気に入りから外しました");
    if (S.filter === "fav") render();
  };
  const trend = el("p", { class: "trend" });
  // 営業時間（地図データにあるときだけ）
  const hrs = hoursFor(s);
  const hoursEl = hrs ? el("p", { class: "hours", text: `🕒 営業時間：${hrs}` }) : null;
  // これから行く（2時間ごとに数え直し）
  const go = el("button", { class: "go-btn", type: "button", text: "🏃 これから行く" });
  const goInfo = el("span", { class: "go-info" });
  S.backend.goingCount(s.id).then((g) => {
    goInfo.textContent = g.n ? `いま${g.n}人が向かっています` : "";
    if (g.mine) { go.disabled = true; go.textContent = "🏃 向かっています"; }
  }).catch(() => {});
  go.onclick = busy(go, async () => {
    if (!ready()) return;
    try { const n = await S.backend.goTo(s.id); goInfo.textContent = `いま${n}人が向かっています`; }
    catch (e) { if (e?.message !== "already") throw e; }
    setTimeout(() => { go.disabled = true; go.textContent = "🏃 向かっています"; });
    toast("みんなに「向かっている人数」を伝えました。着いたら在庫を報告してね！");
  });
  const goRow = el("div", { class: "go-row" }, go, goInfo);
  const adminDel = S.isAdmin ? el("button", { class: "btn ghost danger", type: "button", text: "🛠 このお店を削除（運営者）" }) : null;
  if (adminDel) adminDel.onclick = busy(adminDel, async () => {
    if (!confirmInline(adminDel)) return;
    await S.backend.adminDeleteStore(s.id);
    S.stores = S.stores.filter((x) => x.id !== s.id); closeSheet(); render(); toast("お店を削除しました");
  });
  loadTrends().then((t) => { const so = S.sold?.[s.id]; trend.textContent = [trendText(t[s.id]), predictText(t[s.id]), so ? `⏳ このお店は、入荷からふだん約${so.h}時間で売り切れています（${so.n}回の記録）` : ""].filter(Boolean).join("\n"); });
  openSheet(ch ? el("div", { class: "sheet-badge" }, cvsBadge(ch)) : null, el("h2", { text: s.name }), el("p", { class: "addr", text: `📍 ${[s.pref, s.address].filter(Boolean).join("") || "住所未登録"}` }), pioneerOf(s) ? el("p", { class: "pioneer", text: `🏴 開拓者：${pioneerOf(s)}さん` }) : null, hoursEl, fav, goRow, trend, saleSummary(reps) ? el("p", { class: "trend", text: saleSummary(reps) }) : null, reportBtn, await lotterySection(s), pullSection(s), photoSection(s, async () => s), reviewSection(s), listBox, qaSection(s), gmap, xShareBtn(storeShareText(s, reps), APP_URL), lineShareBtn(storeShareText(s, reps), APP_URL), adminDel);
  if (S.user?.emailVerified && ids.length) {
    try { [S.liked, S.flagged, S.stilled, S.goned] = await Promise.all(["like", "flag", "still", "gone"].map((k) => S.backend.myVotes(ids, k))); } catch {}
  }
  listBox.replaceChildren(
    el("p", { class: "meta", style: "margin-top:14px", text: `最近${DAYS}日の報告（${reps.length}件）` }),
    ...(reps.length ? reps.map(reportItem) : [el("p", { class: "small", text: "まだ報告がありません。最初の報告をしてみよう！" })]),
  );
}
function reportItem(r) {
  if ((r.flags || 0) >= HIDE_FLAGS) return el("div", { class: "report small", text: "通報が多いため非表示になっています" });
  const mine = S.user && r.uid === (S.backend.isDemo ? "me" : S.user.uid);
  const like = el("button", { type: "button", text: `👍 役に立った ${r.likes || 0}`, disabled: mine || S.liked.has(r.id) });
  like.onclick = busy(like, async () => {
    if (!ready()) return;
    await S.backend.vote(r.id, "like"); r.likes = (r.likes || 0) + 1; S.liked.add(r.id);
    like.textContent = `👍 役に立った ${r.likes}`; like.disabled = true; setTimeout(() => (like.disabled = true));
  });
  const flag = el("button", { type: "button", text: S.flagged.has(r.id) ? "🚩 通報済み" : "🚩 通報", disabled: mine || S.flagged.has(r.id) });
  flag.onclick = busy(flag, async () => {
    if (!ready()) return;
    if (!confirmInline(flag)) return;
    await S.backend.vote(r.id, "flag"); r.flags = (r.flags || 0) + 1; S.flagged.add(r.id);
    flag.textContent = "🚩 通報済み"; setTimeout(() => (flag.disabled = true)); toast("通報しました。ありがとう！"); render();
  });
  // 「まだあった」「もうなかった」：現地（3km以内）にいる人だけ、1人1回
  const store = S.stores.find((x) => x.id === r.storeId);
  const canCheck = ["in", "low"].includes(r.status);
  const mkCheck = (kind, label, set) => {
    const field = kind === "still" ? "still" : "gone";
    const b = el("button", { type: "button", class: `chk ${kind}`, text: `${label} ${r[field] || 0}`, disabled: mine || set.has(r.id) });
    b.onclick = busy(b, async () => {
      if (!ready()) return;
      if (store && !(await nearCheck(store))) return;
      await S.backend.vote(r.id, kind); r[field] = (r[field] || 0) + 1; set.add(r.id);
      toast(kind === "still" ? "ありがとう！まだあることをみんなに伝えました" : "ありがとう！売り切れたことをみんなに伝えました");
      render(); openStore(r.storeId);
    });
    return b;
  };
  const checks = canCheck ? el("div", { class: "acts chk-row" },
    mkCheck("still", "✅ まだあった", S.stilled), mkCheck("gone", "❌ もうなかった", S.goned)) : null;
  const del = mine || S.isAdmin ? el("button", { type: "button", text: mine ? "🗑 削除" : "🛠 削除（運営）" }) : null;
  const fol = !mine && r.uid && !S.backend.isDemo ? el("button", { type: "button", text: S.follows[r.uid] ? "👥 フォロー中" : "👤 フォロー" }) : null;
  if (fol) fol.onclick = busy(fol, async () => {
    if (!socialReady()) return;
    await toggleFollow(r.uid, r.nickname, fol);
  });
  const prof = r.uid && !mine && !S.backend.isDemo ? el("button", { type: "button", text: "🙋 プロフィール", onclick: () => openUserPage(r.uid, r.nickname) }) : null;
  if (del) del.onclick = busy(del, async () => {
    if (!confirmInline(del)) return;
    await S.backend.deleteReport(r.id);
    S.reports = S.reports.filter((x) => x.id !== r.id); render(); openStore(r.storeId);
  });
  return el("div", { class: "report" },
    el("div", { class: "row" },
      el("div", {}, el("span", { class: `badge ${r.status}`, text: STATUS[r.status] || "?" }), " ",
        el("b", { text: PRODUCTS[r.product] || "" }), itemLabel(r) ? el("span", { class: "meta", text: ` ${itemLabel(r)}` }) : null),
      el("span", { class: "meta", text: timeAgo(r.createdAt) })),
    el("div", { class: "meta", text: [isSingleKey(r.product) ? "" : SALE[r.saleType], r.limit && LIMIT[r.limit], r.qty && QTY[r.qty], r.crowd && CROWD[r.crowd], nickWithTrust(r.nickname)].filter(Boolean).join("・") }),
    effStatus(r) !== r.status ? el("div", { class: "gone-note", text: "❌ もうなかったという声が多いです（売り切れたかも）" }) : null,
    checks,
    r.note ? el("p", { class: "note", text: r.note }) : null,
    el("div", { class: "acts" }, like, flag, fol, prof, del));
}
// ---------- お店の写真 ----------
// 写真は端末の中で小さくしてから送る。描き直すので位置情報などの隠れた情報は消える
const PHOTO_MAX = 1024, PHOTO_LIMIT = 290000, THUMB_MAX = 240, THUMB_LIMIT = 38000;
async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try { const img = new Image(); img.src = url; await img.decode(); return img; }
  finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
}
export function encodeImage(img, max, limit) {
  const c = document.createElement("canvas"), ctx = c.getContext("2d");
  let scale = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  for (let i = 0; i < 6; i++) {
    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale)), h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    c.width = w; c.height = h;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    for (const q of [0.78, 0.62, 0.48]) {
      const data = c.toDataURL("image/jpeg", q);
      if (data.length <= limit) return { data, w, h };
    }
    scale *= 0.8;
  }
  throw new Error("too-big");
}
function photoSection(store, getStore, where = store) {
  const grid = el("div", { class: "photo-grid" });
  const input = el("input", { type: "file", accept: "image/*", hidden: true });
  const add = el("button", { class: "btn sec", type: "button", text: "📷 写真を投稿する" });
  add.onclick = () => { if (ready()) input.click(); };
  input.onchange = busy(add, async () => {
    const file = input.files && input.files[0];
    input.value = "";
    if (!file) return;
    if (!/^image\//.test(file.type) || file.size > 25 * 1024 * 1024) return toast("写真のファイルを選んでね（25MBまで）");
    if (where && !(await nearCheck(where))) return;
    add.textContent = "⏳ 写真を小さくしています…";
    try {
      const img = await loadImage(file);
      const full = encodeImage(img, PHOTO_MAX, PHOTO_LIMIT);
      const thumb = encodeImage(img, THUMB_MAX, THUMB_LIMIT);
      add.textContent = "⏳ 送信中…";
      const st = await getStore();
      const ph = await S.backend.addPhoto({ storeId: st.id, thumb: thumb.data, w: full.w, h: full.h }, full.data);
      toast("写真を投稿しました！");
      if (!store) return openStore(st.id);
      grid.prepend(photoThumb(ph, st));
      grid.querySelector(".photo-empty")?.remove();
    } finally { add.textContent = "📷 写真を投稿する"; }
  });
  const box = el("div", { class: "photos" },
    el("p", { class: "meta", style: "margin-top:14px", text: "📷 お店の写真（売り場・棚など）" }),
    grid, add, input,
    el("p", { class: "small", text: "人の顔や、ほかの人が写っている写真は投稿しないでね。位置情報などは自動で消してから送ります。" }));
  if (store) {
    grid.append(el("p", { class: "small photo-empty", text: "読み込み中…" }));
    S.backend.listPhotos(store.id).then((list) => {
      const show = list.filter((x) => (x.flags || 0) < HIDE_FLAGS).sort((a, b) => b.createdAt - a.createdAt).slice(0, 12);
      grid.replaceChildren(...(show.length ? show.map((ph) => photoThumb(ph, store)) : [el("p", { class: "small photo-empty", text: "まだ写真がありません" })]));
    }).catch(() => grid.replaceChildren(el("p", { class: "small photo-empty", text: "写真を読み込めませんでした" })));
  } else {
    grid.append(el("p", { class: "small photo-empty", text: "まだ写真がありません" }));
  }
  return box;
}
function photoThumb(ph, store) {
  const img = el("img", { src: ph.thumb, alt: "お店の写真", loading: "lazy" });
  return el("button", { type: "button", class: "photo-th", onclick: () => openPhoto(ph, store) }, img,
    el("span", { class: "photo-time", text: timeAgo(ph.createdAt) }));
}
function openPhoto(ph, store) {
  const big = el("img", { class: "photo-big", src: ph.thumb, alt: "お店の写真" });
  S.backend.getPhotoData(ph.id).then((d) => { if (d) big.src = d; }).catch(() => {});
  const mine = S.user && ph.uid === (S.backend.isDemo ? "me" : S.user.uid);
  const adminMode = !mine && S.isAdmin;
  const flag = el("button", { type: "button", text: "🚩 通報", disabled: mine });
  flag.onclick = busy(flag, async () => {
    if (!ready() || !confirmInline(flag)) return;
    await S.backend.flagPhoto(ph.id); ph.flags = (ph.flags || 0) + 1;
    flag.textContent = "🚩 通報済み"; setTimeout(() => (flag.disabled = true)); toast("通報しました。ありがとう！");
  });
  const del = mine || adminMode ? el("button", { type: "button", text: mine ? "🗑 削除" : "🛠 削除（運営）" }) : null;
  if (del) del.onclick = busy(del, async () => {
    if (!confirmInline(del)) return;
    await S.backend.deletePhoto(ph.id); toast("写真を削除しました"); openStore(store.id);
  });
  openSheet(el("h2", { text: store.name }),
    el("p", { class: "meta", text: `${ph.nickname || "名無し"}・${timeAgo(ph.createdAt)}` }),
    big,
    el("div", { class: "acts" }, flag, del),
    el("button", { class: "btn ghost", type: "button", text: "← お店にもどる", onclick: () => openStore(store.id) }));
}

// 2回押しで確定（ブラウザのダイアログを使わない）
function confirmInline(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1"; const old = btn.textContent; btn.textContent = "もう一度押すと確定";
  setTimeout(() => { if (btn.isConnected && !btn.disabled) { delete btn.dataset.armed; btn.textContent = old; } }, 3000);
  return false;
}
function seg(options, initial, onChange = null) {
  let val = initial;
  const box = el("div", { class: "seg", role: "radiogroup" });
  for (const [k, label] of Object.entries(options)) {
    const b = el("button", { type: "button", role: "radio", class: k === val ? "on" : "", text: label, "aria-checked": String(k === val) });
    b.onclick = () => { val = k; for (const x of box.children) { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); } if (onChange) onChange(k); };
    box.append(b);
  }
  return { box, get: () => val };
}
// ---------- 商品名の候補（みんなの入力から学習） ----------
const ITEM_KEY = "opmap-my-items";
const normItem = (v) => clean(String(v || "").normalize("NFKC").replace(/\s+/g, " "), 30);
function myItems() { try { return JSON.parse(localStorage.getItem(ITEM_KEY)) || []; } catch { return []; } }
function rememberItem(name) {
  if (!name) return;
  try { localStorage.setItem(ITEM_KEY, JSON.stringify([name, ...myItems().filter((x) => x !== name)].slice(0, 10))); } catch { /* 保存できなくても動かす */ }
}
// みんなの報告で多く使われた商品名ほど上に出す（自分が最近入れた名前は少し優先）
// これまでに出た ONE PIECE カードのパックの名前（候補として必ず出す）
const PACK_TITLES = [
  "ROMANCE DAWN【OP-01】", "頂上決戦【OP-02】", "強大な敵【OP-03】", "謀略の王国【OP-04】", "新時代の主役【OP-05】",
  "双璧の覇者【OP-06】", "500年後の未来【OP-07】", "二つの伝説【OP-08】", "新たなる皇帝【OP-09】", "王族の血統【OP-10】",
  "神速の拳【OP-11】", "師弟の絆【OP-12】", "受け継がれる意志【OP-13】", "蒼海の七傑【OP-14】", "神の島の冒険【OP-15】",
  "決戦の刻【OP-16】", "世界最強の戦士【OP-17】", "神の支配【OP-18】",
  "メモリアルコレクション【EB-01】", "EGGHEAD CRISIS【EB-04】", "ヒロインズエディション vol.2【EB-05】", "EAST BLUE【EB-06】",
  "Anime 25th collection【EP-02】", "ONE PIECE CARD THE BEST【PRB-01】",
  "スタートデッキ 砂漠の王女と海賊たち【ST-37】", "スタートデッキ バロックワークス【ST-38】",
  "エクストラブースター Heroines Edition", "ONE PIECE HEROINES PRECIOUS BOX",
  "スタートデッキ 紫 シャーロット・カタクリ", "スタートデッキ 赤 モンキー・D・ルフィ", "スタートデッキ 緑 ロロノア・ゾロ",
  "スタートデッキ 黄 ユースタス・キッド", "スタートデッキ 青 クザン", "スタートデッキ 赤黒 サボ",
  "スタートデッキEX ルフィ&エース", "スタートデッキ EGGHEAD", "スタートデッキ 青 バギー", "スタートデッキ 緑黄 ヤマト",
  "スタートデッキ 赤シャンクス", "スタートデッキ 緑ボニー", "スタートデッキ 紫黒ルフィ", "スタートデッキ 黒ティーチ",
  "スタートデッキ エース&ニューゲート", "スタートデッキ 3D2Y", "スタートデッキEX ギア5",
  "プレミアムブースター ONE PIECE CARD THE BEST vol.2", "プレミアムブースター ONE PIECE CARD THE BEST ストレージボックスセット",
  "スタートデッキ 黒 マーシャル・D・ティーチ", "スタートデッキ 黒 スモーカー", "エクストラブースター Anime 25th collection",
];
function itemSuggestions(typed) {
  const score = new Map();
  for (const n of PACK_TITLES) score.set(n, 0.5); // パック名は全部候補に入れる（よく使う名前を上に）
  for (const r of S.reports) {
    const n = normItem(r.itemName);
    if (n) score.set(n, (score.get(n) || 0) + 1);
  }
  myItems().forEach((n, i) => score.set(n, (score.get(n) || 0) + 3 - i * 0.2));
  const q = normItem(typed).toLowerCase();
  return [...score.entries()]
    .filter(([n]) => !q || (n.toLowerCase().includes(q) && n.toLowerCase() !== q))
    .sort((a, b) => b[1] - a[1]).slice(0, 60).map(([n]) => n);
}
// カードが置いてある場所のよくある例（タップでメモに入る）
const PLACE_HINTS = ["レジ横", "レジの後ろの棚", "カード売り場", "店員さんに聞く", "入口の近く", "おもちゃ売り場"];
const yen = (n) => `${Number(n).toLocaleString("ja-JP")}円`;
const cardLabel = (r) => (r.cardName ? [normItem(r.cardName), Number.isInteger(r.price) ? yen(r.price) : ""].filter(Boolean).join(" ") : "");
const itemLabel = (r) => cardLabel(r) || normItem(r.itemName) || r.setCode || "";

function openReportForm(s, place = null, initStatus = "in") {
  // シングルカードを選んだときだけ、カード名と価格の欄を出す
  const cardName = el("input", { type: "text", maxLength: 30, placeholder: "例：モンキー・D・ルフィ SEC（30文字まで）", autocomplete: "off", enterkeyhint: "next" });
  const price = el("input", { type: "number", inputmode: "numeric", min: "1", max: "9999999", step: "1", placeholder: "例：12800（円・数字だけ）" });
  const singleBox = el("div", { hidden: true },
    el("label", { text: "カード名（シングル）" }), cardName,
    el("label", { text: "価格（円・任意）" }), price);
  const itemWrap = el("div", {});
  const product = seg(productsOf(currentGame()), defaultProduct(), (k) => { singleBox.hidden = !isSingleKey(k); itemWrap.hidden = isSingleKey(k); saleWrap.hidden = isSingleKey(k); });
  const saleWrap = el("div", {});
  const status = seg(STATUS, initStatus);
  const sale = seg(SALE, "pack");
  const limit = el("select", {}, el("option", { value: "", text: "わからない・書かない" }), ...Object.entries(LIMIT).map(([k, v]) => el("option", { value: k, text: v })));
  const qty = el("select", {}, el("option", { value: "", text: "わからない・書かない" }), ...Object.entries(QTY).map(([k, v]) => el("option", { value: k, text: v })));
  const crowd = el("select", {}, el("option", { value: "", text: "わからない・書かない" }), ...Object.entries(CROWD).map(([k, v]) => el("option", { value: k, text: v })));
  const item = el("input", { type: "text", maxLength: 30, placeholder: "例：最強の戦士（わからなければ空でOK）", autocomplete: "off", enterkeyhint: "done" });
  const itemBox = el("div", { class: "sugg-chips" });
  const drawItems = () => {
    itemBox.replaceChildren(...itemSuggestions(item.value).map((n) =>
      el("button", { type: "button", class: "s-chip", text: n, onclick: () => { item.value = n; drawItems(); } })));
  };
  item.oninput = drawItems; drawItems();
  const note = el("textarea", { maxLength: 100, placeholder: "例：レジ横の棚に10パックくらい（100文字まで・URL不可）" });
  const placeBox = el("div", { class: "sugg-chips" }, ...PLACE_HINTS.map((h) =>
    el("button", { type: "button", class: "s-chip", text: h, onclick: () => {
      const cur = note.value.trim();
      if (!cur.includes(h)) note.value = (cur ? cur + "・" : "") + h;
    } })));
  const send = el("button", { class: "btn", type: "button", text: "報告する" });
  // 未登録のお店：都道府県がわからないときだけ選んでもらう
  const prefLabel = el("label", { text: "都道府県", hidden: true });
  const prefSel = el("select", { hidden: true }, el("option", { value: "", text: "都道府県を選ぶ" }), ...PREFS.map((x) => el("option", { value: x, text: x })));
  if (place) placeGeo(place).then((g) => { if (!g.pref) { prefLabel.hidden = false; prefSel.hidden = false; } });
  send.onclick = busy(send, async () => {
    const isSingle = isSingleKey(product.get());
    const itemName = isSingle ? "" : normItem(item.value);
    const n = clean(note.value, 100);
    const card = isSingle ? normItem(cardName.value) : "";
    const priceRaw = isSingle ? String(price.value || "").normalize("NFKC").replace(/[,，円\s]/g, "") : "";
    if (isSingle && !card) return toast("カード名を入れてね");
    if (priceRaw && !/^[0-9]{1,7}$/.test(priceRaw)) return toast("価格は1〜9999999の数字で入れてね");
    const priceNum = priceRaw ? Number(priceRaw) : 0;
    if (priceRaw && priceNum < 1) return toast("価格は1円以上で入れてね");
    { const why = textProblem(itemName + " " + card + " " + n); if (why) return toast("商品名・カード名やメモに" + why); }
    if (!(await nearCheck(place || s))) return;
    if (place) {
      const st = await storeForPlace(place, prefSel.value);
      if (!st) { prefLabel.hidden = false; prefSel.hidden = false; return toast("都道府県を選んでね"); }
      s = st;
    }
    const base = { storeId: s.id, product: product.get(), setCode: "", status: status.get(), saleType: isSingle ? "other" : sale.get(), note: n };
    const lim = limit.value;
    let rep;
    const payload = { ...base, ...(card ? { cardName: card } : {}), ...(priceNum ? { price: priceNum } : {}), ...(itemName ? { itemName } : {}), ...(lim ? { limit: lim } : {}), ...(qty.value ? { qty: qty.value } : {}), ...(crowd.value ? { crowd: crowd.value } : {}) };
    // 電波がないとき：お店が登録ずみなら、スマホに一時保存してあとで自動で送る
    if (!navigator.onLine && s.id) {
      queueReport(payload); rememberItem(itemName); closeSheet();
      return toast("📶 電波がないので、報告をスマホに保存しました。つながったら自動で送ります");
    }
    try {
      rep = await S.backend.addReport(payload);
    } catch (e) {
      if (s.id && (e?.code === "unavailable" || !navigator.onLine)) {
        queueReport(payload); closeSheet();
        return toast("📶 電波が弱いので、報告をスマホに保存しました。つながったら自動で送ります");
      }
      // サーバーのルールがまだ古いとき：商品名と購入制限をメモの先頭に入れて送り直す
      if ((!itemName && !lim && !qty.value && !crowd.value && !isSingle) || e?.code !== "permission-denied") throw e;
      const pre = [card && `【シングル：${card}${priceNum ? " " + yen(priceNum) : ""}】`, itemName && `【${itemName}】`, lim && `【${LIMIT[lim]}】`].filter(Boolean).join("");
      rep = await S.backend.addReport({ ...base, product: isSingle ? "other" : base.product, note: clean(pre + n, 100) });
    }
    rememberItem(itemName);
    S.reports.unshift(rep); render(); openStore(s.id); afterReport(rep, s);
  });
  itemWrap.append(el("label", { text: "商品名（任意）" }), item, itemBox);
  saleWrap.append(el("label", { text: "売り方" }), sale.box);
  openSheet(el("h2", { text: "在庫を報告" }), el("p", { class: "sub", text: s.name }),
    prefLabel, prefSel,
    el("label", { text: "商品" }), product.box,
    singleBox,
    itemWrap,
    el("label", { text: "いまの状態" }), status.box,
    saleWrap,
    el("label", { text: "購入制限（任意）" }), limit,
    el("label", { text: "残りのだいたいの数（任意）" }), qty,
    el("label", { text: "行列・混雑（任意）" }), crowd,
    el("label", { text: "カードが置いてある場所（メモ・任意）" }), placeBox, note,
    el("div", { class: "warn", text: "見たままの情報だけ書いてね。ウソの情報・転売の呼びかけ・個人情報は禁止です。" }),
    send);
}

// ---------- お店の登録 ----------
let lastGeo = 0;
async function geo(url) {
  const wait = Math.max(0, 1100 - (Date.now() - lastGeo)); // OSMの決まり：1秒に1回まで
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastGeo = Date.now();
  const res = await fetch(url, { headers: { Accept: "application/json" }, referrerPolicy: "strict-origin-when-cross-origin" });
  if (!res.ok) throw new Error("geo");
  return res.json();
}
function prefOf(a = {}) {
  const p = a.province || a.state || "";
  return PREFS.includes(p) ? p : "";
}
// 住所を日本の順番で組み立てる（都道府県は別に持つので入れない）
function addrOf(a = {}) {
  const parts = [a.county, a.city || a.town || a.village, a.city_district, a.suburb, a.quarter, a.neighbourhood, a.city_block, a.house_number];
  const out = [];
  for (const x of parts) if (x && !out.includes(x)) out.push(x);
  if (out.length < 2 && a.road) out.push(a.road);
  return clean(out.join(""), 120);
}
function openAddStore() {
  if (!ready()) return;
  const q = el("input", { type: "search", maxLength: 60, placeholder: "例：〇〇書店 梅田" });
  const results = el("div", { class: "search-results" });
  const go = el("button", { class: "btn sec", type: "button", text: "🔍 店名で探す" });
  const tap = el("button", { class: "btn", type: "button", text: "📍 地図をタップして選ぶ" });
  go.onclick = busy(go, async () => {
    const text = clean(q.value, 60);
    if (text.length < 2) return toast("2文字以上入れてね");
    const c = S.map.getCenter();
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=jp&limit=8&accept-language=ja&q=${encodeURIComponent(text)}&viewbox=${c.lng - 1},${c.lat + 1},${c.lng + 1},${c.lat - 1}`;
    const list = await geo(url);
    results.replaceChildren(...(list.length ? list.map((p) => el("button", { type: "button", onclick: () => storeForm({ lat: +p.lat, lng: +p.lon }, p) },
      el("b", { text: p.name || p.display_name.split(",")[0] }), el("div", { class: "meta", text: p.display_name }))) : [el("p", { class: "small", text: "見つかりませんでした。地図をタップして選んでね" })]));
  });
  tap.onclick = () => { closeSheet(); S.mode = "pick"; $("#modeBanner").hidden = false; };
  openSheet(el("h2", { text: "お店を登録" }), el("p", { class: "sub", text: "カードを売っているお店を追加しよう" }), q, go, results, tap);
}
async function pickPoint(ll) {
  S.mode = null; $("#modeBanner").hidden = true;
  let place = null;
  try { place = await geo(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=ja&lat=${ll.lat}&lon=${ll.lng}`); } catch {}
  storeForm({ lat: ll.lat, lng: ll.lng }, place);
}
function storeForm(pt, place) {
  if (!(pt.lat > 20 && pt.lat < 46 && pt.lng > 122 && pt.lng < 154)) return toast("日本国内の場所を選んでね");
  const name = el("input", { type: "text", maxLength: 40, value: clean(place?.name || "", 40), placeholder: "例：〇〇書店 梅田店" });
  const pref = el("select", {}, el("option", { value: "", text: "都道府県を選ぶ" }), ...PREFS.map((p) => el("option", { value: p, text: p })));
  pref.value = prefOf(place?.address);
  const addr = el("input", { type: "text", maxLength: 120, value: addrOf(place?.address), placeholder: "例：大阪市北区梅田" });
  const near = S.stores.filter((s) => distM(s, pt) < 60);
  const save = el("button", { class: "btn", type: "button", text: "この場所で登録" });
  save.onclick = busy(save, async () => {
    const n = clean(name.value, 40), a = clean(addr.value, 120);
    if (!n) return toast("お店の名前を入れてね");
    if (!pref.value) return toast("都道府県を選んでね");
    { const why = textProblem(n + " " + a, { pii: false }); if (why) return toast(why); }
    if (!(await nearCheck(pt))) return;
    const st = await S.backend.addStore({ name: n, lat: +pt.lat.toFixed(6), lng: +pt.lng.toFixed(6), address: a, pref: pref.value });
    S.stores.push(st); addPrefOption(st.pref); render();
    S.map.setView([st.lat, st.lng], Math.max(S.map.getZoom(), 16));
    toast("お店を登録しました！"); openStore(st.id);
  });
  openSheet(el("h2", { text: "お店の情報" }),
    near.length ? el("div", { class: "warn" }, "近くにもう登録されています。同じお店なら、そちらに報告してね：",
      ...near.map((s) => el("button", { class: "btn ghost", type: "button", text: s.name, onclick: () => openStore(s.id) }))) : null,
    el("label", { text: "お店の名前" }), name,
    el("label", { text: "都道府県" }), pref,
    el("label", { text: "住所（だいたいでOK）" }), addr,
    el("p", { class: "small", text: "個人の家など、お店以外の場所は登録しないでね。" }),
    save);
}

// ---------- メニューのグループ（タップで開く・閉じる。開いた状態は覚えておく） ----------
function menuGroup(title, ...buttons) {
  const key = "menuOpen:" + title;
  let open = false;
  try { open = localStorage.getItem(key) === "1"; } catch {}
  const d = el("details", { class: "menu-group" }, el("summary", { text: title }), el("div", { class: "hub" }, ...buttons));
  if (open) d.open = true;
  d.addEventListener("toggle", () => { try { localStorage.setItem(key, d.open ? "1" : "0"); } catch {} });
  return d;
}

// ---------- 新着 ----------
let releaseMode = false; // 発売日の当日だけ true
function openFeed() {
  if (!isMember()) {
    openSheet(el("h2", { text: "🧭 メニュー" }), memberLock(),
      el("div", { class: "hub" },
        el("button", { class: "btn sec", type: "button", text: "❤️ お気に入り", onclick: openFavorites }),
        el("button", { class: "btn sec", type: "button", text: "📅 発売日", onclick: openCalendar }),
        el("button", { class: "btn sec", type: "button", text: "↩️ ボタンの位置を戻す", onclick: resetBtnPos }),
      el("button", { class: "btn sec", type: "button", text: "❓ 使い方", onclick: () => { closeSheet(); openGuide(); } }),
        el("a", { class: "btn sec", href: "about.html", style: "text-align:center;text-decoration:none", text: "📄 このアプリについて" })));
    return;
  }
  const items = S.reports.filter((r) => (r.flags || 0) < HIDE_FLAGS).filter((r) => {
    const s = S.stores.find((x) => x.id === r.storeId);
    return s && (!S.pref || s.pref === S.pref) && inGame(r.product) && (!S.product || r.product === S.product);
  }).slice(0, 40);
  openSheet(el("h2", { text: "🧭 メニュー" }), el("p", { class: "sub", text: S.pref || "全国" }),
    releaseMode ? el("button", { class: "btn sec release", type: "button", text: "🎉 発売日モード", onclick: openReleaseDay }) : null,
    // よく使う6つ（大きく表示）
    el("div", { class: "hub hub-main" },
      el("button", { class: "btn sec", type: "button", text: "📋 在庫リスト", onclick: openNearby }),
      el("button", { class: "btn sec", type: "button", text: "🃏 シングルを探す", onclick: () => openSingles() }),
      el("button", { class: "btn sec", type: "button", text: "📦 BOX実績店", onclick: () => openBoxStores() }),
      el("button", { class: "btn sec", type: "button", text: "🔔 在庫の通知", onclick: openNotify }),
      el("button", { class: "btn sec", type: "button", text: "❤️ お気に入り", onclick: openFavorites }),
      el("button", { class: "btn sec", type: "button", text: "📅 発売日", onclick: openCalendar })),
    // そのほかはグループごとに折りたたむ（タップで開く）
    menuGroup("📰 みんなの報告",
      el("button", { class: "btn sec", type: "button", text: "🆕 最新の報告", onclick: openLatest }),
      el("button", { class: "btn sec", type: "button", text: "🎉 当たり報告", onclick: openPulls }),
      el("button", { class: "btn sec", type: "button", text: "🖼 今週のまとめ", onclick: openWeekly }),
      el("a", { class: "btn sec", href: "area/index.html", style: "text-align:center;text-decoration:none", text: "🗾 都道府県ページ" }),
      el("button", { class: "btn sec", type: "button", text: "📊 地域", onclick: openRegions }),
      el("button", { class: "btn sec", type: "button", text: "🕘 最近見た", onclick: openRecent })),
    menuGroup("🏆 ポイント・ランキング",
      el("button", { class: "btn sec", type: "button", text: "🎯 今日のミッション", onclick: openMissions }),
      el("button", { class: "btn sec", type: "button", text: "🏆 ランキング", onclick: openRanking }),
      el("button", { class: "btn sec", type: "button", text: "🏴 開拓者", onclick: openPioneers }),
      el("button", { class: "btn sec", type: "button", text: "📈 報告履歴", onclick: openHistory }),
      el("button", { class: "btn sec", type: "button", text: "👥 フォロー中", onclick: openFollowing })),
    menuGroup("🎪 イベント・お出かけ",
      el("button", { class: "btn sec", type: "button", text: "🏆 大会・イベント", onclick: openEvents }),
      el("button", { class: "btn sec", type: "button", text: "🎟 抽選・予約", onclick: openLotteries }),
      el("button", { class: "btn sec", type: "button", text: "📣 再販・発売の告知", onclick: openAnnouncements })),
    menuGroup("📣 アプリを広める",
      el("button", { class: "btn sec", type: "button", text: "🎁 友だち招待", onclick: openInvite })),
    menuGroup("⚙️ 設定・ヘルプ",
      el("button", { class: "btn sec", type: "button", text: `🌙 表示：${THEMES[getTheme()]}`, onclick: (e) => cycleTheme(e.currentTarget) }),
      el("button", { class: "btn sec", type: "button", text: `🔠 文字：${bigText() ? "大きい" : "ふつう"}`, onclick: (e) => { setBigText(!bigText()); e.currentTarget.textContent = `🔠 文字：${bigText() ? "大きい" : "ふつう"}`; } }),
      el("button", { class: "btn sec", type: "button", text: "❓ 使い方", onclick: () => { closeSheet(); openGuide(); } }),
      el("a", { class: "btn sec", href: "about.html", style: "text-align:center;text-decoration:none", text: "📄 このアプリについて" })),
    // 管理人だけに見せる
    S.isAdmin ? menuGroup("🛠 管理人用",
      el("button", { class: "btn sec admin", type: "button", text: "🛠 管理", onclick: openAdmin }),
      el("button", { class: "btn sec", type: "button", text: demoOn() ? "🧪 見本モードOFF" : "🧪 見本モード", onclick: toggleDemo })) : null,
    el("h3", { class: "mini-h", text: "🆕 新着の報告" }),
    ...(items.length ? items.map((r) => {
      const s = S.stores.find((x) => x.id === r.storeId);
      return el("div", { class: "feed-item", role: "button", tabindex: "0", onclick: () => { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } },
        el("div", { class: "row", style: "display:flex;justify-content:space-between" }, el("b", { text: s.name }), el("span", { class: "meta", text: timeAgo(r.createdAt) })),
        el("div", {}, el("span", { class: `badge ${effStatus(r)}`, text: STATUS[effStatus(r)] }), " ", PRODUCTS[r.product] || "", itemLabel(r) ? ` ${itemLabel(r)}` : ""));
    }) : [el("p", { class: "small", text: "まだ報告がありません" })]),
    xShareBtn(`ワンピースカードの在庫を、みんなで報告し合う地図アプリ「トレジャーカードマップ」を使ってみてね🗺\n${TAGS}`, APP_URL),
    lineShareBtn("ワンピースカードの在庫を、みんなで報告し合える地図アプリ「トレジャーカードマップ」だよ🗺 無料で使えるよ", APP_URL));
}

// ============================================================
// 追加機能（信頼度・週間まとめ画像・まわる順番・入荷予想・抽選予約・カウントダウン・招待・地域ページ）
// ============================================================

// ---------- 報告の信頼度（data/trust.json：「まだあった」が多い報告をよくする人） ----------
async function loadTrust() {
  try { const res = await fetch("data/trust.json", { cache: "no-cache" }); S.trust = res.ok ? (await res.json()).names || {} : {}; } catch { S.trust = {}; }
}
function nickWithTrust(n) {
  const name = n || "名無し";
  const lv = S.trust?.[name] || 0;
  return lv >= 2 ? `${name} ☑️☑️高信頼` : lv === 1 ? `${name} ☑️信頼` : name;
}

// ---------- 在庫ありのお店（いちばん新しい報告で判断） ----------
function inStockStores(maxAgeH = STAR_H) {
  const seen = new Set(), ok = new Map();
  const now = Date.now();
  for (const r of S.reports) {
    if ((r.flags || 0) >= HIDE_FLAGS) continue;
    const k = r.storeId + "|" + r.product;
    if (seen.has(k)) continue; // 新しい順にならんでいるので、最初の1件がいちばん新しい
    seen.add(k);
    if (["in", "low"].includes(effStatus(r)) && now - r.createdAt < maxAgeH * 3600e3 && !ok.has(r.storeId)) ok.set(r.storeId, r);
  }
  return [...ok.entries()].map(([id, r]) => ({ s: S.stores.find((x) => x.id === id), r })).filter((x) => x.s);
}

// ---------- 週間まとめ画像（端末の中で作る。サーバーには送らない） ----------
function weeklyData() {
  const reps = S.reports.filter((r) => (r.flags || 0) < HIDE_FLAGS);
  const stock = reps.filter((r) => ["in", "low"].includes(r.status));
  const pref = new Map(), item = new Map();
  for (const r of stock) {
    const s = S.stores.find((x) => x.id === r.storeId);
    if (s?.pref) pref.set(s.pref, (pref.get(s.pref) || 0) + 1);
    const nm = r.itemName || (r.setCode ? r.setCode : "");
    if (nm) item.set(nm, (item.get(nm) || 0) + 1);
  }
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  return { total: reps.length, stock: stock.length, prefs: top(pref, 5), items: top(item, 3) };
}
function drawWeekly(w) {
  const W = 1200, H = 675;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const font = (px, b = true) => `${b ? "700 " : ""}${px}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",sans-serif`;
  const grad = g.createLinearGradient(0, 0, W, H); grad.addColorStop(0, "#14213d"); grad.addColorStop(1, "#1d3557");
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  g.fillStyle = "#ffd166"; g.fillRect(0, 0, W, 10);
  const end = new Date(), start = new Date(Date.now() - 6 * 864e5);
  const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  g.fillStyle = "#ffd166"; g.font = font(30); g.fillText(`📅 ${md(start)}〜${md(end)}`, 60, 80);
  g.fillStyle = "#fff"; g.font = font(58); g.fillText("今週のワンピカ入荷まとめ", 60, 160);
  g.font = font(34, false); g.fillStyle = "#e5e7eb";
  g.fillText(`報告 ${w.total}件 ／ 🟦在庫ありの報告 ${w.stock}件`, 60, 220);
  g.fillStyle = "#ffd166"; g.font = font(34); g.fillText("🏆 入荷が多かった地域", 60, 300);
  g.fillStyle = "#fff"; g.font = font(32, false);
  (w.prefs.length ? w.prefs : [["まだ報告がありません", 0]]).forEach(([p, n], i) => g.fillText(`${i + 1}位　${p}${n ? `（${n}件）` : ""}`, 80, 350 + i * 46));
  if (w.items.length) {
    g.fillStyle = "#ffd166"; g.font = font(34); g.fillText("🔥 よく見つかった商品", 660, 300);
    g.fillStyle = "#fff"; g.font = font(30, false);
    w.items.forEach(([p, n], i) => g.fillText(`${p.slice(0, 14)}（${n}件）`, 680, 350 + i * 46));
  }
  g.fillStyle = "#e63946"; g.fillRect(0, H - 90, W, 90);
  g.fillStyle = "#fff"; g.font = font(34); g.fillText("🗺 トレジャーカードマップ", 60, H - 32);
  g.font = font(26, false); g.textAlign = "right"; g.fillText("treasure-card-map.github.io", W - 60, H - 34);
  return c;
}
function openWeekly() {
  if (!isMember()) return openSheet(memberLock());
  const w = weeklyData();
  const c = drawWeekly(w);
  const img = el("img", { src: c.toDataURL("image/png"), alt: "今週のまとめ画像", style: "width:100%;border-radius:12px;margin:8px 0" });
  const share = el("button", { class: "btn", type: "button", text: "📤 画像をシェア・保存" });
  share.onclick = busy(share, async () => {
    const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
    const file = new File([blob], "treasure-card-map-week.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], text: `今週のワンピカ入荷まとめ🗺\n${TAGS}` }); } catch { /* キャンセル */ }
    } else {
      const a = el("a", { href: URL.createObjectURL(blob), download: "treasure-card-map-week.png" });
      document.body.append(a); a.click(); a.remove();
      toast("画像を保存しました");
    }
  });
  const top = w.prefs[0] ? `今週いちばん入荷の報告が多かったのは「${w.prefs[0][0]}」！` : "";
  openSheet(el("h2", { text: "🖼 今週のまとめ" }),
    el("p", { class: "sub", text: "最近7日間の報告から作った画像です。保存してXやLINEにのせてね。" }), img, share,
    xShareBtn(`今週のワンピカ入荷まとめ🗺\n${top}\n報告${w.total}件・在庫あり${w.stock}件\n${TAGS}`, APP_URL),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- まわる順番ナビ（近い順に在庫ありのお店をつなぐ） ----------
const ROUTE_KM = 20, ROUTE_MAX = 8, ROUTE_NAV = 4; // 地図アプリに渡すのは4店まで（スマホの地図アプリの上限）
function routeOrder(start, list) {
  const left = [...list], out = [];
  let cur = start;
  while (left.length && out.length < ROUTE_MAX) {
    let bi = 0, bd = Infinity;
    left.forEach((x, i) => { const d = distM(cur, x.s); if (d < bd) { bd = d; bi = i; } });
    const [x] = left.splice(bi, 1);
    out.push({ ...x, legKm: bd / 1000 });
    cur = x.s;
  }
  return out;
}
async function openRoute() {
  if (!isMember()) return openSheet(memberLock());
  let me;
  try { me = await getPos(); } catch { return toast("まわる順番を出すには、位置情報を許可してね"); }
  const near = inStockStores().filter((x) => distM(me, x.s) <= ROUTE_KM * 1000);
  const route = routeOrder(me, near);
  const nav = route.slice(0, ROUTE_NAV);
  const url = nav.length ? "https://www.google.com/maps/dir/?api=1&travelmode=driving"
    + `&origin=${me.lat},${me.lng}`
    + `&destination=${nav[nav.length - 1].s.lat},${nav[nav.length - 1].s.lng}`
    + (nav.length > 1 ? `&waypoints=${encodeURIComponent(nav.slice(0, -1).map((x) => `${x.s.lat},${x.s.lng}`).join("|"))}` : "") : "";
  openSheet(el("h2", { text: "🚗 まわる順番ナビ" }),
    el("p", { class: "sub", text: `現在地から${ROUTE_KM}km以内の「在庫あり」のお店を、近い順につなぎました。` }),
    ...(route.length ? route.map((x, i) => el("div", { class: "feed-item", role: "button", tabindex: "0", onclick: () => { S.map.setView([x.s.lat, x.s.lng], 16); openStore(x.s.id); } },
      el("div", { style: "display:flex;justify-content:space-between" }, el("b", { text: `${i + 1}. ${x.s.name}` }), el("span", { class: "meta", text: `+${x.legKm.toFixed(1)}km` })),
      el("div", {}, el("span", { class: `badge ${effStatus(x.r)}`, text: STATUS[effStatus(x.r)] }), " ", PRODUCTS[x.r.product] || "", " ", el("span", { class: "meta", text: timeAgo(x.r.createdAt) }))))
      : [el("p", { class: "small", text: `${ROUTE_KM}km以内に在庫ありの報告はまだありません。` })]),
    url ? el("a", { class: "btn", href: url, target: "_blank", rel: "noopener noreferrer", style: "text-align:center;text-decoration:none;display:block",
      text: `🧭 地図アプリで ${nav.length}店をまわる` }) : null,
    route.length > ROUTE_NAV ? el("p", { class: "small", text: `地図アプリには最初の${ROUTE_NAV}店をわたします（スマホの地図アプリの上限のため）。` }) : null,
    el("p", { class: "small", text: "⚠️ 在庫は売り切れていることもあります。運転中はスマホを操作しないでね。" }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- 入荷予想（最近60日の「入荷しやすい曜日・時間」から） ----------
function predictText(t) {
  if (!t || t.n < 3) return "";
  const now = new Date(Date.now() + 9 * 3600e3);
  const wd = now.getUTCDay(), h = now.getUTCHours();
  const ratio = t.wd[wd] / (t.n / 7);
  const level = ratio >= 1.5 ? "🔮🔮🔮 高い" : ratio >= 0.8 ? "🔮🔮 ふつう" : "🔮 低め";
  const slot = h < 6 ? 4 : h < 11 ? 0 : h < 15 ? 1 : h < 19 ? 2 : 3;
  const best = t.slot.indexOf(Math.max(...t.slot));
  const later = best > slot && best !== 4 ? `（${SLOT[best]}に報告が多いお店です）` : "";
  return `今日（${WD[wd]}曜日）の入荷しそう度：${level}${later}`;
}

// ---------- 抽選・予約ボード ----------
const LOT_KIND = { lottery: "🎟 抽選", reserve: "📝 予約", event: "🏆 大会・イベント", restock: "🔁 再販", release: "🆕 発売" };
// 再販・発売の告知（抽選と同じ保存場所。種類だけちがう）
const ANN_KINDS = ["restock", "release"];
const isAnn = (x) => ANN_KINDS.includes(x.kind);
// 告知の日にち：今日・明日・あと○日
function annWhen(x) {
  const day = (t) => Math.floor((t + 9 * 3600e3) / 864e5);
  const d = day(x.start) - day(Date.now());
  if (x.end < Date.now()) return "終了";
  if (d <= 0) return "🔥 今日";
  if (d === 1) return "⏰ 明日";
  return `あと${d}日`;
}
// 今出す告知（通報が少なく、まだ終わっていないもの。日にちが近い順）
function activeAnnouncements(list = lotCache || []) {
  const now = Date.now();
  return list.filter((x) => isAnn(x) && x.end >= now && (x.flags || 0) < HIDE_FLAGS && docInGame(x) && S.stores.some((v) => v.id === x.storeId))
    .sort((a, b) => a.start - b.start || b.createdAt - a.createdAt);
}
let lotCache = null, lotAt = 0;
async function loadLotteries(force = false) {
  if (!isMember()) return [];
  if (!force && lotCache && Date.now() - lotAt < 5 * 60e3) return lotCache;
  try { lotCache = await S.backend.listLotteries(); lotAt = Date.now(); } catch (e) { console.warn(e); lotCache = lotCache || []; }
  return lotCache;
}
function md(t) { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; }
function lotWhen(x) {
  if (isAnn(x)) return annWhen(x);
  if (x.end < Date.now()) return "受付終了";
  if (x.kind !== "event") return lotLeft(x.end);
  const d = Math.ceil((x.start - Date.now()) / 864e5);
  return x.start > Date.now() ? (d <= 1 ? "⏰ もうすぐ開催" : `あと${d}日で開催`) : "🎉 開催中";
}
function lotLeft(end) {
  const h = (end - Date.now()) / 3600e3;
  return h < 24 ? `⏰ 締切まであと${Math.max(1, Math.ceil(h))}時間` : `締切まであと${Math.ceil(h / 24)}日`;
}
function lotteryItem(x, { withStore = true } = {}) {
  const s = S.stores.find((v) => v.id === x.storeId);
  const mine = S.user && x.uid === (S.backend.isDemo ? "me" : S.user.uid);
  const flag = el("button", { type: "button", text: "🚩 通報", disabled: mine });
  flag.onclick = busy(flag, async () => {
    if (!ready() || !confirmInline(flag)) return;
    try { await S.backend.flagLottery(x.id); } catch (e) { if (e?.message !== "already") throw e; }
    x.flags = (x.flags || 0) + 1; setTimeout(() => { flag.disabled = true; flag.textContent = "🚩 通報済み"; }); toast("通報しました。ありがとう！");
  });
  const del = mine || S.isAdmin ? el("button", { type: "button", text: mine ? "🗑 削除" : "🛠 削除（運営）" }) : null;
  if (del) del.onclick = busy(del, async () => {
    if (!confirmInline(del)) return;
    await S.backend.deleteLottery(x.id); lotCache = (lotCache || []).filter((v) => v.id !== x.id); toast("削除しました"); closeSheet();
  });
  return el("div", { class: "report lot-item" },
    el("div", { class: "row" }, el("div", {}, el("span", { class: "badge soon", text: LOT_KIND[x.kind] || "🎟" }), " ", el("b", { text: x.title })),
      el("span", { class: "meta", text: lotWhen(x) })),
    withStore && s ? el("div", { class: "meta lot-store", role: "button", tabindex: "0", text: `🏪 ${s.name}（${s.pref || ""}）`, onclick: () => { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } }) : null,
    el("div", { class: "meta", text: `${isAnn(x) ? "日にち" : x.kind === "event" ? "開催" : "受付"}：${md(x.start)}${md(x.start) === md(x.end) ? "" : "〜" + md(x.end)}・${nickWithTrust(x.nickname)}` }),
    x.how ? el("p", { class: "note", text: x.how }) : null,
    lotteryResultRow(x),
    el("div", { class: "acts" }, flag, del));
}
// Xの投稿画面を開く（自動投稿はしない。押した人が最後に確認して投稿する）
function xShareUrl(name, deadline, url) {
  const text = `【抽選情報】${name}\n締切 ${deadline}\n#ワンピースカード #トレジャーカードマップ`;
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}
function openUserLotteryForm() {
  if (!ready()) return;
  const title = el("input", { type: "text", maxlength: "60", placeholder: "例：砂漠の王女と海賊たち（〇〇店）" });
  const end = el("input", { type: "datetime-local" });
  const url = el("input", { type: "url", placeholder: "https://..." });
  const msg = el("p", { class: "small", text: "" });
  const save = el("button", { class: "btn", type: "button", text: "登録する", onclick: async () => {
    const t = title.value.trim();
    const u = url.value.trim();
    const e = end.value ? Date.parse(end.value + ":00+09:00") : NaN;
    if (!t) return (msg.textContent = "タイトルを入力してください");
    if (!e) return (msg.textContent = "締切を入力してください");
    if (e <= Date.now() || e > Date.now() + 60 * 864e5) return (msg.textContent = "締切は今から60日以内にしてください");
    if (!/^https:\/\/.{8,}/.test(u)) return (msg.textContent = "URLは https:// で始まるものを入れてください");
    save.disabled = true;
    try {
      await S.backend.addUserLottery({ title: t, end: e, url: u, gameType: currentGame() });
      toast("登録しました");
      openLotteries();
    } catch (err) {
      console.warn(err);
      save.disabled = false;
      msg.textContent = "登録できませんでした。ログインと締切の日付を確かめてください。";
    }
  } });
  openSheet(el("h2", { text: "＋ 抽選情報を追加" }),
    el("p", { class: "sub", text: "タイトル・締切・URLを入れると、みんなに表示されます。公式のページのURLを入れてください。" }),
    el("label", { text: "タイトル（商品名・店名など）" }), title,
    el("label", { text: "締切（日本時間）" }), end,
    el("label", { text: "URL" }), url, msg, save,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openLotteries }));
}
async function openLotteries() {
  if (!isMember()) return openSheet(memberLock("🎟 抽選情報は会員限定です"));
  const box = el("div", {}, el("p", { class: "small", text: "読み込み中…" }));
  openSheet(el("h2", { text: "🎟 抽選・予約ボード" }),
    el("p", { class: "sub", text: `${S.pref || "全国"}の、受付中・これからの抽選や予約です。お店のページから登録できます。` }), box,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  // 公式・まとめの抽選（会員限定Firestore officialLotteries。公開JSONは読まない）
  let webNodes = [];
  try {
    {
      const now = Date.now();
      const limit = now + 31 * 864e5;
      const items = S.backend.listOfficialLotteries ? await S.backend.listOfficialLotteries() : [];
      const web = items.filter((x) => x.end > now && x.end <= limit && docInGame(x)).sort((a, b) => a.end - b.end);
      if (web.length) {
        webNodes = [el("p", { class: "small", text: `公式・まとめの抽選：${web.length}件（締切が近い順・締切1か月以内）` }),
          ...web.map((x) => {
            const deadline = new Date(x.end).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
            return el("div", { class: "lot-web" },
              el("a", { href: x.url, target: "_blank", rel: "noopener", text: x.name }),
              el("p", { class: "meta", text: `締切 ${deadline}` }));
          })];
      }
    }
  } catch { /* 読めなくても、お店の抽選は出す */ }
  // みんなの投稿（タイトル・締切・URL。承認なし）
  let userNodes = [];
  try {
    const now = Date.now();
    const mine = (await S.backend.listUserLotteries()).filter((x) => x.end > now && x.end <= now + 31 * 864e5 && docInGame(x));
    // 登録者の名前は運営者だけ見られる（users は運営者だけ読める）
    const names = {};
    if (S.isAdmin && S.backend.getUserNickname) {
      await Promise.all([...new Set(mine.map((x) => x.uid))].map(async (u) => { names[u] = await S.backend.getUserNickname(u).catch(() => ""); }));
    }
    if (mine.length) {
      userNodes = [el("p", { class: "small", text: `みんなの投稿：${mine.length}件（承認なし・締切が近い順）` }),
        ...mine.map((x) => {
          const deadline = new Date(x.end).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
          const own = S.user && x.uid === (S.backend.isDemo ? "me" : S.user.uid);
          const del = own || S.isAdmin ? el("button", { class: "btn ghost", type: "button", text: "🗑 削除", onclick: async () => {
            if (!confirm("この投稿を削除しますか？")) return;
            try { await S.backend.deleteUserLottery(x.id); openLotteries(); } catch { toast("削除できませんでした"); }
          } }) : null;
          return el("div", { class: "lot-web" },
            el("a", { href: x.url, target: "_blank", rel: "noopener", text: x.title }),
            el("p", { class: "meta", text: `締切 ${deadline}・運営は確認していません` }),
            S.isAdmin ? el("p", { class: "meta", text: `🛠 登録者：${names[x.uid] || "（名前なし）"}` }) : null,
            del);
        })];
    }
  } catch (e) { console.warn(e); }
  const addBtn = el("button", { class: "btn sec", type: "button", text: "＋ 抽選情報を追加", onclick: () => openUserLotteryForm() });
  const list = (await loadLotteries(true)).filter((x) => x.kind !== "event" && !isAnn(x) && x.end >= Date.now() && (x.flags || 0) < HIDE_FLAGS && docInGame(x)).filter((x) => {
    const s = S.stores.find((v) => v.id === x.storeId);
    return s && (!S.pref || s.pref === S.pref);
  }).sort((a, b) => a.end - b.end); // 締切が近い順
  box.replaceChildren(addBtn, ...webNodes, ...userNodes, ...(list.length ? [el("p", { class: "small", text: `お店で登録された抽選：${list.length}件（締切が近い順）` }), ...list.map((x) => lotteryItem(x))] : [el("p", { class: "small", text: "お店で登録された抽選・予約はまだありません。お店で見つけたら登録してみよう！" })]));
}
function dateInput(v) { return el("input", { type: "date", value: new Date(v + 9 * 3600e3).toISOString().slice(0, 10) }); }
function openLotteryForm(s) {
  if (!ready()) return;
  const kind = el("select", {}, el("option", { value: "lottery", text: "🎟 抽選" }), el("option", { value: "reserve", text: "📝 予約" }), el("option", { value: "event", text: "🏆 大会・イベント" }));
  const startLabel = el("label", { text: "受付開始" }), endLabel = el("label", { text: "締切" });
  kind.onchange = () => { const ev = kind.value === "event"; startLabel.textContent = ev ? "開催日（はじまり）" : "受付開始"; endLabel.textContent = ev ? "開催日（おわり・1日だけなら同じ日）" : "締切"; };
  const title = el("input", { type: "text", maxLength: 40, placeholder: "例：最強の戦士 BOX抽選" });
  const how = el("input", { type: "text", maxLength: 100, placeholder: "例：レジで応募用紙を記入。1人1口" });
  const start = dateInput(Date.now()), end = dateInput(Date.now() + 7 * 864e5);
  const save = el("button", { class: "btn", type: "button", text: "登録する" });
  save.onclick = busy(save, async () => {
    const t = clean(title.value, 40), h = clean(how.value, 100);
    if (!t) return toast("タイトルを入れてね");
    { const why = textProblem(t + " " + h); if (why) return toast(why); }
    const st = Date.parse(start.value + "T00:00:00+09:00"), en = Date.parse(end.value + "T23:59:00+09:00");
    if (!st || !en) return toast("日付を選んでね");
    if (en < st) return toast(kind.value === "event" ? "おわりの日は、はじまりの日と同じか後にしてね" : "締切は受付開始より後にしてね");
    if (en <= Date.now()) return toast(kind.value === "event" ? "もう終わった日付です" : "締切がもう過ぎています");
    if (en > Date.now() + 89 * 864e5) return toast("締切は3か月以内にしてね");
    if (st < Date.now() - 29 * 864e5) return toast("受付開始は1か月以内の日付にしてね");
    const x = await S.backend.addLottery({ storeId: s.id, kind: kind.value, title: t, how: h, start: st, end: en, gameType: currentGame() });
    lotCache = [...(lotCache || []), x].sort((a, b) => a.end - b.end);
    toast("登録しました。みんなに伝わります！");
    openStore(s.id);
  });
  openSheet(el("h2", { text: "🎟 抽選・予約・大会を登録" }), el("p", { class: "sub", text: s.name }),
    el("label", { text: "種類" }), kind, el("label", { text: "タイトル（40文字まで）" }), title,
    startLabel, start, endLabel, end,
    el("label", { text: "応募の方法など（100文字まで・任意）" }), how,
    el("p", { class: "small", text: "お店に貼ってあるお知らせなど、本当の情報だけ登録してね。電話番号やURLは書けません。1分に1回まで登録できます。" }),
    save, el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: () => openStore(s.id) }));
}
// 再販・発売の告知を登録する（コンビニなどで、再販や発売があるとき）
function openAnnounceForm(s) {
  if (!ready()) return;
  let kindV = "restock";
  const seg = el("div", { class: "seg ann-seg" });
  const drawSeg = () => seg.replaceChildren(...ANN_KINDS.map((k) => el("button", { type: "button", class: k === kindV ? "on" : "", text: LOT_KIND[k], onclick: () => { kindV = k; drawSeg(); } })));
  drawSeg();
  const title = el("input", { type: "text", maxLength: 40, placeholder: "例：最強の戦士（ブースターパック）" });
  const day = dateInput(Date.now());
  day.min = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  day.max = new Date(Date.now() + 30 * 864e5 + 9 * 3600e3).toISOString().slice(0, 10);
  const how = el("input", { type: "text", maxLength: 100, placeholder: "例：朝7時の品出しで並ぶ予定。1人2パックまで" });
  const save = el("button", { class: "btn", type: "button", text: "📣 告知する" });
  save.onclick = busy(save, async () => {
    const t = clean(title.value, 40), h = clean(how.value, 100);
    if (!t) return toast("商品名を入れてね");
    { const why = textProblem(t + " " + h); if (why) return toast(why); }
    const st = Date.parse(day.value + "T00:00:00+09:00"), en = Date.parse(day.value + "T23:59:00+09:00");
    if (!st) return toast("日にちを選んでね");
    if (en <= Date.now()) return toast("今日か、これからの日にちにしてね");
    if (st > Date.now() + 30 * 864e5) return toast("日にちは30日先までにしてね");
    const x = await S.backend.addLottery({ storeId: s.id, kind: kindV, title: t, how: h, start: st, end: en, gameType: currentGame() });
    lotCache = [...(lotCache || []), x];
    updateStockStrip();
    toast("告知しました。みんなに伝わります！");
    openStore(s.id);
  });
  openSheet(el("h2", { text: "📣 再販・発売を告知" }), el("p", { class: "sub", text: s.name }),
    el("label", { text: "種類" }), seg,
    el("label", { text: "商品名（40文字まで）" }), title,
    el("label", { text: "日にち（今日〜30日先）" }), day,
    el("label", { text: "ひとこと（100文字まで・任意）" }), how,
    el("p", { class: "small", text: "お店の人に聞いた・お店に貼ってあるなど、本当の情報だけ告知してね。うその告知は通報でかくれます。電話番号やURLは書けません。1分に1回まで告知できます。" }),
    save, el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: () => openStore(s.id) }));
}
// 全国の再販・発売の告知の一覧
async function openAnnouncements() {
  if (!isMember()) return openSheet(memberLock());
  openSheet(el("h2", { text: "📣 再販・発売の告知" }), el("p", { class: "sub", text: "読み込み中…" }));
  const list = activeAnnouncements(await loadLotteries(true));
  openSheet(el("h2", { text: "📣 再販・発売の告知" }),
    el("p", { class: "sub", text: "みんなが告知した、これからの再販・発売です（日にちが近い順）。お店のページの「📣 再販・発売を告知する」から告知できます。" }),
    el("p", { class: "meta", text: `${list.length}件` }),
    ...(list.length ? list.slice(0, 100).map((x) => lotteryItem(x)) : [el("p", { class: "small", text: "まだ告知はありません。お店で再販や発売の情報を見つけたら告知してね！" })]),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: closeSheet }));
}
async function lotterySection(s) {
  const box = el("div", { class: "lot-sec" });
  loadLotteries().then((list) => {
    const all = list.filter((x) => x.storeId === s.id && (x.flags || 0) < HIDE_FLAGS && docInGame(x));
    const mine = all.filter((x) => x.end >= Date.now());
    const ended = all.filter((x) => x.end < Date.now() && x.kind === "lottery");
    const rate = storeLotteryRate(all);
    box.replaceChildren(
      ...(rate ? [el("p", { class: "trend", text: rate })] : []),
      ...(mine.some(isAnn) ? [el("h3", { class: "mini-h", text: "📣 このお店の再販・発売の告知" }), ...mine.filter(isAnn).map((x) => lotteryItem(x, { withStore: false }))] : []),
      ...(mine.some((x) => !isAnn(x)) ? [el("h3", { class: "mini-h", text: "🎟 このお店の抽選・予約・大会" }), ...mine.filter((x) => !isAnn(x)).map((x) => lotteryItem(x, { withStore: false }))] : []),
      ...(ended.length ? [el("h3", { class: "mini-h", text: "📮 最近終わった抽選（結果を教えてね）" }), ...ended.map((x) => lotteryItem(x, { withStore: false }))] : []),
      el("button", { class: "btn sec ann-btn", type: "button", text: "📣 再販・発売を告知する", onclick: () => openAnnounceForm(s) }),
      el("button", { class: "btn ghost", type: "button", text: "🎟 抽選・予約・大会を登録", onclick: () => openLotteryForm(s) }));
  });
  return box;
}
// お気に入りのお店の抽選が48時間以内に締め切られるとき、開いたときにお知らせ
async function showLotteryNews() {
  if (!isMember()) return;
  const all = await loadLotteries();
  updateStockStrip(); // 告知を上の帯に出す
  if (!S.favs.size) return;
  // お気に入りのお店で、今日・明日の再販・発売があれば先に知らせる
  const ann = activeAnnouncements(all).filter((x) => S.favs.has(x.storeId) && x.start - Date.now() < 48 * 3600e3);
  if (ann.length) {
    const b = $("#lotNews"), s = S.stores.find((v) => v.id === ann[0].storeId);
    b.querySelector("span").textContent = `📣 お気に入りの${s ? s.name : "お店"}で「${ann[0].title}」の${LOT_KIND[ann[0].kind].slice(2)}（${annWhen(ann[0]).replace(/^\S+ /, "")}）${ann.length > 1 ? `ほか${ann.length - 1}件` : ""}`;
    b.querySelector("span").onclick = () => { b.hidden = true; if (ann.length === 1 && s) { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } else openAnnouncements(); };
    b.querySelector("button").onclick = () => { b.hidden = true; };
    b.hidden = false;
    return;
  }
  const soon = all.filter((x) => x.kind !== "event" && !isAnn(x) && x.end >= Date.now() && S.favs.has(x.storeId) && (x.flags || 0) < HIDE_FLAGS && x.end - Date.now() < 48 * 3600e3 && docInGame(x));
  if (!soon.length) return;
  const b = $("#lotNews");
  const s = S.stores.find((v) => v.id === soon[0].storeId);
  b.querySelector("span").textContent = `🎟 お気に入りのお店の「${soon[0].title}」は${lotLeft(soon[0].end).replace("⏰ ", "")}${soon.length > 1 ? `（ほか${soon.length - 1}件）` : ""}`;
  b.querySelector("span").onclick = () => { b.hidden = true; if (soon.length === 1 && s) { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } else openLotteries(); };
  b.querySelector("button").onclick = () => { b.hidden = true; };
  b.hidden = false;
}

// ---------- 新商品ボタンに、次の発売日を書く（「🆕 新商品リスト」のボタン） ----------
async function showCountdown() {
  const next = (await loadReleases()).map((x) => ({ ...x, d: daysUntil(x.date) })).filter((x) => x.d >= 0).sort((a, b) => a.d - b.d)[0];
  const b = $("#newProductBtn");
  if (!next || !b) return;
  const md = next.date.slice(5).replace("-", "/");
  b.textContent = next.d === 0 ? "🆕 新商品リスト【今日発売】" : `🆕 新商品リスト【${md}】`;
  b.title = next.name;
}

// ---------- 友だち招待（友だちの新規登録完了で招待者に50ベリー、最大5人まで） ----------
const REF_KEY = "opmap-ref";
function saveRefFromUrl() {
  try {
    const r = new URLSearchParams(location.search).get("ref");
    if (r && /^[A-Za-z0-9]{10,128}$/.test(r)) localStorage.setItem(REF_KEY, r);
  } catch { /* なにもしない */ }
}
async function claimInviteOnce() {
  let r = "";
  try { r = localStorage.getItem(REF_KEY) || ""; } catch { return; }
  if (!r) return;
  try { await S.backend.claimInvite(r); toast("🎁 招待でようこそ！招待してくれた人に50ベリーが入ります"); } catch { /* 古いアカウントなどは対象外 */ }
  try { localStorage.removeItem(REF_KEY); } catch { /* なにもしない */ }
}
async function openInvite() {
  if (!ready()) return;
  const url = `${APP_URL}?ref=${encodeURIComponent(S.backend.isDemo ? "demo" : S.user.uid)}`;
  const count = el("b", { text: "…" });
  const progress = el("b", { text: "…" });
  const copy = el("button", { class: "btn sec", type: "button", text: "🔗 招待リンクをコピー" });
  copy.onclick = async () => { try { await navigator.clipboard.writeText(url); toast("コピーしました"); } catch { toast("コピーできませんでした"); } };
  const text = "ワンピースカードの在庫を地図でみんなで報告し合えるアプリ「トレジャーカードマップ」に招待するよ🗺 店舗検索は登録なし、在庫・口コミ・抽選は無料会員で見られるよ！";
  openSheet(el("h2", { text: "🎁 友だちを招待" }),
    el("p", { class: "sub", text: "この招待リンクから友だちが新規登録を完了すると、あなたに50ベリー入ります。最大5人まで（最大250ベリー）です。" }),
    el("p", {}, "これまでに招待した人：", count, "人"),
    el("p", {}, "招待でもらえるベリー：", progress, " / 250ベリー"),
    copy, xShareBtn(`${text}\n${TAGS}`, url), lineShareBtn(text, url),
    el("p", { class: "small", text: "※ リンクには、あなたを見分けるための番号（ユーザーID）が入ります。メールアドレスは入りません。" }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openAccount }));
  try { const n = await S.backend.myInviteCount(); count.textContent = n; progress.textContent = Math.min(n, INVITE_CAP) * INVITE_PT; }
  catch { count.textContent = "-"; progress.textContent = "-"; }
}

// ---------- 在庫の通知（お気に入りのお店に「在庫あり」の報告が来たらお知らせ） ----------
// しくみ：通知の宛先とお気に入りを、この端末の中で暗号化してから保存する。
//         中身を読めるのは、通知を送る自動の仕組み（GitHub Actions）だけ。
// 公開してよい鍵は、通知を送る自動の仕組みが data/push-public.json に書き出す
let pushPubCache = null;
async function loadPushPub() {
  if (pushPubCache) return pushPubCache;
  const res = await fetch("data/push-public.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("push-not-ready");
  pushPubCache = await res.json();
  return pushPubCache;
}
const PUSH_KID_KEY = "opmap-push-kid";
const PUSH_KEY = "opmap-push";
const b64u = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)),
};
async function sealBox(obj) {
  const { subtle } = crypto;
  const pub = await loadPushPub();
  const serverPub = await subtle.importKey("raw", b64u.dec(pub.boxPublicKey), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const eph = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const bits = await subtle.deriveBits({ name: "ECDH", public: serverPub }, eph.privateKey, 256);
  const hk = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const key = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode("tcm-push-v1") }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return ["v1", b64u.enc(await subtle.exportKey("raw", eph.publicKey)), b64u.enc(iv), b64u.enc(ct)].join(".");
}
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !!crypto?.subtle;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
function pushOn() { try { return localStorage.getItem(PUSH_KEY) === "1"; } catch { return false; } }
function setPushOn(v) { try { localStorage.setItem(PUSH_KEY, v ? "1" : "0"); } catch { /* なにもしない */ } }
async function pushSub(create) {
  const reg = await navigator.serviceWorker.register("sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) {
    const pub = await loadPushPub();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u.dec(pub.vapidPublicKey) });
    try { localStorage.setItem(PUSH_KID_KEY, pub.kid); } catch { /* なにもしない */ }
  }
  return sub;
}
// 鍵が新しくなっていたら、通知の登録をやり直す（だめなら「ONにし直してね」と出す）
async function checkPushKey() {
  if (!pushOn() || !pushSupported() || Notification.permission !== "granted") return;
  let pub, kid = "";
  try { pub = await loadPushPub(); kid = localStorage.getItem(PUSH_KID_KEY) || ""; } catch { return; }
  if (kid === pub.kid) return;
  try {
    const old = await pushSub(false);
    if (old) await old.unsubscribe();
    await pushSub(true);
    if (S.user?.emailVerified) await syncPush();
  } catch {
    setPushOn(false);
    toast("通知の設定が新しくなりました。メニューの「🔔 在庫の通知」からONにし直してね");
  }
}
async function syncPush() {
  const sub = await pushSub(false);
  if (!sub) { setPushOn(false); return false; }
  const kw = kwConf();
  await S.backend.savePush(await sealBox({ s: sub.toJSON(), f: [...S.favs].slice(0, 100), k: kw.k, r: kw.r, p: kw.p, m: !!kw.m }));
  return true;
}
let pushTimer;
function pushFavsChanged() {
  if (!pushOn() || !S.user?.emailVerified || !pushSupported()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => syncPush().catch((e) => console.warn(e)), 3000);
}
async function openNotify() {
  if (!isMember()) return openSheet(memberLock());
  const box = el("div");
  const draw = () => {
    if (!pushSupported()) {
      box.replaceChildren(el("p", { class: "small", text: isIOS() && !isStandalone()
        ? "iPhoneで通知を受け取るには、先にホーム画面に追加してね：Safariの「共有」ボタン →「ホーム画面に追加」→ ホーム画面のトレカマップから開いて、もう一度ここへ。"
        : "この端末・ブラウザは通知に対応していません。" }));
      return;
    }
    if (isIOS() && !isStandalone()) {
      box.replaceChildren(el("p", { class: "small", text: "iPhoneは、ホーム画面に追加したアプリからだけ通知を受け取れます。Safariの「共有」→「ホーム画面に追加」をして、ホーム画面のトレカマップから開いてね。" }));
      return;
    }
    const on = pushOn() && Notification.permission === "granted";
    const btn = el("button", { class: on ? "btn ghost" : "btn", type: "button", text: on ? "🔕 通知をOFFにする" : "🔔 通知をONにする" });
    btn.onclick = busy(btn, async () => {
      if (on) {
        const sub = await pushSub(false).catch(() => null);
        if (sub) await sub.unsubscribe().catch(() => {});
        if (S.user) await S.backend.deletePush().catch(() => {});
        setPushOn(false); toast("通知をOFFにしました"); return draw();
      }
      if (!ready()) return;
      try { await loadPushPub(); } catch { return toast("通知の準備中です。30分ほどしてからもう一度ためしてね"); }
      const p = await Notification.requestPermission();
      if (p !== "granted") return toast("通知が許可されませんでした（設定から許可できます）");
      await pushSub(true);
      setPushOn(true);
      await syncPush();
      toast(S.favs.size ? "通知をONにしました！" : "通知をONにしました。お店を ❤️ お気に入りにすると届きます");
      draw();
    });
    box.replaceChildren(el("p", {}, on ? "🔔 いまは ON です" : "🔕 いまは OFF です"), btn, ...(on ? [kwSection()] : []));
  };
  draw();
  openSheet(el("h2", { text: "🔔 在庫の通知" }),
    el("p", { class: "sub", text: "❤️ お気に入りのお店に「在庫あり」の報告が来たら、スマホにお知らせします。" }),
    el("p", { class: "sub", text: "🤝 おたがいにフォローし合っている人が在庫を報告したときも、お知らせします。" }), box,
    el("p", { class: "small", text: `いまのお気に入り：${S.favs.size}店（最大100店まで通知）` }),
    el("p", { class: "small", style: "white-space:pre-line", text: "・通知は30分〜1時間おきにまとめて届きます（すぐには届きません）。\n・通知の宛先とお気に入りは、端末の中で暗号化してから保存します。ほかの人には読めません。\n・ログインが必要です（いたずら防止のため）。" }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
}

// ---------- 今日のミッション（1つ5pt。ポイントは6時間ごとの集計でランキングに入る） ----------
function jstDayStart() { const n = Date.now() + 9 * 3600e3; return n - (n % 864e5) - 9 * 3600e3; }
async function openMissions() {
  if (!isMember()) return openSheet(memberLock());
  const me = S.user ? (S.backend.isDemo ? "me" : S.user.uid) : null;
  const t0 = jstDayStart();
  const mine = me ? S.reports.filter((r) => r.uid === me && r.createdAt >= t0) : [];
  const stores = new Set(mine.map((r) => r.storeId));
  const rows = el("div");
  const draw = (photo) => {
    const list = [
      { ok: stores.size >= 1, name: "在庫を1回報告する", hint: "お店で「📍 いるお店で報告」を押すだけ" },
      { ok: stores.size >= 2, name: "2つのお店で報告する", hint: `いま${Math.min(stores.size, 2)}/2店` },
      { ok: photo, name: "お店の写真を1枚投稿する", hint: "売り場や棚の写真（人が写らないように）" },
    ];
    const done = list.filter((x) => x.ok).length;
    rows.replaceChildren(
      el("p", { class: "mission-total", text: `今日の達成：${done}/3（+${done * 5}pt）` }),
      ...list.map((x) => el("div", { class: "mission" + (x.ok ? " done" : "") },
        el("span", { class: "m-ic", text: x.ok ? "✅" : "⬜" }),
        el("div", {}, el("b", { text: `${x.name}　+5pt` }), el("div", { class: "meta", text: x.hint })))));
  };
  draw(false);
  openSheet(el("h2", { text: "🎯 今日のミッション" }),
    el("p", { class: "sub", text: "毎日0時（日本時間）に新しくなります。達成したポイントは、6時間ごとの集計で月間ランキングに入ります。" }),
    me ? rows : el("p", { class: "small", text: "ミッションに参加するにはログインしてね（無料）。" }),
    me ? null : el("button", { class: "btn", type: "button", text: "ログイン", onclick: () => ready() }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  if (me) { try { draw(await S.backend.myPhotoToday(t0)); } catch { /* 読めなくても表示はそのまま */ } }
}

// ---------- 大会・イベント（抽選・予約ボードと同じしくみ） ----------
async function openEvents() {
  if (!isMember()) return openSheet(memberLock());
  const box = el("div", {}, el("p", { class: "small", text: "読み込み中…" }));
  openSheet(el("h2", { text: "🏆 大会・イベント" }),
    el("p", { class: "sub", text: `${S.pref || "全国"}のカードショップなどの大会・イベントです。お店のページから登録できます。` }), box,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  const list = (await loadLotteries(true)).filter((x) => x.kind === "event" && x.end >= Date.now() && (x.flags || 0) < HIDE_FLAGS && docInGame(x)).filter((x) => {
    const s = S.stores.find((v) => v.id === x.storeId);
    return s && (!S.pref || s.pref === S.pref);
  }).sort((a, b) => a.start - b.start);
  const official = await officialEventNodes();
  box.replaceChildren(...official,
    el("h3", { class: "mini-h", text: "🏪 みんなが登録したお店の大会" }),
    ...(list.length ? list.map((x) => lotteryItem(x)) : [el("p", { class: "small", text: "いま登録されている大会・イベントはありません。お店で見つけたら登録してみよう！" })]));
}
// 公式サイトの大会（data/events.json。運営が公式サイトを見てまとめる）
async function officialEventNodes() {
  if (currentGame() !== "onepiece") return [];
  let data;
  try { data = await (await fetch(`data/events.json?v=${Math.floor(Date.now() / 3600e3)}`)).json(); } catch { return []; }
  const now = Date.now();
  const t = (d, end) => Date.parse(`${d}T${end ? "23:59" : "00:00"}:00+09:00`);
  const items = (data.items || []).filter((x) => t(x.end, true) >= now);
  const fmt = (x) => x.start === x.end ? md(t(x.start)) : `${md(t(x.start))}〜${md(t(x.end))}`;
  const when = (x) => t(x.start) > now ? (Math.ceil((t(x.start) - now) / 864e5) <= 1 ? "⏰ もうすぐ" : `あと${Math.ceil((t(x.start) - now) / 864e5)}日`) : "🎉 開催中";
  const item = (x) => el("div", { class: "lot-web off-ev" + (S.pref && x.pref === S.pref ? " near" : "") },
    el("div", { class: "row" }, el("b", { text: x.name }), el("span", { class: "meta", text: when(x) })),
    el("p", { class: "meta", text: `📅 ${fmt(x)}${x.place ? "・📍 " + x.place : ""}${S.pref && x.pref === S.pref ? "（あなたの県）" : ""}` }),
    x.note ? el("p", { class: "small", text: x.note }) : null,
    el("a", { href: x.url, target: "_blank", rel: "noopener", text: "公式ページで確認 ›" }));
  const big = items.filter((x) => x.type === "big").sort((a, b) => (b.pref === S.pref) - (a.pref === S.pref) || t(a.start) - t(b.start));
  const shop = items.filter((x) => x.type !== "big").sort((a, b) => t(a.start) - t(b.start));
  return [
    el("p", { class: "small", text: `公式サイトの大会を運営がまとめています（${data.updated}更新）。参加の前に、かならず公式ページで確かめてね。` }),
    ...(big.length ? [el("h3", { class: "mini-h", text: "🏴‍☠️ 大きな会場の公式大会" }), ...big.map(item)] : []),
    ...(shop.length ? [el("h3", { class: "mini-h", text: "⚓ お店で開かれる公式大会" }), ...shop.map(item)] : []),
  ];
}

// ---------- 商品名の通知の設定（この端末に保存。送るときは暗号化） ----------
const KW_KEY = "opmap-push-kw";
function kwConf() { try { return JSON.parse(localStorage.getItem(KW_KEY)) || { k: [], r: 30, p: null }; } catch { return { k: [], r: 30, p: null }; } }
function setKwConf(c) { try { localStorage.setItem(KW_KEY, JSON.stringify(c)); } catch { /* なにもしない */ } }
function kwSection(after) {
  const c = kwConf();
  const input = el("input", { type: "text", maxLength: 70, placeholder: "例：最強の戦士、OP-19（3つまで、読点で区切る）", value: c.k.join("、") });
  const r = el("select", {}, ...[10, 30, 50, 100].map((km) => el("option", { value: String(km), text: `${km}km以内`, selected: c.r === km })));
  const save = el("button", { class: "btn sec", type: "button", text: "🔎 この内容で通知する" });
  save.onclick = busy(save, async () => {
    const words = input.value.split(/[、,，\s]+/).map((w) => clean(w, 20)).filter((w) => w.length >= 2).slice(0, 3);
    for (const w of words) { const why = textProblem(w); if (why) return toast(why); }
    let p = c.p;
    if (words.length || kwConf().m) {
      try { const me = await getPos(); p = { lat: Math.round(me.lat * 20) / 20, lng: Math.round(me.lng * 20) / 20 }; } // 約5kmの細かさに丸めて保存
      catch { return toast("距離で絞るために、位置情報を許可してね"); }
    }
    setKwConf({ ...kwConf(), k: words, r: Number(r.value), p });
    if (pushOn()) await syncPush();
    toast(words.length ? `「${words.join("・")}」の在庫が${r.value}km以内で報告されたらお知らせします` : "商品名の通知をやめました");
    after?.();
  });
  return el("div", { class: "kw-box" },
    el("h3", { class: "mini-h", text: "🔎 商品名でも通知" }),
    el("p", { class: "small", text: "お気に入りのお店でなくても、さがしている商品の在庫が近くで報告されたらお知らせします。場所は約5kmの細かさに丸めて、暗号化して保存します。" }),
    input, r, morningToggle(), save);
}

// ---------- QRコードのチラシ（印刷・配布用の画像を端末の中で作る） ----------
async function drawFlyer(url) {
  const { default: qrcode } = await import("./vendor/qrcode/qrcode.mjs");
  const W = 1240, H = 1754;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const font = (px, b = true) => `${b ? "800 " : ""}${px}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",sans-serif`;
  g.fillStyle = "#fffaf0"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#14213d"; g.fillRect(0, 0, W, 300);
  g.fillStyle = "#ffd166"; g.fillRect(0, 300, W, 14);
  const logo = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = "icons/icon-512.png"; });
  if (logo) g.drawImage(logo, 70, 60, 180, 180);
  g.fillStyle = "#fff"; g.font = font(78); g.fillText("トレジャー", 290, 140);
  g.fillText("カードマップ", 290, 235);
  g.textAlign = "center"; g.fillStyle = "#14213d";
  g.font = font(64); g.fillText("ワンピースカードの在庫", W / 2, 440);
  g.fillText("みんなで地図に報告！", W / 2, 530);
  g.font = font(38, false); g.fillStyle = "#334";
  g.fillText("コンビニ・本屋・家電量販店の入荷情報がひと目で分かる", W / 2, 610);
  // QRコード
  const q = qrcode(0, "M"); q.addData(url); q.make();
  const n = q.getModuleCount(), size = 640, cell = Math.floor(size / (n + 8)), qs = cell * (n + 8);
  const qx = (W - qs) / 2, qy = 680;
  g.fillStyle = "#fff"; g.fillRect(qx, qy, qs, qs);
  g.fillStyle = "#000";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect(qx + (x + 4) * cell, qy + (y + 4) * cell, cell, cell);
  g.strokeStyle = "#14213d"; g.lineWidth = 6; g.strokeRect(qx - 3, qy - 3, qs + 6, qs + 6);
  g.fillStyle = "#e63946"; g.font = font(44); g.fillText("📱 スマホのカメラで読み取ってね", W / 2, qy + qs + 80);
  g.textAlign = "left"; g.fillStyle = "#14213d"; g.font = font(40, false);
  ["🟦 在庫ありのお店が地図でわかる", "🔔 お気に入りのお店の入荷を通知", "🏆 報告でポイント・月間ランキング"].forEach((t, i) => g.fillText(t, 200, qy + qs + 170 + i * 66));
  g.fillStyle = "#14213d"; g.fillRect(0, H - 110, W, 110);
  g.fillStyle = "#fff"; g.textAlign = "center"; g.font = font(30, false);
  g.fillText("無料・登録なしで見られます／ファンが作った非公式アプリです", W / 2, H - 45);
  return c;
}
// ---------- インスタのストーリーでシェア（縦1080×1920の画像を作って、スマホの共有メニューでインスタに渡す） ----------
// ウェブからはインスタにリンクを直接つけられないので、URLをコピーしておき「リンク」スタンプで貼ってもらう
const storyFont = (px, b = true) => `${b ? "800 " : ""}${px}px "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic",sans-serif`;
function loadImg(src) { return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }); }
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
// いま見ている地図の範囲のお店を、画像の中に描く（地図の絵そのものはコピーできないので、ピンだけ描く）
function drawMiniMap(g, x, y, w, h, list0 = null) {
  g.save(); roundRect(g, x, y, w, h, 44); g.clip();
  g.fillStyle = "#e9f7ef"; g.fillRect(x, y, w, h);
  g.strokeStyle = "#ffffff"; g.lineWidth = 10;
  for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(x, y + (h / 6) * i + (i % 2 ? 20 : -20)); g.lineTo(x + w, y + (h / 6) * i); g.stroke(); }
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + (w / 4) * i, y); g.lineTo(x + (w / 4) * i + (i % 2 ? 40 : -30), y + h); g.stroke(); }
  const latest = new Map();
  for (const r of S.reports) if ((r.flags || 0) < HIDE_FLAGS && !latest.has(r.storeId)) latest.set(r.storeId, r);
  // 地図の画面に入っているお店（少なければ、地図のまん中に近い40店）を、枠いっぱいに広げて描く
  let list = list0 || [];
  if (!list0) try {
    const bd = S.map.getBounds(), ct = S.map.getCenter();
    list = S.stores.filter((st) => bd.contains([st.lat, st.lng]));
    if (list.length < 5) list = [...S.stores].sort((a, b) => distM(ct, a) - distM(ct, b)).slice(0, 40);
  } catch { list = S.stores.slice(0, 40); }
  list = list.slice(0, 150);
  let pins = [];
  if (list.length) {
    const xs = list.map((st) => st.lng), ys = list.map((st) => -st.lat * 1.2);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 70, sc = Math.min((w - pad * 2) / Math.max(maxX - minX, 1e-4), (h - pad * 2 - 90) / Math.max(maxY - minY, 1e-4));
    const ox = x + (w - (maxX - minX) * sc) / 2, oy = y + (h - 90 - (maxY - minY) * sc) / 2;
    pins = list.map((st) => ({ st, px: ox + (st.lng - minX) * sc, py: oy + (-st.lat * 1.2 - minY) * sc }));
  }
  if (pins.length > 150) pins = pins.slice(0, 150);
  let stock = 0;
  for (const { st, px, py } of pins) {
    const r = latest.get(st.id);
    const on = r && ["in", "low"].includes(effStatus(r)) && Date.now() - r.createdAt < STAR_H * 3600e3;
    if (on) stock++;
    g.fillStyle = on ? "#4d96ff" : "#ffffff"; g.strokeStyle = on ? "#ffffff" : "#ff8fab"; g.lineWidth = 6;
    g.beginPath(); g.arc(px, py, on ? 22 : 15, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  g.restore();
  return { count: pins.length, stock };
}
// 本物の地図（国土地理院の地図タイル）に、お店のピンをのせて描く。タイルが読めないときは絵の地図にする
function storesForStory() {
  let list = [];
  try {
    const bd = S.map.getBounds(), ct = S.map.getCenter();
    list = S.stores.filter((st) => bd.contains([st.lat, st.lng]));
    if (list.length < 5) list = [...S.stores].sort((a, b) => distM(ct, a) - distM(ct, b)).slice(0, 40);
  } catch { list = S.stores.slice(0, 40); }
  return list.slice(0, 150);
}
function loadTile(src) { return new Promise((ok) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; setTimeout(() => ok(null), 6000); }); }
async function drawRealMap(g, x, y, w, h) {
  // 日本全体の地図にする（今見ている場所は使わない）。お店のピンは全国のお店
  const JAPAN = { lat: 37.6, lng: 137.0 };
  const list = S.stores.slice(0, 2000);
  // メルカトル図法：ズーム z での世界ピクセル座標
  const proj = (lat, lng, z) => { const n = 256 * 2 ** z, s2 = Math.sin((lat * Math.PI) / 180); return [((lng + 180) / 360) * n, (0.5 - Math.log((1 + s2) / (1 - s2)) / (4 * Math.PI)) * n]; };
  const S2 = 1.5; // 日本全体が枠に入る大きさ
  const z = 4; // 日本全体が入るズーム
  const [cx, cy] = proj(JAPAN.lat, JAPAN.lng, z);
  const left = cx - w / S2 / 2, top = cy - (h - 90) / S2 / 2; // 下のラベルの分だけ少し上に
  g.save(); roundRect(g, x, y, w, h, 44); g.clip();
  g.fillStyle = "#e9f7ef"; g.fillRect(x, y, w, h);
  const t0x = Math.floor(left / 256), t1x = Math.floor((left + w / S2) / 256), t0y = Math.floor(top / 256), t1y = Math.floor((top + h / S2) / 256);
  const jobs = [];
  for (let tx = t0x; tx <= t1x; tx++) for (let ty = t0y; ty <= t1y; ty++)
    jobs.push(loadTile(`https://cyberjapandata.gsi.go.jp/xyz/std/${z}/${tx}/${ty}.png`).then((img) => ({ img, tx, ty })));
  const tiles = await Promise.all(jobs);
  const ok = tiles.filter((t) => t.img).length;
  if (!ok) { g.restore(); return drawMiniMap(g, x, y, w, h, list.slice(0, 40)); }
  for (const { img, tx, ty } of tiles) if (img) g.drawImage(img, x + (tx * 256 - left) * S2, y + (ty * 256 - top) * S2, 256 * S2, 256 * S2);
  // 少しだけ明るくして、ピンを見やすくする
  g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(x, y, w, h);
  const latest = new Map();
  for (const r of S.reports) if ((r.flags || 0) < HIDE_FLAGS && !latest.has(r.storeId)) latest.set(r.storeId, r);
  let stock = 0, count = 0;
  for (const st of list) {
    const [px0, py0] = proj(st.lat, st.lng, z);
    const px = x + (px0 - left) * S2, py = y + (py0 - top) * S2;
    if (px < x || py < y || px > x + w || py > y + h) continue;
    count++;
    const r = latest.get(st.id);
    const on = r && ["in", "low"].includes(effStatus(r)) && Date.now() - r.createdAt < STAR_H * 3600e3;
    if (on) stock++;
    // しずく型のピン
    const pr = on ? 26 : 19;
    g.fillStyle = on ? "#4d96ff" : "#ff5d8f"; g.strokeStyle = "#ffffff"; g.lineWidth = 6;
    g.beginPath(); g.arc(px, py - pr * 1.3, pr, Math.PI * 0.8, Math.PI * 0.2); g.lineTo(px, py); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(px, py - pr * 1.3, pr * 0.4, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = "rgba(255,255,255,.8)"; g.fillRect(x + w - 220, y + 14, 200, 36);
  g.fillStyle = "#333"; g.font = `500 22px sans-serif`; g.textAlign = "right"; g.fillText("出典：国土地理院", x + w - 30, y + 40); g.textAlign = "center";
  g.restore();
  return { count, stock, japan: true };
}
// オリジナルのマスコット「ラッコ船長」（宝の地図を持ったラッコ）。中心 cx,cy・大きさ k
function drawMascot(g, cx, cy, k) {
  const P = (x, y) => [cx + x * k, cy + y * k];
  const circle = (x, y, r, fill, stroke, lw = 0) => { g.beginPath(); g.arc(...P(x, y), r * k, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw * k; g.stroke(); } };
  const ell = (x, y, rx, ry, fill, rot = 0) => { g.beginPath(); g.ellipse(...P(x, y), rx * k, ry * k, rot, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); };
  const line = "#5a3b2a";
  // からだ
  ell(0, 95, 92, 80, "#a9744f"); ell(0, 110, 60, 52, "#f3d9bf");
  // 宝の地図（両手で持つ）
  g.save(); g.translate(...P(0, 120)); g.rotate(-0.08);
  g.fillStyle = "#fff1c9"; g.strokeStyle = "#c9a35b"; g.lineWidth = 5 * k;
  g.beginPath(); g.roundRect ? g.roundRect(-70 * k, -38 * k, 140 * k, 76 * k, 10 * k) : g.rect(-70 * k, -38 * k, 140 * k, 76 * k); g.fill(); g.stroke();
  g.setLineDash([8 * k, 7 * k]); g.strokeStyle = "#e07a5f"; g.lineWidth = 4 * k;
  g.beginPath(); g.moveTo(-50 * k, 18 * k); g.quadraticCurveTo(-10 * k, -30 * k, 30 * k, 8 * k); g.stroke(); g.setLineDash([]);
  g.strokeStyle = "#e63946"; g.lineWidth = 6 * k; g.beginPath(); g.moveTo(30 * k, -4 * k); g.lineTo(50 * k, 16 * k); g.moveTo(50 * k, -4 * k); g.lineTo(30 * k, 16 * k); g.stroke();
  g.restore();
  circle(-62, 128, 20, "#a9744f"); circle(62, 128, 20, "#a9744f");
  // あたま
  circle(-70, -42, 26, "#a9744f"); circle(70, -42, 26, "#a9744f"); circle(-70, -42, 13, "#f3d9bf"); circle(70, -42, 13, "#f3d9bf");
  circle(0, 0, 88, "#a9744f");
  ell(0, 22, 62, 50, "#f3d9bf");
  // 目・ほっぺ・はな・口
  circle(-30, -6, 11, "#2b1d16"); circle(30, -6, 11, "#2b1d16"); circle(-26, -10, 4, "#fff"); circle(34, -10, 4, "#fff");
  ell(-52, 22, 16, 10, "rgba(255,120,150,.55)"); ell(52, 22, 16, 10, "rgba(255,120,150,.55)");
  ell(0, 14, 13, 9, "#3b2418");
  g.strokeStyle = line; g.lineWidth = 4 * k; g.lineCap = "round";
  g.beginPath(); g.moveTo(...P(0, 22)); g.quadraticCurveTo(...P(-6, 34), ...P(-14, 30)); g.moveTo(...P(0, 22)); g.quadraticCurveTo(...P(6, 34), ...P(14, 30)); g.stroke();
  // ひげ
  g.lineWidth = 2.5 * k; g.strokeStyle = "#7a5a45";
  for (const sx of [-1, 1]) for (const dy of [-6, 4]) { g.beginPath(); g.moveTo(...P(sx * 24, 22 + dy / 2)); g.lineTo(...P(sx * 58, 18 + dy)); g.stroke(); }
  // 船長ぼうし（三角帽子と金のコイン）
  g.fillStyle = "#1d3557";
  g.beginPath(); g.moveTo(...P(-105, -62)); g.quadraticCurveTo(...P(0, -175), ...P(105, -62)); g.quadraticCurveTo(...P(0, -92), ...P(-105, -62)); g.fill();
  g.strokeStyle = "#ffd166"; g.lineWidth = 6 * k; g.beginPath(); g.moveTo(...P(-98, -66)); g.quadraticCurveTo(...P(0, -98), ...P(98, -66)); g.stroke();
  circle(0, -112, 17, "#ffd166", "#e0a800", 4); circle(0, -112, 6, "#fff3b0");
}
function star(g, x, y, r, color) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = (Math.PI / 5) * i - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fillStyle = color; g.fill();
}
async function drawStory(url, shot) {
  const W = 1080, H = 1920;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const maru = (px, b = true) => `${b ? "800 " : "500 "}${px}px "Hiragino Maru Gothic ProN","Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif`;
  // 空〜海のパステル背景
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#bde0fe"); bg.addColorStop(0.55, "#ffd6e7"); bg.addColorStop(1, "#ffe8c2");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // 雲
  const cloud = (x, y, s2) => { g.fillStyle = "rgba(255,255,255,.85)"; for (const [dx, dy, r] of [[0, 0, 40], [45, -18, 52], [100, 0, 42], [50, 14, 44]]) { g.beginPath(); g.arc(x + dx * s2, y + dy * s2, r * s2, 0, Math.PI * 2); g.fill(); } };
  cloud(60, 90, 1); cloud(820, 150, 0.8); cloud(900, 1000, 0.6);
  // キラキラ
  [[140, 380, 18, "#ffd166"], [960, 330, 22, "#ff8fab"], [70, 1180, 16, "#ffffff"], [1010, 860, 14, "#ffd166"], [520, 60, 14, "#ffffff"], [980, 1460, 18, "#ff8fab"]].forEach(([x, y, r, col]) => star(g, x, y, r, col));
  // 海と波
  g.fillStyle = "#a2d2ff"; g.beginPath(); g.moveTo(0, H - 150);
  for (let x = 0; x <= W; x += 60) g.quadraticCurveTo(x + 30, H - 180, x + 60, H - 150);
  g.lineTo(W, H); g.lineTo(0, H); g.fill();
  g.fillStyle = "#cdeaff"; g.beginPath(); g.moveTo(0, H - 95);
  for (let x = 0; x <= W; x += 80) g.quadraticCurveTo(x + 40, H - 125, x + 80, H - 95);
  g.lineTo(W, H); g.lineTo(0, H); g.fill();
  // いちばん上：アプリのイラスト（読めないときは、絵で描いたマスコットとタイトル）
  const hero = await loadImg("icons/mascot.jpg");
  if (hero) {
    const hs = 580, hx = (W - hs) / 2, hy = 50;
    g.fillStyle = "#ffffff"; roundRect(g, hx - 14, hy - 14, hs + 28, hs + 28, 70); g.fill();
    g.save(); roundRect(g, hx, hy, hs, hs, 58); g.clip(); g.drawImage(hero, hx, hy, hs, hs); g.restore();
  } else {
    g.fillStyle = "#ffffff"; roundRect(g, 60, 70, W - 120, 220, 60); g.fill();
    g.fillStyle = "#1d3557"; g.font = maru(74); g.fillText("トレジャーカードマップ", 110, 210);
    drawMascot(g, W / 2, 470, 1);
  }
  // キャッチコピー
  g.textAlign = "center"; g.lineJoin = "round";
  const outline = (t, y, size, fill) => { g.font = maru(size); g.strokeStyle = "#ffffff"; g.lineWidth = 18; g.strokeText(t, W / 2, y); g.fillStyle = fill; g.fillText(t, W / 2, y); };
  outline("ワンピカの在庫、", 742, 66, "#ff5d8f");
  outline("みんなで見つけよう！", 826, 66, "#1d3557");
  // 地図（または自分のスクショ）
  const fx = 90, fy = 875, fw = W - 180, fh = 480;
  g.fillStyle = "#ffffff"; roundRect(g, fx - 14, fy - 14, fw + 28, fh + 28, 56); g.fill();
  let info = null;
  if (shot) {
    g.save(); roundRect(g, fx, fy, fw, fh, 44); g.clip();
    const sc = Math.max(fw / shot.width, fh / shot.height), dw = shot.width * sc, dh = shot.height * sc;
    g.drawImage(shot, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh); g.restore();
  } else info = await drawRealMap(g, fx, fy, fw, fh);
  if (info && info.count) {
    const label = info.stock ? `💙 在庫あり ${info.stock}店　📍 お店 ${info.count}店` : `📍 全国のお店 ${info.count}店`;
    g.fillStyle = "rgba(255,255,255,.92)"; roundRect(g, fx + 40, fy + fh - 96, fw - 80, 70, 35); g.fill();
    g.fillStyle = "#1d3557"; g.font = maru(36); g.fillText(label, W / 2, fy + fh - 48);
  }
  // QRコード（左下）
  const { default: qrcode } = await import("./vendor/qrcode/qrcode.mjs");
  const q = qrcode(0, "M"); q.addData(url); q.make();
  outline("無料だから、とりあえず始めよう！", 1450, 50, "#ff5d8f");
  const n = q.getModuleCount(), cell = Math.floor(240 / (n + 4)), qs = cell * (n + 4), qx = 100, qy = 1515;
  g.fillStyle = "#ffffff"; roundRect(g, qx - 20, qy - 20, qs + 40, qs + 80, 40); g.fill();
  g.fillStyle = "#1d3557";
  for (let yy = 0; yy < n; yy++) for (let xx = 0; xx < n; xx++) if (q.isDark(yy, xx)) g.fillRect(qx + (xx + 2) * cell, qy + (yy + 2) * cell, cell, cell);
  g.fillStyle = "#ff5d8f"; g.font = maru(30); g.fillText("読みとってね♪", qx + qs / 2, qy + qs + 44);
  // できること（右下）
  const bx = qx + qs + 60, bw = W - bx - 80;
  g.fillStyle = "#ffffff"; roundRect(g, bx, qy - 20, bw, qs + 80, 40); g.fill();
  g.textAlign = "left"; g.fillStyle = "#1d3557"; g.font = maru(36);
  ["💙 在庫が地図でわかる", "🃏 シングルカード情報", "🎟 抽選情報もまとめて"].forEach((t, i) => g.fillText(t, bx + 36, qy + 70 + i * 82));
  g.textAlign = "center";
  // URL
  g.fillStyle = "#1d3557"; roundRect(g, 200, H - 112, W - 400, 76, 38); g.fill();
  g.fillStyle = "#ffffff"; g.font = maru(34); g.fillText("treasure-card-map.github.io", W / 2, H - 62);
  return c;
}
// シェアしたら記録（ログインしている人だけ・1回だけ）。1日後に100pt
async function recordShare() {
  if (!S.user?.emailVerified || !S.user?.nickname) return;
  try {
    const at = await S.backend.markShare();
    const left = SHARE_WAIT_MS - (Date.now() - at);
    setTimeout(() => toast(left > 0 ? `📸 シェアありがとう！${Math.ceil(left / 3600e3)}時間後に${SHARE_PT}ポイントが入ります` : `📸 シェアボーナス${SHARE_PT}ポイントは受け取りずみです`), 2500);
  } catch (e) { console.warn(e); }
}
async function openInstaShare(back = openFeed) {
  const url = S.user?.uid && !S.backend.isDemo ? `${APP_URL}?ref=${encodeURIComponent(S.user.uid)}` : APP_URL;
  let shot = null, canvas = null;
  const preview = el("div", {}, el("p", { class: "small", text: "画像を作っています…" }));
  const pick = el("input", { type: "file", accept: "image/*", hidden: true });
  const pickBtn = el("button", { class: "btn sec", type: "button", text: "🖼 自分のスクショに変える", onclick: () => pick.click() });
  const mapBtn = el("button", { class: "btn ghost", type: "button", text: "🗺 地図の画像にもどす", hidden: true });
  const draw = async () => {
    canvas = await drawStory(url, shot);
    preview.replaceChildren(el("img", { src: canvas.toDataURL("image/jpeg", 0.85), alt: "ストーリー用の画像", style: "width:60%;display:block;margin:0 auto;border-radius:12px;box-shadow:0 2px 10px #0004" }));
    mapBtn.hidden = !shot;
  };
  pick.onchange = async () => {
    const f = pick.files?.[0]; if (!f) return;
    const u = URL.createObjectURL(f); shot = await loadImg(u); URL.revokeObjectURL(u);
    if (!shot) return toast("画像を読み込めませんでした");
    draw();
  };
  mapBtn.onclick = () => { shot = null; draw(); };
  const share = el("button", { class: "btn insta", type: "button", text: "📸 インスタのストーリーでシェア" });
  share.onclick = busy(share, async () => {
    // 先にURLをコピー（ストーリーの「リンク」スタンプに貼るため）
    try { await navigator.clipboard.writeText(url); } catch { /* コピーできない端末 */ }
    if (!canvas) await draw();
    const blob = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
    // iPhoneは自動で写真に保存できないため、下の画像を長押しして保存してもらう
    toast("画像を長押しして「写真に保存」してね。インスタが開きます");
    // アプリを開く。開けなかった時（アプリが入っていない時）は、ブラウザでインスタを開く
    const opened = Date.now();
    location.href = "instagram://story-camera";
    setTimeout(() => { if (!document.hidden && Date.now() - opened < 4000) window.open("https://www.instagram.com/", "_blank", "noopener"); }, 1500);
    await recordShare();
  });
  const copyBtn = el("button", { class: "btn ghost", type: "button", text: "🔗 URLだけコピー" });
  copyBtn.onclick = async () => { try { await navigator.clipboard.writeText(url); toast("URLをコピーしました"); } catch { toast(url); } };
  openSheet(el("h2", { text: "📸 インスタでシェア" }),
    el("p", { class: "sub", text: "ストーリー用の画像を作りました。今見ている地図か、自分のスクショを使えます。" }),
    el("p", { class: "warn", text: `🎁 ログインしてシェアすると、1日後に${SHARE_PT}ポイント！（1人1回だけ）` }),
    preview, share,
    el("div", { class: "report" },
      el("b", { text: "ストーリーに投稿する手順" }),
      el("p", { class: "small", text: "① 上の画像を長押しして「写真に保存」を選ぶ" }),
      el("p", { class: "small", text: "② 「インスタのストーリーでシェア」を押す（インスタが開き、URLもコピーされます）" }),
      el("p", { class: "small", text: "③ インスタの「+」→「ストーリー」→ 左下の写真から、保存した画像を選ぶ" }),
      el("p", { class: "small", text: "④ 「スタンプ」→「リンク」を押し、URLを貼り付ける（コピー済み）" }),
      el("p", { class: "small", text: "⑤ 右下の「シェア」→「ストーリーズ」で投稿する" })),
    copyBtn,
    el("p", { class: "small", text: "ログインしていると、あなたの招待リンクになります（友だちが新規登録すると、あなたに50ベリー。最大5人まで）。" }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: back }));
  draw().catch((e) => { console.warn(e); preview.replaceChildren(el("p", { class: "small", text: "画像を作れませんでした" })); });
}

async function openFlyer() {
  const url = S.user?.uid && !S.backend.isDemo ? `${APP_URL}?ref=${encodeURIComponent(S.user.uid)}` : APP_URL;
  const box = el("div", {}, el("p", { class: "small", text: "作成中…" }));
  openSheet(el("h2", { text: "🖨 QRコードのチラシ" }),
    el("p", { class: "sub", text: S.user ? "あなたの招待リンク入りのチラシです。読み取った人が新規登録すると、あなたに50ベリー入ります（最大5人まで）。" : "アプリのQRコード入りのチラシです。ログインすると、招待リンク入りのチラシになります。" }),
    box, el("p", { class: "small", text: "お店に貼るときは、必ずお店の人の許可をもらってね。" }),
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  const c = await drawFlyer(url);
  const save = el("button", { class: "btn", type: "button", text: "📤 チラシを保存・シェア" });
  save.onclick = busy(save, async () => {
    const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
    const file = new File([blob], "treasure-card-map-flyer.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* キャンセル */ } }
    else { const a = el("a", { href: URL.createObjectURL(blob), download: "treasure-card-map-flyer.png" }); document.body.append(a); a.click(); a.remove(); toast("チラシを保存しました（A4で印刷できます）"); }
  });
  box.replaceChildren(el("img", { src: c.toDataURL("image/png"), alt: "QRコードのチラシ", style: "width:100%;border-radius:8px;box-shadow:0 1px 6px #0003" }), save);
}

// ============================================================
// 追加機能10（残りの数・行列・売り方まとめ・カレンダー追加・報告履歴・報告したお店の印・当たり報告・抽選の結果・Q&A）
// ============================================================
const QTY = { "1-5": "残り1〜5個", "6-10": "残り6〜10個", "11-30": "残り11〜30個", "31+": "残り31個以上" };
const CROWD = { none: "😀 並びなし", some: "🙂 少し並び", long: "😵 行列あり" };
const RARITY = { manga: "🌟 コミパラ（漫画）", sp: "✨ SPカード", sec: "💎 SEC（シークレット）", para: "🌈 パラレル", sr: "⭐ SR", other: "🎴 その他" };

// ---------- 売り方のまとめ（最近7日の報告から） ----------
function saleSummary(reps) {
  const ok = reps.filter((r) => (r.flags || 0) < HIDE_FLAGS);
  if (!ok.length) return "";
  const cnt = (key, map) => { const m = new Map(); for (const r of ok) if (r[key] && map[r[key]] && !(key === "saleType" && isSingleKey(r.product))) m.set(r[key], (m.get(r[key]) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const sale = cnt("saleType", SALE).map(([k, n]) => `${SALE[k]} ${n}`).join("・");
  const lim = cnt("limit", LIMIT).slice(0, 2).map(([k]) => LIMIT[k]).join("・");
  const crowd = ok.find((r) => r.crowd && Date.now() - r.createdAt < 6 * 3600e3);
  return [sale && `🛒 売り方（最近の報告）：${sale}`, lim && `🧾 購入制限：${lim}`, crowd && `🚶 6時間以内の行列：${CROWD[crowd.crowd]}（${timeAgo(crowd.createdAt)}）`].filter(Boolean).join("\n");
}

// ---------- 発売日をカレンダーに追加（.icsファイル） ----------
function addToCalendar(x) {
  const d = x.date.replace(/-/g, "");
  const next = new Date(Date.parse(x.date + "T00:00:00Z") + 864e5).toISOString().slice(0, 10).replace(/-/g, "");
  const esc = (v) => String(v).replace(/([,;\\])/g, "\\$1");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//treasure-card-map//JP", "BEGIN:VEVENT",
    `UID:${d}-${encodeURIComponent(x.code || x.name)}@treasure-card-map.github.io`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
    `SUMMARY:${esc("発売日：" + x.name)}`, `DESCRIPTION:${esc("在庫はトレジャーカードマップで " + APP_URL)}`,
    "BEGIN:VALARM", "TRIGGER:-PT15H", "ACTION:DISPLAY", `DESCRIPTION:${esc("明日は「" + x.name + "」の発売日")}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = el("a", { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: `${x.code || "release"}.ics` });
  document.body.append(a); a.click(); a.remove();
  toast("カレンダーのファイルを開きます。「追加」を押してね");
}

// ---------- 自分の報告（履歴・地図の印） ----------
let myRepCache = null;
async function loadMyReports(force = false) {
  if (!S.user || !S.user.emailVerified) return [];
  if (myRepCache && !force) return myRepCache;
  try { myRepCache = await S.backend.myReports(); } catch { myRepCache = []; }
  S.myStores = new Set(myRepCache.map((r) => r.storeId));
  return myRepCache;
}
async function openHistory() {
  if (!isMember()) return openSheet(memberLock());
  if (!ready()) return;
  const box = el("div", {}, el("p", { class: "small", text: "読み込み中…" }));
  openSheet(el("h2", { text: "📈 自分の報告履歴" }), box, el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  const list = await loadMyReports(true);
  const now = new Date(Date.now() + 9 * 3600e3);
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 9 * 3600e3;
  const month = list.filter((r) => r.createdAt >= monthStart);
  const stores = new Set(list.map((r) => r.storeId));
  // 最近14日の棒グラフ
  const t0 = jstDayStart();
  const days = Array.from({ length: 14 }, (_, i) => { const from = t0 - (13 - i) * 864e5; return { from, n: list.filter((r) => r.createdAt >= from && r.createdAt < from + 864e5).length }; });
  const max = Math.max(1, ...days.map((x) => x.n));
  const chart = el("div", { class: "hist-chart", role: "img", "aria-label": "最近14日の報告数" },
    ...days.map((x) => el("div", { class: "hist-col" },
      el("div", { class: "hist-bar", style: `height:${Math.round((x.n / max) * 100)}%`, title: `${x.n}件` }),
      el("span", { class: "hist-d", text: String(new Date(x.from + 9 * 3600e3).getUTCDate()) }))));
  box.replaceChildren(
    el("div", { class: "hist-stats" },
      el("div", {}, el("b", { text: String(month.length) }), el("span", { text: "今月の報告" })),
      el("div", {}, el("b", { text: String(list.length) }), el("span", { text: "これまでの報告" })),
      el("div", {}, el("b", { text: String(stores.size) }), el("span", { text: "報告したお店" }))),
    el("h3", { class: "mini-h", text: "最近14日" }), chart,
    el("h3", { class: "mini-h", text: "最近の報告" }),
    ...(list.length ? list.slice(0, 30).map((r) => {
      const s = S.stores.find((x) => x.id === r.storeId);
      return el("div", { class: "feed-item", role: "button", tabindex: "0", onclick: () => { if (s) { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } } },
        el("div", { style: "display:flex;justify-content:space-between;gap:8px" }, el("b", { text: s?.name || "（お店）" }), el("span", { class: "meta", text: timeAgo(r.createdAt) })),
        el("div", {}, el("span", { class: `badge ${r.status}`, text: STATUS[r.status] || "" }), " ", itemLabel(r) || PRODUCTS[r.product] || ""));
    }) : [el("p", { class: "small", text: "まだ報告がありません。お店で見つけたら報告してみよう！" })]));
}

// ---------- 当たり報告（開封結果） ----------
function pullItem(x, withStore = true) {
  const s = S.stores.find((v) => v.id === x.storeId);
  const mine = S.user && x.uid === (S.backend.isDemo ? "me" : S.user.uid);
  return el("div", { class: "report pull-item" },
    el("div", { class: "row" }, el("div", {}, el("span", { class: "badge in", text: RARITY[x.rarity] || "🎴" }), " ", el("b", { text: x.card })), el("span", { class: "meta", text: timeAgo(x.createdAt) })),
    withStore && s ? el("div", { class: "meta lot-store", role: "button", tabindex: "0", text: `🏪 ${s.name}（${s.pref || ""}）`, onclick: () => { S.map.setView([s.lat, s.lng], 16); openStore(s.id); } }) : null,
    el("div", { class: "meta", text: `${nickWithTrust(x.nickname)}さんが当てました！` }),
    el("div", { class: "acts" }, flagBtn("pulls", x, mine), delBtn("pulls", x, mine)));
}
function flagBtn(col, x, mine) {
  const b = el("button", { type: "button", text: "🚩 通報", disabled: mine });
  b.onclick = busy(b, async () => {
    if (!ready() || !confirmInline(b)) return;
    try { await S.backend.flagDoc(col, x.id); } catch (e) { if (e?.message !== "already") throw e; }
    x.flags = (x.flags || 0) + 1; setTimeout(() => { b.disabled = true; b.textContent = "🚩 通報済み"; }); toast("通報しました。ありがとう！");
  });
  return b;
}
function delBtn(col, x, mine, after) {
  if (!mine && !S.isAdmin) return null;
  const b = el("button", { type: "button", text: mine ? "🗑 削除" : "🛠 削除（運営）" });
  b.onclick = busy(b, async () => { if (!confirmInline(b)) return; await S.backend.deleteDocOf(col, x.id); toast("削除しました"); after ? after() : b.closest(".report")?.remove(); });
  return b;
}
async function openPulls() {
  if (!isMember()) return openSheet(memberLock());
  const box = el("div", {}, el("p", { class: "small", text: "読み込み中…" }));
  openSheet(el("h2", { text: "🎉 当たり報告" }),
    el("p", { class: "sub", text: `${S.pref || "全国"}で、最近みんなが当てたカードです。お店のページから報告できます。` }), box,
    el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: openFeed }));
  let list = [];
  try { list = await S.backend.listPulls(); } catch (e) { console.warn(e); }
  list = list.filter((x) => (x.flags || 0) < HIDE_FLAGS && (!S.pref || S.stores.find((v) => v.id === x.storeId)?.pref === S.pref));
  box.replaceChildren(...(list.length ? list.map((x) => pullItem(x)) : [el("p", { class: "small", text: "まだ当たり報告はありません。当たったら最初に報告してみよう！" })]));
}
function openPullForm(s) {
  if (!ready()) return;
  const rarity = seg(RARITY, "para");
  const card = el("input", { type: "text", maxLength: 30, placeholder: "例：モンキー・D・ルフィ（30文字まで）" });
  const send = el("button", { class: "btn", type: "button", text: "🎉 当たりを報告する" });
  send.onclick = busy(send, async () => {
    const c = clean(card.value, 30);
    if (!c) return toast("カードの名前を入れてね");
    { const why = textProblem(c); if (why) return toast(why); }
    await S.backend.addPull({ storeId: s.id, card: c, rarity: rarity.get() });
    toast("🎉 おめでとう！当たり報告をのせました");
    openStore(s.id);
  });
  openSheet(el("h2", { text: "🎉 当たりを報告" }), el("p", { class: "sub", text: s.name }),
    el("label", { text: "レア度" }), rarity.box, el("label", { text: "カードの名前" }), card,
    el("p", { class: "small", text: "このお店で買ったパックから出たカードを報告してね。30秒に1回まで。ウソの報告は通報で消えます。" }),
    send, el("button", { class: "btn ghost", type: "button", text: "もどる", onclick: () => openStore(s.id) }));
}
function pullSection(s) {
  const box = el("div", { class: "pull-sec" });
  S.backend.listPulls(s.id).then((list) => {
    const ok = list.filter((x) => (x.flags || 0) < HIDE_FLAGS).slice(0, 5);
    box.replaceChildren(
      ...(ok.length ? [el("h3", { class: "mini-h", text: "🎉 このお店の当たり報告" }), ...ok.map((x) => pullItem(x, false))] : []),
      el("button", { class: "btn ghost", type: "button", text: "🎉 当たりを報告", onclick: () => openPullForm(s) }));
  }).catch(() => box.replaceChildren(el("button", { class: "btn ghost", type: "button", text: "🎉 当たりを報告", onclick: () => openPullForm(s) })));
  return box;
}

// ---------- 抽選の結果（当選・はずれ） ----------
function lotteryResultRow(x) {
  if (x.kind !== "lottery" || x.start > Date.now()) return null;
  const win = x.win || 0, lose = x.lose || 0, n = win + lose;
  const info = el("span", { class: "meta", text: n ? `当選 ${win}・はずれ ${lose}（当選率 ${Math.round((win / n) * 100)}%）` : "結果の報告はまだありません" });
  const mk = (w) => {
    const b = el("button", { type: "button", text: w ? "🎉 当選した" : "😢 はずれた" });
    b.onclick = busy(b, async () => {
      if (!ready()) return;
      try { await S.backend.lotteryResult(x.id, w); } catch (e) { if (e?.message === "already") return toast("結果はもう報告ずみです"); throw e; }
      x[w ? "win" : "lose"] = (x[w ? "win" : "lose"] || 0) + 1;
      toast(w ? "🎉 おめでとう！" : "報告ありがとう。次はきっと当たるよ！");
      const nn = (x.win || 0) + (x.lose || 0);
      info.textContent = `当選 ${x.win || 0}・はずれ ${x.lose || 0}（当選率 ${Math.round(((x.win || 0) / nn) * 100)}%）`;
    });
    return b;
  };
  return el("div", { class: "lot-result" }, info, el("div", { class: "acts" }, mk(true), mk(false)));
}
function storeLotteryRate(list) {
  const l = list.filter((x) => x.kind === "lottery");
  const win = l.reduce((a, x) => a + (x.win || 0), 0), lose = l.reduce((a, x) => a + (x.lose || 0), 0);
  return win + lose >= 3 ? `🎯 このお店の抽選の当選しやすさ：約${Math.round((win / (win + lose)) * 100)}%（${win + lose}人の報告）` : "";
}

// ---------- お店のQ&A ----------
function qaSection(s) {
  const box = el("div", { class: "qa-sec" }, el("h3", { class: "mini-h", text: "💬 お店のQ&A" }), el("p", { class: "small", text: "読み込み中…" }));
  const draw = async () => {
    let list = [];
    try { list = (await S.backend.listQa(s.id)).filter((x) => (x.flags || 0) < HIDE_FLAGS); } catch { /* 読めないときは空 */ }
    const qs = list.filter((x) => !x.parent).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
    const me = S.user && (S.backend.isDemo ? "me" : S.user.uid);
    const input = el("input", { type: "text", maxLength: 100, placeholder: "例：入荷は何曜日が多いですか？（100文字まで）" });
    const ask = el("button", { class: "btn sec", type: "button", text: "💬 質問する" });
    ask.onclick = busy(ask, async () => {
      if (!ready()) return;
      const t = clean(input.value, 100);
      if (!t) return toast("質問を入れてね");
      { const why = textProblem(t); if (why) return toast(why); }
      await S.backend.addQa({ storeId: s.id, parent: "", text: t });
      toast("質問しました。知っている人が答えてくれるよ"); draw();
    });
    box.replaceChildren(el("h3", { class: "mini-h", text: "💬 お店のQ&A" }),
      ...(qs.length ? qs.map((q) => {
        const ans = list.filter((a) => a.parent === q.id);
        const rIn = el("input", { type: "text", maxLength: 100, placeholder: "答えを書く（100文字まで）" });
        const rBtn = el("button", { type: "button", text: "答える" });
        rBtn.onclick = busy(rBtn, async () => {
          if (!ready()) return;
          const t = clean(rIn.value, 100);
          if (!t) return toast("答えを入れてね");
          { const why = textProblem(t); if (why) return toast(why); }
          await S.backend.addQa({ storeId: s.id, parent: q.id, text: t });
          toast("答えました。ありがとう！"); draw();
        });
        return el("div", { class: "report qa-q" },
          el("div", {}, el("b", { text: "Q. " }), el("span", { class: "note", text: q.text })),
          el("div", { class: "meta", text: `${nickWithTrust(q.nickname)}・${timeAgo(q.createdAt)}` }),
          ...ans.map((a) => el("div", { class: "report qa-a" },
            el("div", {}, el("b", { text: "A. " }), el("span", { class: "note", text: a.text })),
            el("div", { class: "meta", text: `${nickWithTrust(a.nickname)}・${timeAgo(a.createdAt)}` }),
            el("div", { class: "acts" }, flagBtn("qa", a, a.uid === me), delBtn("qa", a, a.uid === me, draw)))),
          el("div", { class: "qa-reply" }, rIn, rBtn),
          el("div", { class: "acts" }, flagBtn("qa", q, q.uid === me), delBtn("qa", q, q.uid === me, draw)));
      }) : [el("p", { class: "small", text: "まだ質問はありません。" })]),
      input, ask,
      el("p", { class: "small", text: "お店の人ではなく、ユーザー同士のQ&Aです。電話番号やURLは書けません。30秒に1回まで。" }));
  };
  draw();
  return box;
}

// ---------- 朝のまとめ通知の設定（商品名の通知と同じところに保存） ----------
function morningToggle() {
  const c = kwConf();
  const cb = el("input", { type: "checkbox", checked: !!c.m });
  cb.onchange = async () => {
    const cur = kwConf();
    let p = cur.p;
    if (cb.checked && !p) {
      try { const me = await getPos(); p = { lat: Math.round(me.lat * 20) / 20, lng: Math.round(me.lng * 20) / 20 }; }
      catch { cb.checked = false; return toast("まとめの距離を決めるために、位置情報を許可してね"); }
    }
    setKwConf({ ...cur, m: cb.checked, p });
    try { if (pushOn()) await syncPush(); } catch (e) { console.warn(e); }
    toast(cb.checked ? `☀️ 毎朝7時ごろ、${cur.r || 30}km以内の在庫ありのまとめを届けます` : "朝のまとめをやめました");
  };
  return el("label", { class: "check-row" }, cb, " ☀️ 毎朝7時ごろ、近くの在庫ありのまとめも届ける（下の距離を使います）");
}

// ---------- 見本モード（その人の画面だけ。保存しない・本当の報告とは別） ----------
// 各県のお店を、在庫有り・売り切れ・取り扱いなしの見本の丸で出す（ランダム）
const DEMO_KEY = "opmap-demo";
let demoSeed = Math.floor(Math.random() * 1e9);
function demoOn() { try { return localStorage.getItem(DEMO_KEY) === "1"; } catch { return false; } }
// 在庫有り50%・売り切れ30%・取り扱いなし20%の割合でランダムに割り当て
const DEMO_STATES = [
  { fill: "#3f7fd6", label: "🟦 在庫有り（見本）" },
  { fill: "#d62828", label: "売り切れ（見本）" },
  { fill: "#7d7d7d", label: "取り扱いなし（見本）" },
];
function demoPick(id) {
  let h = demoSeed;
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0;
  const k = h % 10;
  return k < 5 ? 0 : k < 8 ? 1 : 2;
}
function renderDemo() {
  if (!S.map) return;
  if (!S.demo) S.demo = L.layerGroup().addTo(S.map);
  S.demo.clearLayers();
  const banner = $("#demoBanner");
  if (banner) banner.hidden = !demoOn();
  if (!demoOn()) return;
  const z = S.map.getZoom();
  if (z < PLACE_MIN_ZOOM) return; // 引いた地図では見本の色は出さない（未登録のお店に色をつけないため）
  const b = S.map.getBounds().pad(0.1);
  const r = z < 9 ? 3 : z < 11 ? 4.5 : z < PLACE_MIN_ZOOM ? 6 : 9;
  const seen = new Set();
  let n = 0;
  const pools = z >= PLACE_MIN_ZOOM ? [placeById.values()] : [dotPlaces()];
  for (const pool of pools) for (const p of pool) {
    if (seen.has(p.id) || p.kind === "station" || isRegistered(p)) continue;
    seen.add(p.id);
    if (!b.contains([p.lat, p.lng])) continue;
    const st = DEMO_STATES[demoPick(p.id)];
    if (++n > 1500) break;
    L.circleMarker([p.lat, p.lng], { renderer: S.canvas, radius: r, weight: 2, color: "#fff", fillColor: st.fill, fillOpacity: 0.95 })
      .on("click", () => toast("🧪 " + st.label + "：見本です（本当の在庫ではありません）")).addTo(S.demo);
  }
}
function toggleDemo() {
  const on = !demoOn();
  try { localStorage.setItem(DEMO_KEY, on ? "1" : "0"); } catch { /* なにもしない */ }
  if (on) demoSeed = Math.floor(Math.random() * 1e9);
  renderDemo();
  closeSheet();
  toast(on ? "🧪 見本モードON：丸はすべて見本です（あなたの画面だけ）" : "見本モードをOFFにしました");
}

// ---------- 英語表示の切りかえ ----------
function langLabel() { return getLang() === "en" ? "🌐 日本語" : "🌐 English"; }
function toggleLang() { setLang(getLang() === "en" ? "ja" : "en"); location.reload(); }

// ---------- 地域ページ（?pref=福岡県 で開いたら、その県にしぼる） ----------
function applyPrefFromUrl() {
  try {
    const p = new URLSearchParams(location.search).get("pref");
    if (!p || !PREFS.includes(p)) return;
    addPrefOption(p); S.pref = p; $("#prefFilter").value = p; render();
    const list = S.stores.filter((s) => s.pref === p);
    if (list.length) S.map.fitBounds(list.map((s) => [s.lat, s.lng]), { maxZoom: 12, padding: [30, 30] });
  } catch { /* 読めないリンクは無視 */ }
}

// ---------- 絞り込み ----------
function addPrefOption(p) {
  const sel = $("#prefFilter");
  if (!p || [...sel.options].some((o) => o.value === p)) return;
  const opts = [...sel.options].slice(1).map((o) => o.value).concat(p).sort((a, b) => PREFS.indexOf(a) - PREFS.indexOf(b));
  sel.replaceChildren(el("option", { value: "", text: "全国" }), ...opts.map((v) => el("option", { value: v, text: v })));
  sel.value = S.pref;
}
function initFilters() {
  document.querySelectorAll(".chip[data-f]").forEach((b) => b.addEventListener("click", () => {
    S.filter = b.dataset.f;
    document.querySelectorAll(".chip[data-f]").forEach((x) => x.classList.toggle("on", x === b));
    render();
  }));
  const pm = $("#placesMode");
  try { const v = localStorage.getItem("opmap-places-mode"); if (["all", "conv", "off"].includes(v)) S.placesMode = v; } catch {}
  pm.value = S.placesMode;
  // 「未登録をかくす」ボタン：報告がまだないお店（アイコン・点）をまとめて消す／出す
  const hu = $("#hideUnregBtn");
  let lastShown = S.placesMode === "off" ? "all" : S.placesMode;
  const syncHide = () => { const on = S.placesMode === "off"; hu.classList.toggle("on", on); hu.setAttribute("aria-pressed", String(on)); hu.textContent = on ? "👁 未登録を表示" : "🙈 未登録をかくす"; };
  const applyPlaces = () => {
    try { localStorage.setItem("opmap-places-mode", S.placesMode); } catch {}
    pm.value = S.placesMode; syncHide();
    renderPlaces(); loadPlaces(); renderFukuoka(); loadPrefData();
    if (S.placesMode !== "off" && S.map.getZoom() < PLACE_MIN_ZOOM) toast("地図を拡大すると、周辺のお店が出てきます（コンビニ・家電量販店は点で表示中）");
  };
  pm.onchange = () => { S.placesMode = pm.value; if (S.placesMode !== "off") lastShown = S.placesMode; applyPlaces(); };
  hu.onclick = () => {
    S.placesMode = S.placesMode === "off" ? lastShown : "off";
    applyPlaces();
    toast(S.placesMode === "off" ? "報告がまだないお店をかくしました（報告があるお店だけ表示）" : "報告がまだないお店も表示します");
  };
  syncHide();
  const pf = $("#productFilter");
  fillProductFilter();
  pf.onchange = () => { S.product = pf.value; render(); };
  S.game = loadGame(); applyGame();
  $("#gameBtn").onclick = openGamePicker;
  $("#prefFilter").onchange = (e) => {
    S.pref = e.target.value; render();
    const pts = S.stores.filter((s) => s.pref === S.pref).map((s) => [s.lat, s.lng]);
    if (pts.length) S.map.fitBounds(pts, { padding: [40, 40], maxZoom: 13 });
  };
}

// ---------- データ読み込み ----------
async function loadData() {
  try {
    const stores = await S.backend.listStores();
    // 在庫報告は会員だけ取得する（未登録時はリクエスト自体をしない）
    const reports = isMember() ? await S.backend.listRecentReports(DAYS) : [];
    S.stores = stores.filter((s) => typeof s.lat === "number" && typeof s.lng === "number");
    S.reports = reports.sort((a, b) => b.createdAt - a.createdAt);
    applyMemberUi();
    S.stores.forEach((s) => addPrefOption(s.pref));
    render();
  } catch (e) { console.warn(e); toast("データを読み込めませんでした"); }
}

// ---------- 起動 ----------
async function main() {
  startI18n();
  initMap();
  initFilters();
  initLotBanner();
  initHomeBanner();
  // 現在地：青い点で表示（ボタンを押したとき＋アプリを開いたとき）
  const showMe = (p) => {
    const ll = [p.coords.latitude, p.coords.longitude];
    const first = !S.myPos;
    S.myPos = { lat: ll[0], lng: ll[1], t: Date.now() };
    if (first) updateStockStrip();
    // 緑の円：ここから3km以内のお店なら投稿・報告できる
    if (S.range) S.range.setLatLng(ll); else S.range = L.circle(ll, { radius: POST_RANGE_M, color: "#16a34a", weight: 2, opacity: 0.8, dashArray: "6 6", fillColor: "#22c55e", fillOpacity: 0.08, interactive: false }).addTo(S.map);
    if (S.me) S.me.setLatLng(ll); else S.me = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: "#2563eb", fillOpacity: 1, interactive: false }).addTo(S.map);
    return ll;
  };
  const locate = (fromStart) => {
    if (!navigator.geolocation) { if (!fromStart) toast("この端末では現在地が使えません"); return; }
    const lb = $("#locateBtn"); lb.classList.add("locating");
    setTimeout(() => lb.classList.remove("locating"), 10000);
    navigator.geolocation.getCurrentPosition((p) => {
      lb.classList.remove("locating");
      const ll = showMe(p);
      // 開いた直後にお店などを選んでいたら、勝手に地図を動かさない
      if (!fromStart || $("#sheet").hidden) S.map.setView(ll, fromStart ? 15 : 14);
    }, () => { lb.classList.remove("locating"); toast(fromStart ? "現在地を表示するには、位置情報を許可してね（📍ボタンでもう一度）" : "現在地を使えませんでした（設定で許可してね）"); },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  };
  $("#locateBtn").onclick = () => { haptic(); locate(false); };
  enableSheetSwipe($("#sheet"), closeSheet);
  locate(true);
  // 歩いて動いたら青い点もついてくる（地図は動かさない）
  if (navigator.geolocation) navigator.geolocation.watchPosition((p) => { showMe(p); checkNearbyAlert(); }, () => {}, { enableHighAccuracy: true, maximumAge: 30000 });
  const useFirebase = !!(firebaseConfig.apiKey && firebaseConfig.projectId);
  if (useFirebase) {
    const { createFirebaseBackend } = await import("./backend-firebase.js?v=20261225A");
    S.backend = await createFirebaseBackend(firebaseConfig, appCheckSiteKey);
  } else {
    const { createDemoBackend } = await import("./backend-demo.js?v=20261225A");
    S.backend = createDemoBackend();
    $("#demoNote").hidden = false;
  }
  logEvent("map_view");
  let first = true;
  S.backend.onAuth(async (u) => {
    S.user = u; updateAccountBtn(); loadMyIcon();
    if (u?.emailVerified && !S.backend.isDemo) syncFollows();
    S.isAdmin = u ? await S.backend.isAdmin().catch(() => false) : false;
    if (u?.emailVerified) loadMyReports(true).then(() => { if (S.layer) render(); });
    else { S.myStores = new Set(); myRepCache = null; }
    if (u) flushQueue();
    if (u && await expireIfIdle()) { first = false; applyMemberUi(); if (S.layer) render(); return; }
    applyMemberUi();
    if (isMember()) { syncFavorites(); if (S.stores.length) loadData(); initLotBanner(); }
    else { S.reports = []; lotCache = null; if (S.layer) render(); }
    if (!first && u && !$("#sheet").hidden) { if (u.emailVerified && !u.nickname) openNickname(); else if (!u.emailVerified) openVerify(); else closeSheet(); }
    first = false;
    maybeWelcome();
    maybeInviteCampaign();
    // 登録者には、使い方のひとことを1日に1回出す（日本時間の日付で判定）
    if (isMember() && howToDue()) { markHowToShown(); setTimeout(() => { if ($("#sheet").hidden) showHowTo(); }, 1500); }
    // 既存の登録者には、任意項目の入力を一度だけお願いする（このアプリを開いているあいだに1回）
    if (u?.emailVerified && u.nickname && !S.backend.isDemo && S.backend.needsExtra() && !S.extraAsked) { S.extraAsked = true; setTimeout(() => { if ($("#sheet").hidden) openExtraProfile(); }, 4000); }
    setTimeout(() => refreshMyTitle(), 2000);
  });
  // 使っているあいだは「最後に使った時刻」を更新。しばらく閉じていて戻ってきたら期限をチェック
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") expireIfIdle(); });
  ["pointerdown", "keydown"].forEach((ev) => document.addEventListener(ev, () => {
    if (S.user && Date.now() - lastActive() > 60000) expireIfIdle();
  }, { passive: true }));
  $("#accountBtn").onclick = openAccount;
  // 更新ボタン：キャッシュを飛ばして、いちばん新しい版を読み直す
  $("#reloadBtn").onclick = () => { location.href = location.pathname + "?r=" + Date.now(); };
  $("#addStoreBtn").onclick = openAddStore;
  $("#feedBtn").onclick = openFeed;
  $("#hereBtn").onclick = openHere;
  $("#newProductBtn").onclick = openCalendar;
  $("#navFeed").onclick = openFeed;
  $("#navRank").onclick = () => openRanking();
  $("#navLot").onclick = openLotteries;
  $("#navMe").onclick = () => openAccount();
  $("#itemQChip").onclick = () => { S.itemQ = ""; syncItemChip(); render(); };
  $("#demoBanner button").onclick = toggleDemo;
  saveRefFromUrl();
  showCountdown();
  loadTrust();
  setBigText(bigText());
  applyTheme();
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);
  showReleaseBanner();
  releaseToday().then((x) => { releaseMode = !!x; });
  setInterval(flushQueue, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") flushQueue(); });
  // 開いてすぐ見える「𝕏」ボタン：アプリを紹介する文をXに入れて開く
  $("#instaShareFab").onclick = () => openInstaShare();
  $("#xModalInsta").onclick = () => { $("#xModal").hidden = true; openInstaShare(); };
  $("#xShareFab").href = `https://x.com/intent/post?text=${encodeURIComponent(`みんなでシェアしてカード集めよう！🗺\nワンピースカードの在庫を報告し合える地図アプリ「トレジャーカードマップ」\nコンビニ・本屋・家電量販店の入荷情報がひと目で分かる！無料で使えるよ\n${TAGS}`)}&url=${encodeURIComponent(APP_URL)}`;
  // 開いたときに画面の真ん中に「Xでシェアしてね」を出す（「今日はもう表示しない」を押した日は出さない）
  const XKEY = "opmap-xmodal-off";
  const today = new Date().toLocaleDateString("ja-JP");
  let off = "";
  try { off = localStorage.getItem(XKEY) || ""; } catch { /* 保存できない端末でも動かす */ }
  const modal = $("#xModal");
  const closeModal = () => { modal.hidden = true; };
  $("#xModalShare").href = $("#xShareFab").href;
  $("#xModalShare").addEventListener("click", closeModal);
  $("#xModalClose").onclick = closeModal;
  $("#xModalToday").onclick = () => { try { localStorage.setItem(XKEY, today); } catch { /* なにもしない */ } closeModal(); };
  modal.onclick = (e) => { if (e.target === modal) closeModal(); };
  // はじめての人にはガイドを先に出す（その回はシェアのお知らせは出さない）
  let guideDone = false;
  try { guideDone = localStorage.getItem(GUIDE_KEY) === "1"; } catch { /* なにもしない */ }
  if (!guideDone && !new URLSearchParams(location.search).get("s")) openGuide();
  $("#modeCancel").onclick = () => { S.mode = null; $("#modeBanner").hidden = true; };
  $(".sheet-close").onclick = closeSheet;
  loadFukuoka(); // 待たずに先に読み込む（お店の点はすぐ出す）
  loadPrefData();
  await loadData();
  showFavNews();
  applyPrefFromUrl();
  showLotteryNews();
  checkPushKey();
  // シェアされたリンク（?s=お店ID）から開いたら、そのお店を表示
  try {
    const sid = new URLSearchParams(location.search).get("s");
    const st = sid && /^[A-Za-z0-9_-]{1,64}$/.test(sid) && S.stores.find((x) => x.id === sid);
    if (st) { S.map.setView([st.lat, st.lng], 16); openStore(st.id); }
  } catch { /* 読めないリンクは無視 */ }
  // 抽選情報リンク（?lottery=1）から開いたら、抽選ボードを表示
  try {
    if (new URLSearchParams(location.search).get("lottery") === "1") openLotteries();
  } catch { /* 読めないリンクは無視 */ }
  // 画面を開いている間は2分ごとに更新
  setInterval(() => { if (document.visibilityState === "visible" && $("#sheet").hidden) loadData(); }, 120000);
  setInterval(() => showReleaseBanner(), 10 * 60e3); // 20時になったら消す（開いたままでも）
}
if (typeof window !== "undefined" && !window.__TEST__) main();

// 締切が1か月以内の抽選を、地図の上に細い帯で出す（会員のみ・Firestore officialLotteries）
async function initLotBanner() {
  const bar = $("#lotBanner");
  if (!bar) return;
  if (!isMember() || !S.backend?.listOfficialLotteries) { bar.hidden = true; return; }
  try {
    const items = await S.backend.listOfficialLotteries();
    const now = Date.now();
    const limit = now + 31 * 864e5;
    const list = items.filter((x) => x.end > now && x.end <= limit && docInGame(x)).sort((a, b) => a.end - b.end);
    if (!list.length) { bar.hidden = true; return; }
    const when = new Date(list[0].end).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
    bar.textContent = `🎟 締切1か月以内の抽選 ${list.length}件｜最初の締切 ${when}`;
    bar.onclick = () => openLotteries();
    bar.hidden = false;
  } catch { bar.hidden = true; }
}

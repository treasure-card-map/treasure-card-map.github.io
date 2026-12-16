// セキュリティルールの自動テスト
// 実行：npm i -D firebase-tools @firebase/rules-unit-testing firebase
//       npx firebase emulators:exec --only firestore --project demo-op "node tests/rules.test.mjs"
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, writeBatch, serverTimestamp, collection } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-op",
  firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
});
const verified = (uid) => env.authenticatedContext(uid, { email_verified: true }).firestore();
const unverified = env.authenticatedContext("u9", { email_verified: false }).firestore();
const guest = env.unauthenticatedContext().firestore();
const results = [];
async function t(name, p) {
  try { await p; results.push(["OK ", name]); } catch (e) { results.push(["NG ", name + " → " + e.message]); }
}

await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, "stores/s1"), { name: "店", lat: 35, lng: 135, address: "", pref: "大阪府", createdBy: "x", createdAt: new Date() });
  await setDoc(doc(db, "admins/boss"), { note: "運営者" });
  await setDoc(doc(db, "reports/r9"), { storeId: "s1", uid: "bob", nickname: "ボブ", product: "booster", setCode: "", status: "in", saleType: "pack", note: "", likes: 0, flags: 3, createdAt: new Date() });
  await setDoc(doc(db, "reports/r1"), { storeId: "s1", uid: "bob", nickname: "ボブ", product: "booster", setCode: "", status: "in", saleType: "pack", note: "", likes: 0, flags: 0, createdAt: new Date() });
});

const alice = verified("alice"), bob = verified("bob");
await t("店舗は未ログインでも見られる", assertSucceeds(getDoc(doc(guest, "stores/s1"))));
await t("在庫報告は未ログインでは見られない", assertFails(getDoc(doc(guest, "reports/r1"))));
await t("在庫報告はメール未確認では見られない", assertFails(getDoc(doc(unverified, "reports/r1"))));
await t("在庫報告は会員なら見られる", assertSucceeds(getDoc(doc(verified("alice"), "reports/r1"))));
await t("メール未確認はニックネームを作れない", assertFails(setDoc(doc(unverified, "users/u9"), { nickname: "x", createdAt: serverTimestamp() })));
await t("自分のニックネームを作れる", assertSucceeds(setDoc(doc(alice, "users/alice"), { nickname: "アリス", createdAt: serverTimestamp() })));
await t("他人のニックネームは作れない", assertFails(setDoc(doc(alice, "users/bob"), { nickname: "偽", createdAt: serverTimestamp() })));
await t("URL入りニックネームは不可", assertFails(updateDoc(doc(alice, "users/alice"), { nickname: "http://spam" })));

const report = (over = {}) => ({ storeId: "s1", uid: "alice", nickname: "アリス", product: "booster", setCode: "OP-14", status: "in", saleType: "pack", note: "あり", likes: 0, flags: 0, createdAt: serverTimestamp(), ...over });
async function postReport(db, data) {
  const b = writeBatch(db);
  b.set(doc(db, "rateLimits/alice"), { lastReport: serverTimestamp() }, { merge: true });
  b.set(doc(collection(db, "reports")), data);
  return b.commit();
}
await t("連投制限の時刻なしの報告は拒否", assertFails(setDoc(doc(alice, "reports/x1"), report())));
await t("正しい報告はOK", assertSucceeds(postReport(alice, report())));
await t("5秒以内の連投は拒否", assertFails(postReport(alice, report())));
await t("他人になりすました報告は拒否", assertFails(postReport(verified("alice"), report({ uid: "bob" }))));
await t("いいね数を最初から盛るのは拒否", assertFails(postReport(alice, report({ likes: 99 }))));
await t("31文字以上の商品名は拒否", assertFails(postReport(alice, report({ itemName: "あ".repeat(31) }))));
await t("URL入りの商品名は拒否", assertFails(postReport(alice, report({ itemName: "https://spam" }))));
await t("決められていない項目は拒否", assertFails(postReport(alice, report({ extra: 1 }))));
await new Promise((r) => setTimeout(r, 5500));
await t("商品名つきの報告はOK", assertSucceeds(postReport(alice, report({ itemName: "最強の戦士" }))));
await t("決められていない購入制限は拒否", assertFails(postReport(alice, report({ limit: "p99" }))));
await new Promise((r) => setTimeout(r, 5500));
await t("購入制限つきの報告はOK", assertSucceeds(postReport(alice, report({ limit: "p3" }))));

async function vote(db, uid, id, sub, field, to) {
  const b = writeBatch(db);
  b.set(doc(db, `reports/${id}/${sub}/${uid}`), { createdAt: serverTimestamp() });
  b.update(doc(db, `reports/${id}`), { [field]: to });
  return b.commit();
}
await t("👍は+1ならOK", assertSucceeds(vote(alice, "alice", "r1", "likes", "likes", 1)));
await t("👍の2回目は拒否", assertFails(vote(alice, "alice", "r1", "likes", "likes", 2)));
await t("👍を+10は拒否", assertFails(vote(verified("carol"), "carol", "r1", "likes", "likes", 11)));
await t("自分の投稿に👍は拒否", assertFails(vote(bob, "bob", "r1", "likes", "likes", 2)));
await t("「まだあった」は+1ならOK（項目がまだない報告でも）", assertSucceeds(vote(alice, "alice", "r1", "stills", "still", 1)));
await t("「まだあった」の2回目は拒否", assertFails(vote(alice, "alice", "r1", "stills", "still", 2)));
await t("「もうなかった」を+5は拒否", assertFails(vote(verified("carol"), "carol", "r1", "gones", "gone", 5)));
await t("「もうなかった」は+1ならOK", assertSucceeds(vote(verified("carol"), "carol", "r1", "gones", "gone", 1)));
await t("自分の報告に「まだあった」は拒否", assertFails(vote(bob, "bob", "r1", "stills", "still", 2)));
await t("他人の報告の書き換えは拒否", assertFails(updateDoc(doc(alice, "reports/r1"), { status: "out" })));
await t("他人の報告の削除は拒否", assertFails(deleteDoc(doc(alice, "reports/r1"))));
await t("自分の報告は削除できる", assertSucceeds(deleteDoc(doc(bob, "reports/r1"))));
await t("お店の書き換えは拒否", assertFails(updateDoc(doc(alice, "stores/s1"), { name: "乗っ取り" })));
await t("海外座標のお店は拒否", assertFails((async () => {
  const b = writeBatch(alice);
  b.set(doc(alice, "rateLimits/alice"), { lastStore: serverTimestamp() }, { merge: true });
  b.set(doc(collection(alice, "stores")), { name: "店", lat: 40.7, lng: -74, address: "", pref: "東京都", createdBy: "alice", createdAt: serverTimestamp() });
  return b.commit();
})()));
const newStore = (pioneer) => (async () => {
  const b = writeBatch(alice);
  b.set(doc(alice, "rateLimits/alice"), { lastStore: serverTimestamp() }, { merge: true });
  b.set(doc(collection(alice, "stores")), { name: "店", lat: 33.6, lng: 130.4, address: "", pref: "福岡県", createdBy: "alice", createdAt: serverTimestamp(), ...(pioneer ? { pioneer } : {}) });
  return b.commit();
})();
await t("開拓者の名前を他人の名前にするのは拒否", assertFails(newStore("ボブ")));
await t("開拓者の名前が自分のニックネームならOK", assertSucceeds(newStore("アリス")));
await t("他人のニックネームは削除できない", assertFails(deleteDoc(doc(verified("bob"), "users/alice"))));
await t("自分のニックネームは削除できる（アカウント削除）", assertSucceeds(deleteDoc(doc(alice, "users/alice"))));
// ---- 運営者 ----
const boss = verified("boss");
await t("運営者でない人は他人の報告を消せない", assertFails(deleteDoc(doc(alice, "reports/r9"))));
await t("運営者は通報された報告を消せる", assertSucceeds(deleteDoc(doc(boss, "reports/r9"))));
await t("運営者の名簿は自分で作れない", assertFails(setDoc(doc(alice, "admins/alice"), { note: "x" })));
await t("運営者の名簿は他人には読めない", assertFails(getDoc(doc(alice, "admins/boss"))));
// ---- これから行く ----
const slot = Math.floor(Date.now() / 7200000);
const going = (db, uid, n, s = slot) => (async () => {
  const b = writeBatch(db);
  const id = `s1_${s}`;
  b.set(doc(db, "goings", id), { storeId: "s1", slot: s, n }, n > 1 ? { merge: true } : undefined);
  b.set(doc(db, "goings", id, "marks", uid), { createdAt: serverTimestamp() });
  return b.commit();
})();
await t("「これから行く」1人目はOK", assertSucceeds(going(alice, "alice", 1)));
await t("同じ人の2回目は拒否", assertFails(going(alice, "alice", 2)));
await t("2人目は+1ならOK", assertSucceeds(going(bob, "bob", 2)));
await t("人数を+5は拒否", assertFails(going(verified("carol"), "carol", 7)));
await t("ちがう時間帯の番号は拒否", assertFails(going(verified("dave"), "dave", 1, slot - 5)));
await t("だれが行くかは他人には見えない", assertFails(getDoc(doc(bob, "goings", `s1_${slot}`, "marks", "alice"))));
await t("「これから行く」人数は未ログインでは見られない", assertFails(getDoc(doc(guest, "goings", `s1_${slot}`))));
await t("「これから行く」人数は会員なら見られる", assertSucceeds(getDoc(doc(alice, "goings", `s1_${slot}`))));

// ---- なりすまし・個人情報・見えない文字の対策 ----
const erin = verified("erin");
const nick = (n) => setDoc(doc(erin, "users/erin"), { nickname: n, createdAt: serverTimestamp() });
await t("「運営」を含むニックネームは拒否", assertFails(nick("トレカ運営")));
await t("「公式」を含むニックネームは拒否", assertFails(nick("公式アカウント")));
await t("Adminを含むニックネームは拒否（大文字でも）", assertFails(nick("ADMIN太郎")));
await t("見えない文字入りのニックネームは拒否", assertFails(nick("アリ\u200Bス")));
await t("文字の向きを変える文字は拒否", assertFails(nick("abc\u202Edef")));
await t("電話番号入りのニックネームは拒否", assertFails(nick("09012345678")));
await t("ふつうのニックネームはOK", assertSucceeds(nick("エリン")));
const erinReport = (over = {}) => {
  const b = writeBatch(erin);
  b.set(doc(erin, "rateLimits/erin"), { lastReport: serverTimestamp() }, { merge: true });
  b.set(doc(collection(erin, "reports")), report({ uid: "erin", nickname: "エリン", ...over }));
  return b.commit();
};
await t("メモに電話番号は拒否", assertFails(erinReport({ note: "店員 080-1234-5678" })));
await t("メモにメールアドレスは拒否", assertFails(erinReport({ note: "連絡は abc@example.com" })));
await t("商品名に見えない文字は拒否", assertFails(erinReport({ itemName: "最強\u200Dの戦士" })));
await t("メモの改行はOK・日付もOK", assertSucceeds(erinReport({ note: "レジ横\n2026-11-28 入荷" })));
await t("ないお店の「これから行く」は拒否", assertFails((async () => {
  const b = writeBatch(erin);
  const id = `nai_${slot}`;
  b.set(doc(erin, "goings", id), { storeId: "nai", slot, n: 1 });
  b.set(doc(erin, "goings", id, "marks", "erin"), { createdAt: serverTimestamp() });
  return b.commit();
})()));

// ---- 抽選・予約 ----
const DAY = 864e5;
const lot = (over = {}) => ({ storeId: "s1", kind: "lottery", title: "最強の戦士 抽選", how: "レジで応募", start: new Date(), end: new Date(Date.now() + 3 * DAY), uid: "erin", nickname: "エリン", flags: 0, createdAt: serverTimestamp(), ...over });
const postLot = (data) => { const b = writeBatch(erin); b.set(doc(erin, "rateLimits/erin"), { lastLottery: serverTimestamp() }, { merge: true }); b.set(doc(collection(erin, "lotteries")), data); return b.commit(); };
await t("連投制限なしの抽選登録は拒否", assertFails(setDoc(doc(erin, "lotteries/x"), lot())));
await t("終わった抽選は登録できない", assertFails(postLot(lot({ end: new Date(Date.now() - DAY) }))));
await t("4か月先の締切は拒否", assertFails(postLot(lot({ end: new Date(Date.now() + 120 * DAY) }))));
await t("抽選の説明に電話番号は拒否", assertFails(postLot(lot({ how: "電話 03-1234-5678" }))));
await t("他人の名前の抽選登録は拒否", assertFails(postLot(lot({ nickname: "ボブ" }))));
await t("決まっていない種類は拒否", assertFails(postLot(lot({ kind: "sale" }))));
await t("正しい抽選登録はOK", assertSucceeds(postLot(lot())));
await t("1分以内の抽選の連続登録は拒否", assertFails(postLot(lot())));
await new Promise((r) => setTimeout(r, 61000));
await t("大会・イベントも登録できる", assertSucceeds(postLot(lot({ kind: "event", title: "フラッグシップバトル" }))));
await new Promise((r) => setTimeout(r, 61000));
await t("再販の告知は31日より先は拒否", assertFails(postLot(lot({ kind: "restock", title: "最強の戦士 再販", end: new Date(Date.now() + 40 * DAY) }))));
await t("再販の告知は登録できる", assertSucceeds(postLot(lot({ kind: "restock", title: "最強の戦士 再販", end: new Date(Date.now() + 2 * DAY) }))));
await t("抽選は未ログインでは見られない", assertFails(getDocs(collection(guest, "lotteries"))));
await t("抽選は会員なら見られる", assertSucceeds(getDocs(collection(erin, "lotteries"))));
// ---- 招待 ----
await env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(), "users/old1"), { nickname: "古参", createdAt: new Date(Date.now() - 5 * DAY) });
  await setDoc(doc(c.firestore(), "users/bob"), { nickname: "ボブ", createdAt: new Date() });
});
await t("自分で自分を招待は拒否", assertFails(setDoc(doc(erin, "invites/erin"), { by: "erin", createdAt: serverTimestamp() })));
await t("いない人からの招待は拒否", assertFails(setDoc(doc(erin, "invites/erin"), { by: "nobody", createdAt: serverTimestamp() })));
await t("他人の招待記録は作れない", assertFails(setDoc(doc(erin, "invites/bob"), { by: "erin", createdAt: serverTimestamp() })));
await t("古いアカウントは招待を受けられない", assertFails(setDoc(doc(verified("old1"), "invites/old1"), { by: "bob", createdAt: serverTimestamp() })));
await t("新しい人は招待を1回受けられる", assertSucceeds(setDoc(doc(erin, "invites/erin"), { by: "bob", createdAt: serverTimestamp() })));
await t("招待を2回目に書きかえは拒否", assertFails(setDoc(doc(erin, "invites/erin"), { by: "old1", createdAt: serverTimestamp() })));
// ---- 通知の宛先 ----
await t("暗号化した通知の宛先は保存できる", assertSucceeds(setDoc(doc(erin, "pushSubs/erin"), { box: "v1.abc.def.ghi", updatedAt: serverTimestamp() })));
await t("暗号化していない宛先は拒否", assertFails(setDoc(doc(erin, "pushSubs/erin"), { box: '{"endpoint":"https://x"}', updatedAt: serverTimestamp() })));
await t("他人の通知の宛先は書けない", assertFails(setDoc(doc(erin, "pushSubs/bob"), { box: "v1.a.b.c", updatedAt: serverTimestamp() })));
await t("他人の通知の宛先は消せない", assertFails(deleteDoc(doc(bob, "pushSubs/erin"))));
await t("自分の通知の宛先は消せる", assertSucceeds(deleteDoc(doc(erin, "pushSubs/erin"))));
// ---- 残りの数・行列・売り方（抱き合わせ） ----
await new Promise((r) => setTimeout(r, 6000));
await t("決まっていない残りの数は拒否", assertFails(erinReport({ qty: "100" })));
await t("決まっていない行列のようすは拒否", assertFails(erinReport({ crowd: "big" })));
await t("残りの数・行列・抱き合わせ付きの報告はOK", assertSucceeds(erinReport({ qty: "6-10", crowd: "long", saleType: "bundle" })));
// ---- 抽選の結果 ----
await env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(), "lotteries/L1"), { storeId: "s1", kind: "lottery", title: "抽選", how: "", start: new Date(Date.now() - DAY), end: new Date(Date.now() + DAY), uid: "bob", nickname: "ボブ", flags: 0, createdAt: new Date() });
  await setDoc(doc(c.firestore(), "lotteries/E1"), { storeId: "s1", kind: "event", title: "大会", how: "", start: new Date(Date.now() - DAY), end: new Date(Date.now() + DAY), uid: "bob", nickname: "ボブ", flags: 0, createdAt: new Date() });
});
const result = (db, uid, id, win, n = 1) => { const b = writeBatch(db); b.set(doc(db, "lotteries", id, "results", uid), { win, createdAt: serverTimestamp() }); b.update(doc(db, "lotteries", id), { [win ? "win" : "lose"]: n }); return b.commit(); };
await t("抽選の当選を報告できる", assertSucceeds(result(erin, "erin", "L1", true)));
await t("抽選の結果は1人1回まで", assertFails(result(erin, "erin", "L1", false)));
await t("+2の水増しは拒否", assertFails(result(bob, "bob", "L1", false, 2)));
await t("大会には結果を付けられない", assertFails(result(bob, "bob", "E1", true)));
// ---- 当たり報告 ----
const pull = (over = {}) => { const b = writeBatch(erin); b.set(doc(erin, "rateLimits/erin"), { lastPull: serverTimestamp() }, { merge: true }); b.set(doc(collection(erin, "pulls")), { storeId: "s1", card: "ルフィ", rarity: "manga", uid: "erin", nickname: "エリン", flags: 0, createdAt: serverTimestamp(), ...over }); return b.commit(); };
await t("決まっていないレア度は拒否", assertFails(pull({ rarity: "ur" })));
await t("当たり報告にURLは拒否", assertFails(pull({ card: "https://x.com" })));
await t("当たり報告はOK", assertSucceeds(pull()));
await t("30秒以内の当たり報告の連続は拒否", assertFails(pull()));
// ---- Q&A ----
const ask = (db, uid, nick, id, parent = "", over = {}) => { const b = writeBatch(db); b.set(doc(db, "rateLimits", uid), { lastQa: serverTimestamp() }, { merge: true }); b.set(doc(db, "qa", id), { storeId: "s1", parent, text: "明日は入荷しますか？", uid, nickname: nick, flags: 0, createdAt: serverTimestamp(), ...over }); return b.commit(); };
await t("質問できる", assertSucceeds(ask(erin, "erin", "エリン", "Q1")));
await t("質問に答えられる", assertSucceeds(ask(bob, "bob", "ボブ", "A1", "Q1", { text: "たぶん水曜です" })));
await new Promise((r) => setTimeout(r, 31000));
await t("答えへの答えは拒否", assertFails(ask(erin, "erin", "エリン", "A2", "A1")));
await t("ないお店への質問は拒否", assertFails(ask(erin, "erin", "エリン", "Q2", "", { storeId: "nai" })));
await t("Q&Aに電話番号は拒否", assertFails(ask(erin, "erin", "エリン", "Q3", "", { text: "090-1234-5678に電話して" })));
// ---- インスタでシェアのボーナス ----
await t("シェアの記録を1回作れる", assertSucceeds(setDoc(doc(bob, "shares/bob"), { createdAt: serverTimestamp() })));
await t("シェアの記録は作り直せない", assertFails(setDoc(doc(bob, "shares/bob"), { createdAt: serverTimestamp() })));
await t("シェアの記録は消せない", assertFails(deleteDoc(doc(bob, "shares/bob"))));
await t("他人のシェア記録は作れない", assertFails(setDoc(doc(bob, "shares/erin"), { createdAt: serverTimestamp() })));
await t("シェアの時刻をごまかせない", assertFails(setDoc(doc(erin, "shares/erin"), { createdAt: new Date(Date.now() - 3 * 864e5) })));
await t("シェア記録によけいな項目は不可", assertFails(setDoc(doc(erin, "shares/erin"), { createdAt: serverTimestamp(), pt: 999 })));
await t("メール未確認はシェア記録を作れない", assertFails(setDoc(doc(unverified, "shares/u9"), { createdAt: serverTimestamp() })));
// ---- 改善点・ご意見 ----
const fb = (db, uid, nick, over = {}) => { const b = writeBatch(db); b.set(doc(db, "rateLimits", uid), { lastFeedback: serverTimestamp() }, { merge: true }); b.set(doc(collection(db, "feedback")), { uid, nickname: nick, text: "検索をわかりやすくしてほしい", createdAt: serverTimestamp(), ...over }); return b.commit(); };
await t("改善点を送れる", assertSucceeds(fb(bob, "bob", "ボブ")));
await t("改善点の連続送信は拒否", assertFails(fb(bob, "bob", "ボブ")));
await t("改善点は運営者以外読めない", assertFails(getDocs(collection(bob, "feedback"))));
await t("改善点にURLは拒否", assertFails(fb(erin, "erin", "エリン", { text: "https://spam.example" })));
await t("想定外の場所は読めない", assertFails(getDoc(doc(guest, "admin/secret"))));

// ---- フォロー ----
await env.withSecurityRulesDisabled(async (c) => {
  // 前のテストでアリスは退会しているので、フォローされる側（アリス）を作り直しておく
  await setDoc(doc(c.firestore(), "users/bob"), { nickname: "ボブ", createdAt: new Date() });
  await setDoc(doc(c.firestore(), "users/alice"), { nickname: "アリス", createdAt: new Date() });
});
const follow = (db, id, over = {}) => setDoc(doc(db, `follows/${id}`), { follower: "bob", followee: "alice", followerNickname: "ボブ", followeeNickname: "アリス", createdAt: serverTimestamp(), ...over });
await t("フォローできる", assertSucceeds(follow(bob, "bob_alice")));
await t("フォローのIDがちがうと拒否", assertFails(follow(bob, "xxx")));
await t("自分自身はフォローできない", assertFails(follow(alice, "alice_alice", { follower: "alice", followee: "alice" })));
await t("いないユーザーはフォローできない", assertFails(follow(bob, "bob_nobody", { followee: "nobody" })));
await t("ほかの人のフォローは消せない", assertFails(deleteDoc(doc(alice, "follows/bob_alice"))));
await t("自分のフォローは消せる", assertSucceeds(deleteDoc(doc(bob, "follows/bob_alice"))));
await t("フォロー一覧は未ログインでは見られない", assertFails(getDocs(collection(guest, "follows"))));
await t("フォロー一覧は会員なら見られる", assertSucceeds(getDocs(collection(bob, "follows"))));
// ---- レビュー（写真つき） ----
const review = (db, id, over = {}, photos = {}) => {
  const b = writeBatch(db);
  b.set(doc(db, "rateLimits", "bob"), { lastReview: serverTimestamp() }, { merge: true });
  const data = { storeId: "s1", uid: "bob", nickname: "ボブ", text: "棚に並んでいました", photoCount: 0, flags: 0, createdAt: serverTimestamp(), ratingOverall: 5, ratingEase: 4, ...over };
  for (const k of Object.keys(data)) if (data[k] === undefined) delete data[k]; // undefinedはクライアントが例外を投げるため、項目なしとして送る
  b.set(doc(db, "reviews", id), data);
  for (const [n, d] of Object.entries(photos)) b.set(doc(db, "reviews", id, "images", n), { data: d });
  return b.commit();
};
const JPG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
await t("URL入りのレビューは拒否", assertFails(review(bob, "bob_s1", { text: "https://spam" })));
await t("総合評価なしのレビューは拒否", assertFails(review(bob, "bob_s1", { ratingOverall: undefined })));
await t("評価が6のレビューは拒否", assertFails(review(bob, "bob_s1", { ratingOverall: 6 })));
await t("IDがuid_storeIdでないレビューは拒否（重複防止）", assertFails(review(bob, "R0")));
await t("写真を3枚つけるレビューは拒否", assertFails(review(bob, "bob_s1", { photoCount: 3 })));
await t("写真の名前が0・1以外は拒否", assertFails(review(bob, "bob_s1", { photoCount: 1 }, { 5: JPG })));
await t("PNGの写真は拒否", assertFails(review(bob, "bob_s1", { photoCount: 1 }, { 0: "data:image/png;base64,AAAA" })));
await t("評価・写真つきレビューはOK", assertSucceeds(review(bob, "bob_s1", { photoCount: 2 }, { 0: JPG, 1: JPG })));
await t("同じ店舗への2件目のレビューは拒否（重複防止）", assertFails(review(bob, "bob_s1")));
await t("自分のレビューは編集できる", assertSucceeds(updateDoc(doc(bob, "reviews/bob_s1"), { text: "編集しました", ratingOverall: 4, updatedAt: serverTimestamp() })));
await t("編集で通報数は変えられない", assertFails(updateDoc(doc(bob, "reviews/bob_s1"), { flags: 99, updatedAt: serverTimestamp() })));
await t("他人のレビューは編集できない", assertFails(updateDoc(doc(alice, "reviews/bob_s1"), { text: "乗っ取り", ratingOverall: 1, updatedAt: serverTimestamp() })));
await t("ほかの人は写真を消せない", assertFails(deleteDoc(doc(alice, "reviews/bob_s1/images/0"))));
await t("レビュー写真は未ログインでは見られない", assertFails(getDoc(doc(guest, "reviews/bob_s1/images/0"))));
await t("レビュー写真は会員なら見られる", assertSucceeds(getDoc(doc(alice, "reviews/bob_s1/images/0"))));
// ---- お気に入り・公式抽選・通知宛先の読み取り ----
await t("自分のお気に入りは保存できる", assertSucceeds(setDoc(doc(bob, "users/bob/favorites/s1"), { createdAt: serverTimestamp() })));
await t("他人のお気に入りは読めない", assertFails(getDoc(doc(alice, "users/bob/favorites/s1"))));
await t("他人のお気に入りは書けない", assertFails(setDoc(doc(alice, "users/bob/favorites/s2"), { createdAt: serverTimestamp() })));
await env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(), "officialLotteries/o1"), { name: "公式抽選", end: new Date(Date.now() + DAY), url: "https://example.com/" });
  await setDoc(doc(c.firestore(), "pushSubs/bob"), { box: "v1.a.b.c", updatedAt: new Date() });
});
await t("公式抽選は未ログインでは見られない", assertFails(getDoc(doc(guest, "officialLotteries/o1"))));
await t("公式抽選は会員なら見られる", assertSucceeds(getDoc(doc(bob, "officialLotteries/o1"))));
await t("公式抽選はアプリから書けない", assertFails(setDoc(doc(boss, "officialLotteries/o2"), { name: "x", end: new Date(), url: "https://example.com/" })));
await t("他人の通知宛先は読めない", assertFails(getDoc(doc(alice, "pushSubs/bob"))));
await t("自分の通知宛先は読める", assertSucceeds(getDoc(doc(bob, "pushSubs/bob"))));

for (const r of results) console.log(r.join(" "));
await env.cleanup();
process.exit(results.some((r) => r[0] === "NG ") ? 1 : 0);

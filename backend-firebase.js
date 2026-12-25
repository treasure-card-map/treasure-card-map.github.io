// 本番用：Firebase（ログイン＋データベース）につなぐ部分
// 守りの本体は firestore.rules。ここはその決まりに合わせてデータを送るだけ。
const V = "10.12.2";
// 1人1回だけ押せるボタン：[報告の数の項目, 押した印を置く場所]
const VOTE = { like: ["likes", "likes"], flag: ["flags", "flags"], still: ["still", "stills"], gone: ["gone", "gones"] };
const base = `https://www.gstatic.com/firebasejs/${V}`;

export async function createFirebaseBackend(config, appCheckSiteKey) {
  const { initializeApp } = await import(`${base}/firebase-app.js`);
  const A = await import(`${base}/firebase-auth.js`);
  const F = await import(`${base}/firebase-firestore.js`);

  const app = initializeApp(config);
  if (appCheckSiteKey) {
    const { initializeAppCheck, ReCaptchaV3Provider } = await import(`${base}/firebase-app-check.js`);
    initializeAppCheck(app, { provider: new ReCaptchaV3Provider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  }
  const auth = A.getAuth(app);
  // Analytics: measurementId が設定されたときだけ有効化（未設定でもアプリは止めない）
  let analyticsLog = null;
  if (config.measurementId) {
    try {
      const AN = await import(`${base}/firebase-analytics.js`);
      if (await AN.isSupported().catch(() => false)) {
        const an = AN.getAnalytics(app);
        analyticsLog = (name, params) => { try { AN.logEvent(an, name, params || {}); } catch { /* 計測失敗で止めない */ } };
      }
    } catch { /* 計測は任意 */ }
  }
  auth.languageCode = "ja";
  const db = F.getFirestore(app);
  let profile = null;

  async function loadProfile(u) {
    if (!u) return null;
    const snap = await F.getDoc(F.doc(db, "users", u.uid));
    return snap.exists() ? snap.data() : null;
  }
  function toUser(u) {
    if (!u) return null;
    return { uid: u.uid, email: u.email, emailVerified: u.emailVerified, nickname: profile?.nickname || "" };
  }
  const ts = (t) => (t && t.toMillis ? t.toMillis() : Date.now());

  return {
    isDemo: false,
    logEvent(name, params) { if (analyticsLog) analyticsLog(name, params); },
    // 重要操作の再認証（パスワード方式は入力、Google方式はポップアップ）
    async reauthenticate(password) {
      const u = auth.currentUser;
      if (!u) throw { code: "auth/no-current-user" };
      const providers = (u.providerData || []).map((x) => x.providerId);
      if (providers.includes("google.com")) {
        await A.reauthenticateWithPopup(u, new A.GoogleAuthProvider());
      } else {
        if (!password) throw { code: "auth/password-required" };
        await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(u.email, password));
      }
      await u.getIdToken(true);
    },
    authProviders() { return (auth.currentUser?.providerData || []).map((x) => x.providerId); },
    onAuth(cb) {
      A.onAuthStateChanged(auth, async (u) => {
        profile = u ? await loadProfile(u).catch(() => null) : null;
        cb(toUser(u));
      });
    },
    async refreshUser() {
      if (!auth.currentUser) return null;
      await A.reload(auth.currentUser);
      await auth.currentUser.getIdToken(true); // メール確認済みを反映
      profile = await loadProfile(auth.currentUser);
      return toUser(auth.currentUser);
    },
    async signInGoogle() {
      await A.signInWithPopup(auth, new A.GoogleAuthProvider());
    },
    async signUpEmail(email, pw) {
      const c = await A.createUserWithEmailAndPassword(auth, email, pw);
      await A.sendEmailVerification(c.user);
    },
    async signInEmail(email, pw) {
      await A.signInWithEmailAndPassword(auth, email, pw);
    },
    async resetPassword(email) {
      await A.sendPasswordResetEmail(auth, email);
    },
    async resendVerification() {
      if (auth.currentUser) await A.sendEmailVerification(auth.currentUser);
    },
    async signOut() {
      await A.signOut(auth);
    },
    // 任意項目が未入力（登録のとき入力画面がなかった人）かどうか
    needsExtra() { return !!profile?.nickname && !("prefecture" in profile); },
    async setProfileExtra(extra) {
      await F.updateDoc(F.doc(db, "users", auth.currentUser.uid), extra);
      profile = { ...(profile || {}), ...extra };
    },
    async setNickname(nickname, extra = {}) {
      const ref = F.doc(db, "users", auth.currentUser.uid);
      if (profile) await F.updateDoc(ref, { nickname, ...extra });
      else await F.setDoc(ref, { nickname, createdAt: F.serverTimestamp(), ...extra });
      profile = { ...(profile || {}), nickname, ...extra };
    },
    async listStores() {
      const snap = await F.getDocs(F.query(F.collection(db, "stores"), F.limit(5000)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async listRecentReports(days) {
      const since = F.Timestamp.fromMillis(Date.now() - days * 864e5);
      const q = F.query(F.collection(db, "reports"), F.where("createdAt", ">=", since), F.orderBy("createdAt", "desc"), F.limit(1500));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) }));
    },
    // BOX実績・シングルカード：決まった種類の報告だけを読む（読む数は最大 max 件）
    async listReportsBy(field, value, max = 1000) {
      const q = F.query(F.collection(db, "reports"), F.where(field, "==", value), F.limit(max));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) }));
    },
    // 連投制限：rateLimits の時刻とセットで書かないとサーバーが拒否する
    async addStore(s) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(F.collection(db, "stores"));
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastStore: F.serverTimestamp() }, { merge: true });
      const pioneer = profile?.nickname;
      b.set(ref, { ...s, ...(pioneer ? { pioneer } : {}), createdBy: uid, createdAt: F.serverTimestamp() });
      try { await b.commit(); } catch (e) {
        // サーバーのルールがまだ古いとき：開拓者の名前なしで登録し直す
        if (!pioneer || e?.code !== "permission-denied") throw e;
        const b2 = F.writeBatch(db);
        b2.set(F.doc(db, "rateLimits", uid), { lastStore: F.serverTimestamp() }, { merge: true });
        b2.set(ref, { ...s, createdBy: uid, createdAt: F.serverTimestamp() });
        await b2.commit();
        return { id: ref.id, ...s, createdBy: uid, createdAt: Date.now() };
      }
      return { id: ref.id, ...s, ...(pioneer ? { pioneer } : {}), createdBy: uid, createdAt: Date.now() };
    },
    // 決まったIDのお店：なければ作る、あればそのまま使う
    async ensureStore(id, st) {
      const ref = F.doc(db, "stores", id);
      const snap = await F.getDoc(ref);
      if (snap.exists()) return { id, ...snap.data() };
      const uid = auth.currentUser.uid;
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastStore: F.serverTimestamp() }, { merge: true });
      const pioneer = profile?.nickname;
      b.set(ref, { ...st, ...(pioneer ? { pioneer } : {}), createdBy: uid, createdAt: F.serverTimestamp() });
      try { await b.commit(); } catch (e) {
        if (!pioneer || e?.code !== "permission-denied") throw e;
        const b2 = F.writeBatch(db);
        b2.set(F.doc(db, "rateLimits", uid), { lastStore: F.serverTimestamp() }, { merge: true });
        b2.set(ref, { ...st, createdBy: uid, createdAt: F.serverTimestamp() });
        await b2.commit();
        return { id, ...st, createdBy: uid, createdAt: Date.now() };
      }
      return { id, ...st, ...(pioneer ? { pioneer } : {}), createdBy: uid, createdAt: Date.now() };
    },
    async addReport(r) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(F.collection(db, "reports"));
      // タイトル区分は商品名の印から決める（ポケモン=pk_、ナルト=nr_、それ以外=ワンピース）
      const p = String(r.product || "");
      const gameType = p.startsWith("pk_") ? "pokemon" : p.startsWith("nr_") ? "naruto" : "onepiece";
      const data = { ...r, gameType, uid, nickname: profile.nickname, likes: 0, flags: 0, createdAt: F.serverTimestamp() };
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastReport: F.serverTimestamp() }, { merge: true });
      b.set(ref, data);
      await b.commit();
      return { id: ref.id, ...data, createdAt: Date.now() };
    },
    async deleteReport(id) {
      await F.deleteDoc(F.doc(db, "reports", id));
    },
    // 👍と通報：1人1回。サブコレクションに自分の印を残し、数を+1するのを同時に行う
    async vote(id, kind) {
      const uid = auth.currentUser.uid;
      const rRef = F.doc(db, "reports", id);
      const [field, sub] = VOTE[kind];
      const mark = F.doc(db, "reports", id, sub, uid);
      await F.runTransaction(db, async (tx) => {
        const [r, m] = [await tx.get(rRef), await tx.get(mark)];
        if (!r.exists()) throw new Error("not-found");
        if (m.exists()) throw new Error("already");
        tx.set(mark, { createdAt: F.serverTimestamp() });
        tx.update(rRef, { [field]: (r.data()[field] || 0) + 1 });
      });
    },
    // ----- 写真：一覧用の小さい写真(photos)と、大きい写真(photoData)を分けて保存 -----
    async listPhotos(storeId) {
      const snap = await F.getDocs(F.query(F.collection(db, "photos"), F.where("storeId", "==", storeId), F.limit(30)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) }));
    },
    async addPhoto(meta, full) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(F.collection(db, "photos"));
      const data = { ...meta, uid, nickname: profile.nickname, flags: 0, createdAt: F.serverTimestamp() };
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastPhoto: F.serverTimestamp() }, { merge: true });
      b.set(ref, data);
      b.set(F.doc(db, "photoData", ref.id), { uid, data: full });
      await b.commit();
      return { id: ref.id, ...data, createdAt: Date.now() };
    },
    async getPhotoData(id) {
      const snap = await F.getDoc(F.doc(db, "photoData", id));
      return snap.exists() ? snap.data().data : null;
    },
    async deletePhoto(id) {
      const b = F.writeBatch(db);
      b.delete(F.doc(db, "photoData", id));
      b.delete(F.doc(db, "photos", id));
      await b.commit();
    },
    async flagPhoto(id) {
      const uid = auth.currentUser.uid;
      const pRef = F.doc(db, "photos", id);
      const mark = F.doc(db, "photos", id, "flags", uid);
      await F.runTransaction(db, async (tx) => {
        const [p, m] = [await tx.get(pRef), await tx.get(mark)];
        if (!p.exists()) throw new Error("not-found");
        if (m.exists()) throw new Error("already");
        tx.set(mark, { createdAt: F.serverTimestamp() });
        tx.update(pRef, { flags: (p.data().flags || 0) + 1 });
      });
    },
    async myVotes(ids, kind) {
      const uid = auth.currentUser?.uid;
      if (!uid) return new Set();
      const sub = VOTE[kind][1];
      const res = await Promise.all(ids.map((id) => F.getDoc(F.doc(db, "reports", id, sub, uid)).then((s) => (s.exists() ? id : null)).catch(() => null)));
      return new Set(res.filter(Boolean));
    },
    // アカウント削除：自分の報告・写真・ニックネームを消してから、ログイン情報を消す
    async deleteAccount() {
      const u = auth.currentUser;
      const last = Date.parse(u?.metadata?.lastSignInTime || 0);
      if (!u || Date.now() - last > 5 * 60 * 1000) throw { code: "auth/requires-recent-login" };
      for (const col of ["photos", "reports", "lotteries", "pulls", "qa", "userLotteries"]) {
        const snap = await F.getDocs(F.query(F.collection(db, col), F.where("uid", "==", u.uid)));
        for (const d of snap.docs) {
          if (col === "photos") await this.deletePhoto(d.id); else await F.deleteDoc(d.ref);
        }
      }
      // 自分の口コミ（写真含む）とお気に入り・公開プロフィールも消す
      const revs = await F.getDocs(F.query(F.collection(db, "reviews"), F.where("uid", "==", u.uid))).catch(() => ({ docs: [] }));
      for (const d of revs.docs) await this.deleteReview(d.id).catch(() => {});
      const favs = await F.getDocs(F.collection(db, "users", u.uid, "favorites")).catch(() => ({ docs: [] }));
      for (const d of favs.docs) await F.deleteDoc(d.ref).catch(() => {});
      await F.deleteDoc(F.doc(db, "publicProfiles", u.uid)).catch(() => {});
      await F.deleteDoc(F.doc(db, "pushSubs", u.uid)).catch(() => {});
      await F.deleteDoc(F.doc(db, "users", u.uid));
      profile = null;
      await A.deleteUser(u);
    },
    // ---- 抽選・予約 ----
    async listLotteries() {
      // 終わってから30日以内のものも読む（抽選の結果を報告できるように）
      const q = F.query(F.collection(db, "lotteries"), F.where("end", ">=", F.Timestamp.fromMillis(Date.now() - 30 * 864e5)), F.orderBy("end", "asc"), F.limit(400));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => { const x = d.data(); return { id: d.id, ...x, start: ts(x.start), end: ts(x.end), createdAt: ts(x.createdAt) }; });
    },
    async addLottery(x) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(F.collection(db, "lotteries"));
      const gameType = x.gameType || "onepiece";
      const data = { storeId: x.storeId, kind: x.kind, title: x.title, how: x.how, start: F.Timestamp.fromMillis(x.start), end: F.Timestamp.fromMillis(x.end), uid, nickname: profile.nickname, flags: 0, createdAt: F.serverTimestamp(), gameType };
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastLottery: F.serverTimestamp() }, { merge: true });
      b.set(ref, data);
      await b.commit();
      return { id: ref.id, ...x, uid, nickname: profile.nickname, flags: 0, createdAt: Date.now() };
    },
    async listUserLotteries() {
      const q = F.query(F.collection(db, "userLotteries"), F.where("end", ">=", F.Timestamp.fromMillis(Date.now() - 864e5)), F.orderBy("end", "asc"), F.limit(300));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => { const x = d.data(); return { id: d.id, ...x, end: ts(x.end) }; });
    },
    async addUserLottery(x) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(F.collection(db, "userLotteries"));
      await F.setDoc(ref, { title: x.title, end: F.Timestamp.fromMillis(x.end), url: x.url, uid, createdAt: F.serverTimestamp(), gameType: x.gameType || "onepiece" });
    },
    async listOfficialLotteries() {
      const q = F.query(F.collection(db, "officialLotteries"), F.where("end", ">=", F.Timestamp.fromMillis(Date.now() - 864e5)), F.orderBy("end", "asc"), F.limit(300));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => { const x = d.data(); return { id: d.id, name: x.name || x.title || "", url: x.url || "", end: ts(x.end) }; });
    },
    // お気に入り（クラウド同期）
    async listFavorites() {
      const snap = await F.getDocs(F.collection(db, "users", auth.currentUser.uid, "favorites"));
      return snap.docs.map((d) => d.id);
    },
    async addFavorite(storeId) {
      await F.setDoc(F.doc(db, "users", auth.currentUser.uid, "favorites", storeId), { createdAt: F.serverTimestamp() });
    },
    async removeFavorite(storeId) {
      await F.deleteDoc(F.doc(db, "users", auth.currentUser.uid, "favorites", storeId));
    },
    // 運営者の管理画面用：直近7日に登録されたみんなの抽選投稿（新しい順）
    async listRecentUserLotteries(days = 7) {
      const q = F.query(F.collection(db, "userLotteries"), F.where("createdAt", ">=", new Date(Date.now() - days * 864e5)), F.orderBy("createdAt", "desc"), F.limit(200));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => { const x = d.data(); return { id: d.id, ...x, end: ts(x.end), createdAt: ts(x.createdAt) }; });
    },
    // 運営者の管理画面用：新しく登録した人の一覧（ニックネームと登録日だけ。メールなどは出さない）
    async listRecentUsers(limit = 50) {
      const snap = await F.getDocs(F.query(F.collection(db, "users"), F.orderBy("createdAt", "desc"), F.limit(limit)));
      return snap.docs.map((d) => { const x = d.data(); return { uid: d.id, nickname: x.nickname || "", createdAt: ts(x.createdAt), gender: x.gender || "", ageGroup: x.ageGroup || "", prefecture: x.prefecture || "" }; });
    },
    async getMyProfile() {
      const snap = await F.getDoc(F.doc(db, "publicProfiles", auth.currentUser.uid));
      return snap.exists() ? { icon: "", bio: "", character: "", ...snap.data() } : { icon: "", bio: "", character: "" };
    },
    async saveMyProfile({ icon, bio, character }) {
      const uid = auth.currentUser.uid;
      await F.setDoc(F.doc(db, "publicProfiles", uid), { icon, bio, character: character || "", nickname: profile.nickname, updatedAt: F.serverTimestamp() });
    },
    async getUserNickname(uid) {
      const snap = await F.getDoc(F.doc(db, "users", uid));
      return snap.exists() ? (snap.data().nickname || "") : "";
    },
    async deleteUserLottery(id) { await F.deleteDoc(F.doc(db, "userLotteries", id)); },
    async deleteLottery(id) { await F.deleteDoc(F.doc(db, "lotteries", id)); },
    async flagLottery(id) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(db, "lotteries", id);
      const mark = F.doc(db, "lotteries", id, "flags", uid);
      await F.runTransaction(db, async (tx) => {
        const [p, m] = [await tx.get(ref), await tx.get(mark)];
        if (!p.exists()) throw new Error("not-found");
        if (m.exists()) throw new Error("already");
        tx.set(mark, { createdAt: F.serverTimestamp() });
        tx.update(ref, { flags: (p.data().flags || 0) + 1 });
      });
    },
    // 今日の写真があるか（ミッション用）
    async myPhotoToday(since) {
      const q = F.query(F.collection(db, "photos"), F.where("uid", "==", auth.currentUser.uid), F.limit(50));
      const snap = await F.getDocs(q);
      return snap.docs.some((d) => ts(d.data().createdAt) >= since);
    },
    // ---- 通知の宛先（端末で暗号化ずみ） ----
    async savePush(box) {
      await F.setDoc(F.doc(db, "pushSubs", auth.currentUser.uid), { box, updatedAt: F.serverTimestamp() });
    },
    async deletePush() { await F.deleteDoc(F.doc(db, "pushSubs", auth.currentUser.uid)); },
    // ---- 招待：はじめてニックネームを作った直後に1回だけ記録（失敗しても気にしない） ----
    async claimInvite(by) {
      const uid = auth.currentUser?.uid;
      if (!uid || !by || by === uid) return;
      await F.setDoc(F.doc(db, "invites", uid), { by, createdAt: F.serverTimestamp() });
    },
    async myInviteCount() { return this.inviteCountOf(auth.currentUser.uid); },
    async inviteCountOf(uid) {
      const agg = await F.getAggregateFromServer(F.query(F.collection(db, "invites"), F.where("by", "==", uid)), { n: F.count() });
      return agg.data().n || 0;
    },
    // ---- 抽選の結果（当選・はずれ）1人1回 ----
    async lotteryResult(id, win) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(db, "lotteries", id);
      const mark = F.doc(db, "lotteries", id, "results", uid);
      const field = win ? "win" : "lose";
      await F.runTransaction(db, async (tx) => {
        const [p, m] = [await tx.get(ref), await tx.get(mark)];
        if (!p.exists()) throw new Error("not-found");
        if (m.exists()) throw new Error("already");
        tx.set(mark, { win, createdAt: F.serverTimestamp() });
        tx.update(ref, { [field]: (p.data()[field] || 0) + 1 });
      });
    },
    // 通報（当たり報告・Q&A共通）：1人1回
    async flagDoc(col, id) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(db, col, id);
      const mark = F.doc(db, col, id, "flags", uid);
      await F.runTransaction(db, async (tx) => {
        const [p, m] = [await tx.get(ref), await tx.get(mark)];
        if (!p.exists()) throw new Error("not-found");
        if (m.exists()) throw new Error("already");
        tx.set(mark, { createdAt: F.serverTimestamp() });
        tx.update(ref, { flags: (p.data().flags || 0) + 1 });
      });
    },
    async deleteDocOf(col, id) { await F.deleteDoc(F.doc(db, col, id)); },
    // ---- 当たり報告 ----
    async listPulls(storeId = null) {
      const q = storeId
        ? F.query(F.collection(db, "pulls"), F.where("storeId", "==", storeId), F.limit(50))
        : F.query(F.collection(db, "pulls"), F.orderBy("createdAt", "desc"), F.limit(60));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) })).sort((a, b) => b.createdAt - a.createdAt);
    },
    async addPull(x) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(F.collection(db, "pulls"));
      const data = { storeId: x.storeId, card: x.card, rarity: x.rarity, uid, nickname: profile.nickname, flags: 0, createdAt: F.serverTimestamp() };
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastPull: F.serverTimestamp() }, { merge: true });
      b.set(ref, data);
      await b.commit();
      return { id: ref.id, ...data, createdAt: Date.now() };
    },
    // ---- お店のQ&A ----
    async listQa(storeId) {
      const snap = await F.getDocs(F.query(F.collection(db, "qa"), F.where("storeId", "==", storeId), F.limit(150)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) })).sort((a, b) => a.createdAt - b.createdAt);
    },
    async addQa(x) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(F.collection(db, "qa"));
      const data = { storeId: x.storeId, parent: x.parent || "", text: x.text, uid, nickname: profile.nickname, flags: 0, createdAt: F.serverTimestamp() };
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastQa: F.serverTimestamp() }, { merge: true });
      b.set(ref, data);
      await b.commit();
      return { id: ref.id, ...data, createdAt: Date.now() };
    },
    // ---- 自分の報告（履歴・地図の印） ----
    async myReports() {
      const snap = await F.getDocs(F.query(F.collection(db, "reports"), F.where("uid", "==", auth.currentUser.uid), F.limit(400)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) })).sort((a, b) => b.createdAt - a.createdAt);
    },
    // インスタでシェアのボーナス：1人1回だけ記録（すでにあれば何もしない）。押した時刻を返す
    async markShare() {
      const ref = F.doc(db, "shares", auth.currentUser.uid);
      const snap = await F.getDoc(ref);
      if (snap.exists()) return ts(snap.data().createdAt);
      await F.setDoc(ref, { createdAt: F.serverTimestamp() });
      return Date.now();
    },
    async myShare() {
      const snap = await F.getDoc(F.doc(db, "shares", auth.currentUser.uid));
      return snap.exists() ? ts(snap.data().createdAt) : 0;
    },
    // 運営への改善点・ご意見（1分に1回まで。rateLimits とセットで書く）
    async sendFeedback(text) {
      const uid = auth.currentUser.uid;
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastFeedback: F.serverTimestamp() }, { merge: true });
      b.set(F.doc(F.collection(db, "feedback")), { uid, nickname: profile.nickname, text, createdAt: F.serverTimestamp() });
      await b.commit();
    },
    async adminFeedback() {
      const snap = await F.getDocs(F.query(F.collection(db, "feedback"), F.orderBy("createdAt", "desc"), F.limit(50)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) }));
    },
    async adminDeleteFeedback(id) { await F.deleteDoc(F.doc(db, "feedback", id)); },
    // ---- 運営者 ----
    async isAdmin() {
      if (!auth.currentUser) return false;
      try { return (await F.getDoc(F.doc(db, "admins", auth.currentUser.uid))).exists(); } catch { return false; }
    },
    async adminFlagged() {
      const [rs, ps] = await Promise.all([
        F.getDocs(F.query(F.collection(db, "reports"), F.where("flags", ">=", 1), F.orderBy("flags", "desc"), F.limit(50))),
        F.getDocs(F.query(F.collection(db, "photos"), F.where("flags", ">=", 1), F.orderBy("flags", "desc"), F.limit(30))),
      ]);
      const map = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) }));
      return { reports: map(rs), photos: map(ps) };
    },
    async adminDeleteStore(id) { await F.deleteDoc(F.doc(db, "stores", id)); },
    // 管理画面：登録者数（ニックネームを決めた人）と、今日（日本時間0時から）の新規登録数。運営者だけが読める
    async adminUserCounts() {
      const now = Date.now();
      const jstDayStart = Math.floor((now + 9 * 3600e3) / 864e5) * 864e5 - 9 * 3600e3;
      const col = F.collection(db, "users");
      const [all, today] = await Promise.all([
        F.getCountFromServer(col),
        F.getCountFromServer(F.query(col, F.where("createdAt", ">=", new Date(jstDayStart)))),
      ]);
      return { total: all.data().count, today: today.data().count };
    },
    // 運営者の確認用：直近N日の日別の新規登録数（日本時間）と、累計の数
    async adminSignupSeries(days = 30) {
      const now = Date.now();
      const jstDayStart = Math.floor((now + 9 * 3600e3) / 864e5) * 864e5 - 9 * 3600e3;
      const since = jstDayStart - (days - 1) * 864e5;
      const col = F.collection(db, "users");
      const [total, before, snap] = await Promise.all([
        F.getCountFromServer(col),
        F.getCountFromServer(F.query(col, F.where("createdAt", "<", new Date(since)))),
        F.getDocs(F.query(col, F.where("createdAt", ">=", new Date(since)), F.limit(5000))),
      ]);
      const byDay = new Map();
      for (const d of snap.docs) {
        const ms = ts(d.data().createdAt);
        if (!ms) continue;
        const key = new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
        byDay.set(key, (byDay.get(key) || 0) + 1);
      }
      let cum = before.data().count;
      const list = [];
      for (let i = 0; i < days; i++) {
        const key = new Date(since + i * 864e5 + 9 * 3600e3).toISOString().slice(0, 10);
        const count = byDay.get(key) || 0;
        cum += count;
        list.push({ date: key, count, cumulative: cum });
      }
      return { total: total.data().count, days: list };
    },
    // 管理画面の数字：直近60日に報告した人の数と、今日（日本時間0時から）の報告件数
    async adminSummary() {
      const now = Date.now();
      const jstDayStart = Math.floor((now + 9 * 3600e3) / 864e5) * 864e5 - 9 * 3600e3;
      const since = new Date(Math.min(now - 60 * 864e5, jstDayStart));
      const snap = await F.getDocs(F.query(F.collection(db, "reports"), F.where("createdAt", ">=", since), F.limit(5000)));
      const uids = new Set();
      let todayReports = 0;
      snap.docs.forEach((d) => {
        const x = d.data();
        const t = ts(x.createdAt);
        if (x.uid && t >= new Date(now - 60 * 864e5)) uids.add(x.uid);
        if (t >= new Date(jstDayStart)) todayReports++;
      });
      return { reporters: uids.size, todayReports };
    },
    // ---- これから行く（2時間ごとの人数） ----
    async goingCount(storeId) {
      const slot = Math.floor(Date.now() / 7200000);
      const snap = await F.getDoc(F.doc(db, "goings", `${storeId}_${slot}`));
      let mine = false;
      if (auth.currentUser) { try { mine = (await F.getDoc(F.doc(db, "goings", `${storeId}_${slot}`, "marks", auth.currentUser.uid))).exists(); } catch { /* なし */ } }
      return { n: snap.exists() ? snap.data().n : 0, mine };
    },
    async goTo(storeId) {
      const uid = auth.currentUser.uid;
      const slot = Math.floor(Date.now() / 7200000);
      const ref = F.doc(db, "goings", `${storeId}_${slot}`), mark = F.doc(db, "goings", `${storeId}_${slot}`, "marks", uid);
      return F.runTransaction(db, async (tx) => {
        const [g, m] = [await tx.get(ref), await tx.get(mark)];
        if (m.exists()) throw new Error("already");
        const n = g.exists() ? g.data().n + 1 : 1;
        if (g.exists()) tx.update(ref, { n }); else tx.set(ref, { storeId, slot, n });
        tx.set(mark, { createdAt: F.serverTimestamp() });
        return n;
      });
    },
    // 自分の報告の日時（バッジの「連続報告」用。最大200件）
    async myReportTimes() {
      const q = F.query(F.collection(db, "reports"), F.where("uid", "==", auth.currentUser.uid), F.limit(200));
      const snap = await F.getDocs(q);
      return snap.docs.map((d) => ts(d.data().createdAt));
    },
    async myStats() {
      const q = F.query(F.collection(db, "reports"), F.where("uid", "==", auth.currentUser.uid));
      const agg = await F.getAggregateFromServer(q, { n: F.count(), likes: F.sum("likes") });
      const d = agg.data();
      return { reports: d.n || 0, likes: d.likes || 0 };
    },
    // ----- レビュー（お店のシングルカードの写真つき。写真は reviews/{id}/images に1枚ずつ） -----
    async listStoreReviews(storeId) {
      const snap = await F.getDocs(F.query(F.collection(db, "reviews"), F.where("storeId", "==", storeId), F.limit(100)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) })).sort((a, b) => b.createdAt - a.createdAt);
    },
    // 履歴：並べ替えは端末の中で行う（複合インデックスを作らなくてよいように）
    async listUserReviews(uid) {
      const snap = await F.getDocs(F.query(F.collection(db, "reviews"), F.where("uid", "==", uid), F.limit(200)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) })).sort((a, b) => b.createdAt - a.createdAt);
    },
    async reviewImages(id) {
      const snap = await F.getDocs(F.collection(db, "reviews", id, "images"));
      return snap.docs.map((d) => d.data().data);
    },
    // レビューと写真は同じ書き込みでまとめて送る（片方だけ残らないように）
    async addReview({ storeId, text, photos, ratings }) {
      const uid = auth.currentUser.uid;
      const ref = F.doc(db, "reviews", `${uid}_${storeId}`); // 1人1店舗1件
      const data = { storeId, uid, nickname: profile.nickname, text, photoCount: photos.length, flags: 0, createdAt: F.serverTimestamp(), ...(ratings || {}) };
      const b = F.writeBatch(db);
      b.set(F.doc(db, "rateLimits", uid), { lastReview: F.serverTimestamp() }, { merge: true });
      b.set(ref, data);
      photos.forEach((p, i) => b.set(F.doc(db, "reviews", ref.id, "images", String(i)), { data: p }));
      await b.commit();
      return { id: ref.id, ...data, createdAt: Date.now() };
    },
    async updateReview(id, { text, ratings }) {
      await F.updateDoc(F.doc(db, "reviews", id), { text, ...(ratings || {}), updatedAt: F.serverTimestamp() });
    },
    async deleteReview(id) {
      const imgs = await F.getDocs(F.collection(db, "reviews", id, "images"));
      const b = F.writeBatch(db);
      imgs.docs.forEach((d) => b.delete(d.ref));
      b.delete(F.doc(db, "reviews", id));
      await b.commit();
    },
    // ----- 公開プロフィール（ほかの人のページ） -----
    async getPublicProfileOf(uid) {
      const snap = await F.getDoc(F.doc(db, "publicProfiles", uid));
      return snap.exists() ? { icon: "", bio: "", character: "", ...snap.data() } : { icon: "", bio: "", character: "" };
    },
    // ----- フォロー（ID は「フォローする人_フォローされる人」） -----
    async follow(followee, followeeNickname) {
      const uid = auth.currentUser.uid;
      await F.setDoc(F.doc(db, "follows", `${uid}_${followee}`), { follower: uid, followee, followerNickname: profile.nickname, followeeNickname: followeeNickname || "名無し", createdAt: F.serverTimestamp() });
    },
    async unfollow(followee) {
      await F.deleteDoc(F.doc(db, "follows", `${auth.currentUser.uid}_${followee}`));
    },
    async isFollowing(uid) {
      const snap = await F.getDoc(F.doc(db, "follows", `${auth.currentUser.uid}_${uid}`));
      return snap.exists();
    },
    async listMyFollows() {
      const snap = await F.getDocs(F.query(F.collection(db, "follows"), F.where("follower", "==", auth.currentUser.uid), F.limit(500)));
      return snap.docs.map((d) => ({ uid: d.data().followee, nickname: d.data().followeeNickname || "名無し" }));
    },
    async listFollowers(uid) {
      const snap = await F.getDocs(F.query(F.collection(db, "follows"), F.where("followee", "==", uid), F.limit(500)));
      return snap.docs.map((d) => ({ uid: d.data().follower, nickname: d.data().followerNickname || "名無し" }));
    },
    // 運営者の確認用：その人がフォローしている人の一覧
    async listFollowingOf(uid) {
      const snap = await F.getDocs(F.query(F.collection(db, "follows"), F.where("follower", "==", uid), F.limit(500)));
      return snap.docs.map((d) => ({ uid: d.data().followee, nickname: d.data().followeeNickname || "名無し" }));
    },
    async followCounts(uid) {
      const [a, b] = await Promise.all([
        F.getCountFromServer(F.query(F.collection(db, "follows"), F.where("followee", "==", uid))),
        F.getCountFromServer(F.query(F.collection(db, "follows"), F.where("follower", "==", uid))),
      ]);
      return { followers: a.data().count, following: b.data().count };
    },
    // ----- 公開の数字（懸賞金の計算用）：報告・もらった👍・開拓した店の数 -----
    async publicStats(uid) {
      const [r, st] = await Promise.all([
        F.getAggregateFromServer(F.query(F.collection(db, "reports"), F.where("uid", "==", uid)), { n: F.count(), likes: F.sum("likes") }),
        F.getAggregateFromServer(F.query(F.collection(db, "stores"), F.where("createdBy", "==", uid)), { n: F.count() }),
      ]);
      const d = r.data();
      return { reports: d.n || 0, likes: d.likes || 0, pioneered: st.data().n || 0 };
    },
  };
}

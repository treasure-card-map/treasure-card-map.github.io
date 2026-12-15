// ============================================================
// Firebase の設定ファイル
// ------------------------------------------------------------
// Firebaseコンソール →「プロジェクトの設定」→「マイアプリ（ウェブ）」に
// 表示される設定をここに貼り付けてください。
//
// ※ apiKey は「秘密のパスワード」ではなく、どのFirebaseに
//    つなぐかを示す“住所”のようなものです（ブラウザには必ず見えます）。
//    守りは次の3つで行います：
//      1. firestore.rules（だれが何を書けるかをサーバー側で決める）
//      2. App Check（ボットや偽アプリをブロック）
//      3. Google Cloud で APIキーに「使えるドメイン」を制限
//
// 空のままだと「デモモード」（データはこの端末の中だけ）で動きます。
// ============================================================
export const firebaseConfig = {
  apiKey: "AIzaSyAL3M36ntRBDPWOebOHzohXBs2EedHXw8g",
  authDomain: "onepiece-card-map.firebaseapp.com",
  projectId: "onepiece-card-map",
  storageBucket: "onepiece-card-map.firebasestorage.app",
  messagingSenderId: "897866636384",
  appId: "1:897866636384:web:a595857a2a955ac3bd7705",
  measurementId: "G-QWMP0J8N5R",
};

// App Check（reCAPTCHA v3）のサイトキー。空なら App Check なしで動きます。
export const appCheckSiteKey = "";

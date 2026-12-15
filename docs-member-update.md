# 会員限定化・抽選移行手順（main反映前チェック）

## 前提
- 有料会員は作らない。無料会員＝メール確認済みユーザー。
- 既存データは削除・初期化しない。公開JSONを外すのはFirestore移行と件数照合の後だけ。

## main反映前に必要なユーザー作業
1. GitHub Secrets に `FIREBASE_SERVICE_ACCOUNT` を登録する（値はチャット・スクリーンショットに出さない）。
2. Firebaseコンソールで Analytics を有効化し、`measurementId` を `firebase-config.js` に追加する（無い間は分析イベントは送信されない）。
3. App Check（reCAPTCHA v3）のサイトキーを登録し、段階的に適用する（コードだけでは有効化できない）。
4. 作業ブランチでランキング・通知・抽選ワークフローを手動実行し、認証付きFirestore読み取りが成功することを確認する。

## 公式抽選の移行（真の会員限定化）
1. `FIREBASE_SERVICE_ACCOUNT=... node scripts/official-lottery.mjs import-json` で `data/today-lottery.json` の全件を Firestore `officialLotteries` へ移す（元JSONは消さない）。
2. 件数・締切・URLを照合する。会員で見えること、未登録でFirestoreを直接読めないことを確認する。
3. 照合後、別コミットで `data/today-lottery.json` と `data/lottery-candidates.json` をリポジトリから外す。
   - 注意：旧JSONはGit履歴に残るため、過去分まで完全非公開にはできない。締切済み情報が中心であり、今後の抽選はFirestoreのみに書く。
4. 3日に1回の定期点検は、JSON編集ではなく `node scripts/official-lottery.mjs upsert-file <path>`（`{items:[{name,end,url}]}`）でFirestoreへ書く。
5. 収集候補は Firestore `officialLotteryCandidates/current`、期限切れ削除は `officialLotteries` の prune ワークフローを使う。

## 既存公開生成物の扱い
- `data/ranking.json` / `data/titles.json`：UIDを仮名キー（SHA-256先頭24文字）へ変換済み。完全匿名ではなく、本人判定用の安定した仮名識別子。
- `data/trends.json` と `area/*.html`：旧生成物に店舗別在庫傾向・在庫状況が残っている。次回ランキングワークフロー実行で在庫詳細を出さない形に再生成される。それまでは該当情報は真の会員限定ではない。
- ルール反映は、スクリプト認証移行の確認後に行う（先に締めるとランキング・通知・抽選が止まる）。

## 確認チェックリスト
- 未登録：地図・店舗名・住所のみ。在庫色なし、帯なし、在庫フィルターなし、店舗詳細ロック、抽選ロック。
- メール未確認：会員限定データを取得しない。
- 会員：在庫・履歴・口コミ評価/編集/重複防止・お気に入り同期・抽選・報告・ランキング本人判定。
- 管理者：再認証後に管理画面。
- 7日間未使用で自動ログアウト。アカウント削除は再認証。
- iPhone幅でヘッダー・フィルター・シート・ボタン・地図操作。

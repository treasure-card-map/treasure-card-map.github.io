// 期限切れの公式抽選を Firestore（officialLotteries）から消す（毎日）。
// 旧 data/today-lottery.json はもう書き換えない（移行後にリポジトリから外す）。
import { execFileSync } from "node:child_process";
execFileSync(process.execPath, ["scripts/official-lottery.mjs", "prune"], { stdio: "inherit", env: process.env });

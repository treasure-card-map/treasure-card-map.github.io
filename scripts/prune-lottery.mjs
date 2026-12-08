// 締切が過ぎた抽選を data/today-lottery.json から自動で消す（毎日）
// 外部サイトは見に行かない。ファイルの中身を整えるだけ。
import { readFile, writeFile } from "node:fs/promises";

const path = "data/today-lottery.json";
const data = JSON.parse(await readFile(path, "utf8"));
const now = Date.now();
const before = (data.items || []).length;
const keep = (data.items || []).filter((x) => {
  const end = Date.parse(x.end);
  return Number.isFinite(end) && end > now;
});
if (keep.length === before) {
  console.log("消す抽選はありません");
  process.exit(0);
}
data.items = keep;
data.updatedAt = new Date(now + 9 * 3600e3).toISOString().slice(0, 19) + "+09:00";
await writeFile(path, JSON.stringify(data, null, 2) + "\n", "utf8");
console.log(`期限切れを ${before - keep.length} 件消しました`);

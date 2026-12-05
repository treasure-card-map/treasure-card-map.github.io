// 抽選情報リンク集のリンクが生きているかを毎週確認して data/lottery-status.json に保存する
// 他サイトの文章は取らない。リンクの状態（開けたか・確認した日）だけを記録する
import { writeFileSync } from "node:fs";

const LINKS = [
  { name: "ONE PIECEカードゲーム 公式サイト", url: "https://www.onepiece-cardgame.com/" },
  { name: "プレミアムバンダイ（公式通販）", url: "https://p-bandai.jp/" },
  { name: "抽選・再販の情報まとめ（altema）", url: "https://altema.jp/onepiececard/kesen-tyusen" },
  { name: "受け継がれる意志の情報まとめ（altema）", url: "https://altema.jp/onepiececard/uketugarerutyusen" },
  { name: "蒼海の七傑の情報まとめ（altema）", url: "https://altema.jp/onepiececard/soukaityuusen" },
  { name: "エッグヘッドクライシスの情報まとめ（altema）", url: "https://altema.jp/onepiececard/eggheadtyusen" },
];

async function check({ name, url }) {
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "treasure-card-map-link-check" } });
    return { name, url, ok: res.status < 400, status: res.status };
  } catch (e) {
    return { name, url, ok: false, status: 0, error: String(e.name || "error") };
  }
}

const results = [];
for (const l of LINKS) results.push(await check(l));
const out = { checkedAt: new Date().toISOString(), links: results };
writeFileSync("data/lottery-status.json", JSON.stringify(out, null, 2) + "\n");
console.log(results.map((r) => `${r.ok ? "OK" : "NG"} ${r.status} ${r.name}`).join("\n"));

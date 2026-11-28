// 体験を楽しくする小さな仕掛け（航海日誌テーマ）
// ・宝を見つけた瞬間：在庫ありを報告したら、宝箱が開いて金貨がポイントへ飛ぶ
// ・パネルを下にスワイプして閉じる
// ・押したときの小さな振動（対応している端末だけ）
// 「動きを減らす」設定の端末では、動きを出さない
const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function haptic(ms = 12) {
  try { navigator.vibrate?.(ms); } catch { /* 対応していない端末 */ }
}

// 宝を見つけた瞬間（在庫あり・少しありの報告のあと）
export function treasureMoment(points = 10) {
  haptic([18, 40, 18]);
  if (reduce()) return;
  const layer = document.createElement("div");
  layer.className = "tm-layer";
  layer.setAttribute("aria-hidden", "true");
  const chest = document.createElement("div");
  chest.className = "tm-chest";
  chest.innerHTML = '<span class="tm-lid"></span><span class="tm-box"></span><span class="tm-glow"></span>';
  const stamp = document.createElement("div");
  stamp.className = "tm-stamp";
  stamp.textContent = `宝を見つけた！ +${points}pt`;
  layer.append(chest, stamp);
  document.body.append(layer);
  // 金貨がポイント（右上のアカウント）へ飛ぶ
  const target = document.querySelector("#accountBtn")?.getBoundingClientRect();
  const cx = window.innerWidth / 2, cy = window.innerHeight * 0.42;
  for (let i = 0; i < 9; i++) {
    const c = document.createElement("span");
    c.className = "tm-coin";
    const tx = (target ? target.left + target.width / 2 : window.innerWidth - 40) - cx;
    const ty = (target ? target.top + target.height / 2 : 30) - cy;
    c.style.setProperty("--sx", `${(Math.random() - 0.5) * 140}px`);
    c.style.setProperty("--sy", `${-60 - Math.random() * 90}px`);
    c.style.setProperty("--tx", `${tx}px`);
    c.style.setProperty("--ty", `${ty}px`);
    c.style.animationDelay = `${380 + i * 55}ms`;
    layer.append(c);
  }
  setTimeout(() => document.querySelector("#accountBtn")?.classList.add("tm-bump"), 1150);
  setTimeout(() => { document.querySelector("#accountBtn")?.classList.remove("tm-bump"); layer.remove(); }, 1900);
}

// パネル（下から出てくる日誌）を下にスワイプして閉じる
export function enableSheetSwipe(sheet, onClose) {
  let y0 = null, dy = 0, t0 = 0;
  sheet.addEventListener("touchstart", (e) => {
    if (sheet.scrollTop > 0 || e.touches.length !== 1) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now();
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0 && sheet.scrollTop <= 0) { sheet.style.transform = `translateY(${dy}px)`; sheet.style.transition = "none"; }
  }, { passive: true });
  sheet.addEventListener("touchend", () => {
    if (y0 == null) return;
    sheet.style.transition = "";
    const fast = dy > 60 && Date.now() - t0 < 300;
    if (dy > 140 || fast) {
      sheet.style.transform = "translateY(100%)";
      haptic(8);
      setTimeout(() => { sheet.style.transform = ""; onClose(); }, 180);
    } else sheet.style.transform = "";
    y0 = null;
  });
}

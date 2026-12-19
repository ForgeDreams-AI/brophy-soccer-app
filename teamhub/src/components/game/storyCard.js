// A 9:16 picture for Instagram / Snapchat stories: the user's own photo with
// the score on top. Made on the phone — the photo is never uploaded.
import { score, pensText } from "../../lib/gameStats";
import { scorers, resultLetter } from "../../lib/gameExport";
import { RED } from "./common";

const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
const font = (w, s) => `${w} ${s}px system-ui, -apple-system, Segoe UI, sans-serif`;
// Shrink text until it fits the width.
const fit = (x, text, weight, size, max) => { let s = size; do { x.font = font(weight, s); s -= 4; } while (x.measureText(text).width > max && s > 24); };

export async function renderStoryCard(game, events, playerById, photoFile) {
  const W = 1080; const H = 1920;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.fillStyle = "#0f172a"; x.fillRect(0, 0, W, H);
  const url = URL.createObjectURL(photoFile);
  const photo = await loadImg(url);
  URL.revokeObjectURL(url);
  if (!photo) throw new Error("That photo couldn't be opened. Try another one.");
  // Fill the frame, cropping the sides or top/bottom evenly.
  const k = Math.max(W / photo.width, H / photo.height);
  x.drawImage(photo, (W - photo.width * k) / 2, (H - photo.height * k) / 2, photo.width * k, photo.height * k);
  // Darken the top a little and the bottom a lot so the text reads.
  let g = x.createLinearGradient(0, 0, 0, 420); g.addColorStop(0, "rgba(0,0,0,.55)"); g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g; x.fillRect(0, 0, W, 420);
  g = x.createLinearGradient(0, H - 1000, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.45, "rgba(0,0,0,.72)"); g.addColorStop(1, "rgba(0,0,0,.92)");
  x.fillStyle = g; x.fillRect(0, H - 1000, W, 1000);

  const logo = await loadImg("/brand/logo-white.png");
  if (logo) { const lw = 300; x.drawImage(logo, 70, 150, lw, (logo.height / logo.width) * lw); }

  const sc = score(events);
  const final = game.status === "final";
  const label = final ? ({ W: "WIN", L: "FINAL", D: "DRAW" })[resultLetter(sc, game)] || "FINAL" : "LIVE";
  let y = H - 640;
  x.textAlign = "left";
  x.font = font(900, 34); const lw = x.measureText(label).width + 56;
  x.fillStyle = RED; x.beginPath(); if (x.roundRect) x.roundRect(70, y - 44, lw, 60, 30); else x.rect(70, y - 44, lw, 60); x.fill();
  x.fillStyle = "#fff"; x.fillText(label, 98, y);
  x.font = font(600, 32); x.fillStyle = "rgba(255,255,255,.8)"; x.fillText(`${game.date || ""} · ${pensText(game) || (game.homeAway === "away" ? "Away" : "Home")}`, 70 + lw + 24, y);

  const opp = String(game.opponent || "Opponent").toUpperCase();
  for (const [name, n] of [["BROPHY", sc.us], [opp, sc.them]]) {
    y += 150;
    x.textAlign = "left"; x.fillStyle = "#fff"; fit(x, name, 900, 92, W - 140 - 220); x.fillText(name, 70, y);
    x.textAlign = "right"; x.font = font(900, 140); x.fillText(String(n), W - 70, y + 14);
  }
  x.fillStyle = "rgba(255,255,255,.25)"; x.fillRect(70, y + 50, W - 140, 3);

  // Scorers (first names and minutes), on up to two lines.
  const goals = scorers(events, playerById).map((s) => `${s.name} ${s.minute}′`);
  x.textAlign = "left"; x.fillStyle = "rgba(255,255,255,.9)"; x.font = font(600, 36);
  y += 115;
  let line = "⚽ "; let lines = 0;
  for (let i = 0; i < goals.length && lines < 2; i++) {
    const next = line + goals[i] + (i < goals.length - 1 ? ",  " : "");
    if (x.measureText(next).width > W - 140 && line.trim() !== "⚽") { x.fillText(line.replace(/,\s*$/, lines === 1 && i < goals.length ? " …" : ""), 70, y); y += 52; lines += 1; line = "     " + goals[i] + (i < goals.length - 1 ? ",  " : ""); }
    else line = next;
  }
  if (goals.length && lines < 2) x.fillText(line.replace(/,\s*$/, ""), 70, y);
  return new Promise((r) => c.toBlob((b) => r(b), "image/jpeg", 0.92));
}

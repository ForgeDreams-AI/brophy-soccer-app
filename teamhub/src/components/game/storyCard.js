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

// "Stat wrap": a 4:5 post picture in the style pro clubs use. Left: the
// user's own photo (made on the phone, never uploaded) or, without one, a
// Brophy panel with the result. Right: the score, "STAT WRAP" and a split bar
// per stat, Brophy red against the opponent's light grey.
export async function renderStatWrap(game, totals, sc, photoFile = null, playerById = {}, events = []) {
  const W = 1080; const H = 1350; const L = 600; const R = W - L;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  const BAR_US = "#d4142b"; const BAR_THEM = "#e2e8f0";
  const rrect = (X, Y, w, h, r) => { x.beginPath(); if (x.roundRect) x.roundRect(X, Y, w, h, r); else x.rect(X, Y, w, h); };

  // ── Left: photo, or a Brophy panel ──
  let photo = null;
  if (photoFile) {
    const url = URL.createObjectURL(photoFile);
    photo = await loadImg(url);
    URL.revokeObjectURL(url);
    if (!photo) throw new Error("That photo couldn't be opened. Try another one.");
  }
  const logo = await loadImg("/brand/logo-white.png");
  if (photo) {
    const k = Math.max(L / photo.width, H / photo.height);
    x.save(); x.beginPath(); x.rect(0, 0, L, H); x.clip();
    x.drawImage(photo, (L - photo.width * k) / 2, (H - photo.height * k) / 2, photo.width * k, photo.height * k);
    x.restore();
    // A soft shade at the bottom so the logo reads on any photo.
    const g = x.createLinearGradient(0, H - 300, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.55)");
    x.fillStyle = g; x.fillRect(0, H - 300, L, 300);
    if (logo) { const lw = 220; x.drawImage(logo, 48, H - 48 - (logo.height / logo.width) * lw, lw, (logo.height / logo.width) * lw); }
  } else {
    const g = x.createLinearGradient(0, 0, L, H); g.addColorStop(0, "#a00000"); g.addColorStop(1, "#4a0000");
    x.fillStyle = g; x.fillRect(0, 0, L, H);
    if (logo) { const lw = 380; x.drawImage(logo, (L - lw) / 2, 150, lw, (logo.height / logo.width) * lw); }
    x.textAlign = "left"; x.fillStyle = "#fff";
    const res = game.status === "final" ? ({ W: "WIN", L: "FINAL", D: "DRAW" })[resultLetter(sc, game)] || "FINAL" : "LIVE";
    x.font = font(900, 30); const bw = x.measureText(res).width + 48;
    x.fillStyle = "#fff"; rrect(56, 640, bw, 54, 27); x.fill();
    x.fillStyle = "#7a0000"; x.fillText(res, 80, 678);
    x.fillStyle = "#fff"; fit(x, "BROPHY", 900, 96, L - 112); x.fillText("BROPHY", 56, 800);
    x.fillStyle = "rgba(255,255,255,.75)"; x.font = font(700, 40); x.fillText(game.homeAway === "away" ? "at" : "vs", 56, 862);
    const opp = String(game.opponent || "Opponent").toUpperCase();
    x.fillStyle = "#fff"; fit(x, opp, 900, 76, L - 112); x.fillText(opp, 56, 950);
    x.fillStyle = "rgba(255,255,255,.8)"; x.font = font(600, 30);
    const [yy, mm, dd] = String(game.date || "").split("-").map(Number);
    const niceDate = yy ? new Date(yy, mm - 1, dd).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : "";
    x.fillText([niceDate, pensText(game)].filter(Boolean).join(" · "), 56, 1010);
    const goals = scorers(events, playerById).map((s) => `${s.name} ${s.minute}′`);
    x.font = font(600, 30); let y = 1090;
    for (const gl of goals.slice(0, 5)) { x.fillText(gl, 56, y); y += 44; }
  }

  // ── Right: score, title and the stat bars ──
  const g2 = x.createLinearGradient(L, 0, W, H); g2.addColorStop(0, "#111a2e"); g2.addColorStop(1, "#070b14");
  x.fillStyle = g2; x.fillRect(L, 0, R, H);
  const cx = L + R / 2;

  // Small "crests": the Brophy logo mark and the opponent's initials.
  const crest = (X, text) => {
    x.fillStyle = "rgba(255,255,255,.1)"; x.beginPath(); x.arc(X, 150, 34, 0, Math.PI * 2); x.fill();
    x.strokeStyle = "rgba(255,255,255,.5)"; x.lineWidth = 2; x.stroke();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.font = font(900, 22); x.fillText(text, X, 158);
  };
  const initials = (n) => String(n || "OPP").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 3).toUpperCase();
  crest(L + 58, "BCP"); crest(W - 58, initials(game.opponent));
  x.textAlign = "center"; x.fillStyle = "#fff"; x.font = font(900, 150);
  x.fillText(`${sc.us}-${sc.them}`, cx, 205);
  if (game.pens) { x.font = font(700, 26); x.fillStyle = "rgba(255,255,255,.7)"; x.fillText(pensText(game), cx, 250); }
  x.font = font(900, 64); const t1 = "STAT "; const t2 = "WRAP";
  const tw = x.measureText(t1 + t2).width; const tx = cx - tw / 2;
  x.textAlign = "left"; x.fillStyle = "#ff4d5e"; x.fillText(t1, tx, 318); x.fillStyle = "#fff"; x.fillText(t2, tx + x.measureText(t1).width, 318);

  const t = totals;
  const rows = [
    ["POSSESSION", t.possession, t.possession == null ? null : 100 - t.possession, "%"],
    ["SHOTS", t.shots, t.oppShots],
    ["SHOTS ON TARGET", t.shotsOn, t.oppShotsOn],
    ["CORNERS", t.corners, t.oppCorners],
    ["FOULS", t.fouls, t.oppFouls],
    ["YELLOW CARDS", t.yellow, t.oppYellow],
    ["RED CARDS", t.red, t.oppRed],
  ].filter(([, a]) => a != null);
  const top = 380; const step = Math.min(128, (H - top - 70) / rows.length);
  const bx = L + 44; const bw = R - 88; const bh = 54;
  rows.forEach(([label, a, b, unit = ""], i) => {
    const y = top + i * step;
    // Outlined label pill
    x.font = font(600, 22); x.textAlign = "center";
    const lw = x.measureText(label).width + 36;
    x.strokeStyle = "#fff"; x.lineWidth = 2; rrect(cx - lw / 2, y, lw, 34, 17); x.stroke();
    x.fillStyle = "#fff"; x.fillText(label, cx, y + 25);
    // Split bar: Brophy's share in red, theirs in light grey.
    const tot = (a || 0) + (b || 0);
    const share = unit === "%" ? (a || 0) / 100 : tot ? (a || 0) / tot : 0.5;
    const split = Math.round(bw * Math.min(1, Math.max(0, share)));
    const by = y + 46;
    x.fillStyle = BAR_THEM; x.fillRect(bx, by, bw, bh);
    x.fillStyle = BAR_US; x.fillRect(bx, by, split, bh);
    x.font = font(900, 34);
    x.textAlign = "left"; x.fillStyle = share > 0.12 ? "#fff" : "#0b1220"; x.fillText(`${a ?? 0}${unit}`, bx + 16, by + 40);
    x.textAlign = "right"; x.fillStyle = share < 0.88 ? "#0b1220" : "#fff"; x.fillText(`${b ?? 0}${unit}`, bx + bw - 16, by + 40);
  });
  x.textAlign = "center"; x.font = font(600, 22); x.fillStyle = "rgba(255,255,255,.55)";
  x.fillText("BROPHY SOCCER", cx, H - 34);
  return new Promise((r) => c.toBlob((b) => r(b), "image/jpeg", 0.92));
}

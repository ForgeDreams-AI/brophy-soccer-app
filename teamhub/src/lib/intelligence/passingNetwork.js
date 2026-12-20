// ─── Intelligence: passing network (first slice of spec §5) ────────────────
// Directed, weighted connections sender → receiver over one or more games.
// Every pass the live tracker records is INFERRED from two consecutive taps
// of our players, so a missed tap in between creates a false link (A → C
// when the ball really went A → B → C). inferredCount says how many of a
// link's passes are inferred; review-added or corrected passes are not.
//
// Partnerships are normalised by shared minutes (both on the field at the
// same time, from the line-up spells): per80Together = count × 80 ÷ shared
// minutes. Betweenness uses Brandes' algorithm on the directed graph with
// distance = 1 ÷ pass count (a link used more often is "shorter"); it is
// only computed for ≤ 25 players and is a descriptive centrality, not a
// measure of quality. Pure, no Firebase.
import { STANDARD_MINUTES } from "./definitions";
import { possessionChains } from "./possessionAnalysis";

export const NETWORK_VERSION = 1;
export const BETWEENNESS_MAX_NODES = 25;
const MIN = 60000;

// Overlap of two players' on-field spells, in ms.
export function sharedMs(spellsA = [], spellsB = []) {
  let n = 0;
  for (const a of spellsA) for (const b of spellsB) n += Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));
  return n;
}

export function passingNetwork(norms, lineups, { standardMinutes = STANDARD_MINUTES, includeLive = false } = {}) {
  const edges = new Map();     // "from>to" → edge
  const players = {};
  const issues = { selfPasses: [], unknownRecipient: [] };
  const P = (u) => (players[u] = players[u] || { uid: u, sent: 0, received: 0, minutesMs: 0, out: new Set(), in: new Set() });
  let total = 0; let inferred = 0; let games = 0;

  norms.forEach((norm, gi) => {
    if (!includeLive && !norm.meta?.final) return;
    games += 1;
    const lineup = lineups[gi];
    const shotChainPass = new Set(possessionChains(norm).filter((c) => c.outcome === "shot" || c.outcome === "goal").flatMap((c) => c.passIds));
    const gid = norm.game?.id || `#${gi}`;
    const pairsThisGame = new Set();
    for (const [u, ms] of Object.entries(lineup?.minutesMs || {})) P(u).minutesMs += ms;
    for (const e of norm.events) {
      if (e.type !== "pass" || !e.uid) continue;
      if (!e.toUid) { issues.unknownRecipient.push(e.id); continue; }
      if (e.toUid === e.uid) { issues.selfPasses.push(e.id); continue; }
      const key = `${e.uid}>${e.toUid}`;
      let ed = edges.get(key);
      if (!ed) { ed = { from: e.uid, to: e.toUid, count: 0, inferredCount: 0, games: 0, sharedMs: 0, shotChainCount: 0, eventIds: [], gameIds: [] }; edges.set(key, ed); }
      ed.count += 1; total += 1;
      if (e.src === "inferred") { ed.inferredCount += 1; inferred += 1; }
      if (shotChainPass.has(e.id)) ed.shotChainCount += 1;
      if (e.id) ed.eventIds.push(e.id);
      if (!pairsThisGame.has(key)) { pairsThisGame.add(key); ed.games += 1; ed.gameIds.push(gid); }
      P(e.uid).sent += 1; P(e.toUid).received += 1;
      P(e.uid).out.add(e.toUid); P(e.toUid).in.add(e.uid);
    }
    // Shared minutes for every connected pair, this game.
    for (const key of pairsThisGame) {
      const ed = edges.get(key);
      ed.sharedMs += sharedMs(lineup?.spells?.[ed.from], lineup?.spells?.[ed.to]);
    }
  });

  const list = [...edges.values()].map((ed) => ({
    ...ed,
    sharedMinutes: ed.sharedMs / MIN,
    per80Together: ed.sharedMs > 0 ? (ed.count * standardMinutes * MIN) / ed.sharedMs : null,
  })).sort((a, b) => b.count - a.count || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));

  const nodes = Object.values(players).filter((p) => p.sent || p.received);
  const n = nodes.length;
  const byPlayer = Object.fromEntries(nodes.map((p) => [p.uid, { uid: p.uid, sent: p.sent, received: p.received, outDegree: p.out.size, inDegree: p.in.size, uniqueConnections: new Set([...p.out, ...p.in]).size, minutesMs: p.minutesMs }]));
  const top5 = list.slice(0, 5).reduce((s, e) => s + e.count, 0);
  const bt = n <= BETWEENNESS_MAX_NODES ? betweenness(nodes.map((p) => p.uid), list) : null;
  if (bt) for (const [u, v] of Object.entries(bt)) byPlayer[u].betweenness = v;

  return {
    version: NETWORK_VERSION,
    games,
    edges: list,
    players: byPlayer,
    totals: { passes: total, inferred, inferredShare: total ? inferred / total : null, connections: list.length, players: n },
    // Share of all possible directed links that were used at least once.
    density: n > 1 ? list.length / (n * (n - 1)) : null,
    // Share of passes on the five busiest links (higher = more concentrated).
    concentration: total ? top5 / total : null,
    topDistributors: nodes.slice().sort((a, b) => b.sent - a.sent || a.uid.localeCompare(b.uid)).slice(0, 5).map((p) => ({ uid: p.uid, sent: p.sent, minutesMs: p.minutesMs })),
    topTargets: nodes.slice().sort((a, b) => b.received - a.received || a.uid.localeCompare(b.uid)).slice(0, 5).map((p) => ({ uid: p.uid, received: p.received, minutesMs: p.minutesMs })),
    betweennessNote: bt ? "Distance = 1 ÷ passes on the link; normalised by (n−1)(n−2)" : `Not computed for more than ${BETWEENNESS_MAX_NODES} players`,
    issues,
    caveat: "Passes are inferred from consecutive taps. A missed tap creates a false link; recipients are who was tapped next.",
  };
}

// Brandes (2001) betweenness on a weighted directed graph, Dijkstra per
// source (O(n³) is fine for ≤ 25 nodes). Weight = pass count, distance =
// 1 ÷ count. Returns { uid: normalised betweenness 0..1 }.
export function betweenness(uids, edges) {
  const adj = Object.fromEntries(uids.map((u) => [u, []]));
  for (const e of edges) if (adj[e.from] && adj[e.to] && e.count > 0) adj[e.from].push([e.to, 1 / e.count]);
  const cb = Object.fromEntries(uids.map((u) => [u, 0]));
  const EPS = 1e-12;
  for (const s of uids) {
    const S = []; const pred = {}; const sigma = {}; const dist = {};
    for (const v of uids) { pred[v] = []; sigma[v] = 0; dist[v] = Infinity; }
    sigma[s] = 1; dist[s] = 0;
    const done = new Set();
    while (done.size < uids.length) {
      let v = null;
      for (const u of uids) if (!done.has(u) && dist[u] < Infinity && (v == null || dist[u] < dist[v])) v = u;
      if (v == null) break;
      done.add(v); S.push(v);
      for (const [w, d] of adj[v]) {
        const nd = dist[v] + d;
        if (nd < dist[w] - EPS) { dist[w] = nd; sigma[w] = sigma[v]; pred[w] = [v]; }
        else if (Math.abs(nd - dist[w]) <= EPS) { sigma[w] += sigma[v]; pred[w].push(v); }
      }
    }
    const delta = Object.fromEntries(uids.map((u) => [u, 0]));
    while (S.length) {
      const w = S.pop();
      for (const v of pred[w]) delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
      if (w !== s) cb[w] += delta[w];
    }
  }
  const n = uids.length;
  const norm = n > 2 ? (n - 1) * (n - 2) : 1;
  return Object.fromEntries(uids.map((u) => [u, cb[u] / norm]));
}

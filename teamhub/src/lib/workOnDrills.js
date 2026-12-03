// Match drills from the library to a "Work on" point of a game analysis.
// Each point starts with a topic ("Shot quality: …"); every topic maps to the
// drill categories and words that train it. Pure — no drill is invented, only
// drills already in the library are suggested.
const TOPICS = {
  "shot quality": { cats: ["Finishing", "Passing patterns to finish"], words: ["finish", "shoot", "shot", "strike", "1v1 to goal"] },
  "getting into the box": { cats: ["Possession in the final third", "Transitions to the final third", "Crossing", "Passing patterns to finish"], words: ["final third", "combination", "overlap", "through ball", "cross", "box"] },
  "keeping the ball": { cats: ["Possession in the middle third", "Passing patterns", "Technique Drills"], words: ["rondo", "possession", "first touch", "support", "keep away"] },
  "playing forward": { cats: ["Transitions to the middle third", "Transitions to the final third", "Playing from back", "Passing patterns"], words: ["forward", "break lines", "third man", "half turn", "progress", "penetrat"] },
  "ball security": { cats: ["Playing from back", "Possession in the middle third", "Pressing when losing the ball"], words: ["press", "under pressure", "rest defense", "build", "counter"] },
  "second-half control": { cats: ["Possession in the middle third", "Getting into shapes", "Switching the point of attack"], words: ["shape", "possession", "switch", "game management"] },
  "defending": { cats: ["Pressing when losing the ball", "Line of confrontation", "Getting into shapes"], words: ["press", "defend", "second ball", "compact", "block"] },
  "set pieces against": { cats: ["Set pieces"], words: ["corner", "set piece", "clearance", "marking"] },
};

export const topicOf = (line = "") => String(line).split(":")[0].trim().toLowerCase();

const textOf = (d) => [d.name, d.title, (d.tags || []).join(" "), d.desc, (d.objectives || []).join(" ")].filter(Boolean).join(" ").toLowerCase();

// Up to `limit` drills for one "Work on" line, best match first. [] when the
// topic is unknown or nothing in the library fits.
export function drillsForWorkOn(line, drills = [], limit = 3) {
  const topic = TOPICS[topicOf(line)];
  if (!topic) return [];
  const scored = [];
  for (const d of drills) {
    if ((d.kind || "drill") !== "drill" || !d.name) continue;
    if (d.cat === "Full Practices") continue;
    const catRank = topic.cats.indexOf(d.cat);
    const text = textOf(d);
    const hits = topic.words.filter((w) => text.includes(w)).length;
    const score = (catRank >= 0 ? 10 - catRank : 0) + hits * 2 + (d.diagram || d.diagramData || d.diagramImage ? 1 : 0);
    if (catRank >= 0 || hits >= 2) scored.push({ d, score });
  }
  return scored.sort((a, b) => b.score - a.score || String(a.d.name).localeCompare(String(b.d.name))).slice(0, limit).map((x) => x.d);
}

// The block a practice stores for a drill (same shape as the practice builder).
export const practiceBlockFor = (d, note = "") => ({ drillId: d.id, name: d.name, cat: d.cat || "", dur: d.dur || "", phase: "", notes: note });

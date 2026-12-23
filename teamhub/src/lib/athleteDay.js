// Optional manual entries, separate from shared wellness documents.
export const fields = [
  ["sleep", "Sleep", "h", 0, 24, 0.1],
  ["energy", "Energy", "/5", 1, 5, 1],
  ["sore", "Soreness", "/5", 1, 5, 1],
  ["protein", "Protein override", "g", 0, 999, 1],
  ["minutes", "Session length", "min", 1, 1440, 1],
  ["effort", "Session effort", "/10", 1, 10, 1],
];
export function cleanDay(input) {
  const result = {};
  for (const [key,label,,min,max,step] of fields) {
    const raw = input[key];
    if (raw == null || String(raw).trim() === "") continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max ||
        Math.abs(value / step - Math.round(value / step)) > 0.000001)
      throw new Error(label + " must be between " + min + " and " + max + " in steps of " + step + ".");
    result[key] = value;
  }
  if (!Object.keys(result).length) throw new Error("Enter at least one measurement or cancel.");
  return { ...result, ...(input.match ? {match:true} : {}) };
}
export function pastDays(day,count=7) {
  const end = Date.parse(day + "T12:00:00Z");
  return Array.from({length:count}, (_,i) => new Date(end - i*86400000).toISOString().slice(0,10));
}
export function loadFor(row) {
  return row?.minutes && row.effort ? row.minutes * row.effort : null;
}
export function athleteKey(uid) {
  return "brophy:athlete:v1:" + encodeURIComponent(uid);
}
export function readDays(storage,key) {
  const rows = JSON.parse(storage.getItem(key) ?? "{}");
  return Object.fromEntries(Object.entries(rows).map(([date,row]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Unknown date");
    return [date,fields.some(([k])=>row[k]!=null) ? cleanDay(row) : null];
  }).filter(([,row])=>row));
}
export function mean(list) {
  const valid=list.filter(Number.isFinite);
  return valid.length ? valid.reduce((a,b)=>a+b,0)/valid.length : null;
}
export function readiness(rows,date,target=8) {
  const r=rows?.[date] || {};
  const factors={};
  if(r.sleep!=null) factors.sleep=Math.min(100,100*r.sleep/target);
  if(r.energy) factors.energy=25*(r.energy-1);
  if(r.sore) factors.freshness=25*(5-r.sore);
  const values=Object.values(factors);
  return {score:values.length>=2 ? Math.round(mean(values)) : null,factors};
}
export function fuelByDay(logs,rows,days) {
  return days.map(date=>{
    const logged=logs.filter(l=>l.date===date && l.p!=null && l.p!=="" && Number.isFinite(Number(l.p)));
    return rows?.[date]?.protein ?? (logged.length ? logged.reduce((a,l)=>a+Number(l.p),0) : null);
  });
}

// Fill today's energy and soreness from the team wellness check-in when the
// player hasn't logged them in Athlete OS. Both scales run 1–5; team energy
// has 5 = "Full tank" (same direction), but team soreness has 5 = "Feeling
// great", the reverse of Athlete OS (5 = very sore), so it is flipped.
// `from` lists the inputs that came from the check-in, so the tile can say so.
export function withCheckin(row = {}, checkin = null) {
  const out = { ...row, from: [] };
  const e = Number(checkin?.energy), s = Number(checkin?.soreness);
  if (!out.energy && e >= 1 && e <= 5) { out.energy = e; out.from.push("energy"); }
  if (!out.sore && s >= 1 && s <= 5) { out.sore = 6 - s; out.from.push("sore"); }
  return out;
}

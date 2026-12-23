import "./athlete.css";
import {usePlan,Snapshot,AthletePlan} from "./AthletePlan";
import { useState } from "react";
import { athleteKey, cleanDay, fields, loadFor, pastDays, readDays } from "../lib/athleteDay";

const control = "min-h-[44px] rounded-xl border border-line bg-ink-900 px-3 text-sm font-semibold text-white";
const primary = "min-h-[44px] rounded-xl bg-brand px-4 font-bold text-white";
function summary(row) {
  return fields.filter(([key]) => row[key] != null)
    .map(([key,label,unit]) => label + " " + row[key] + " " + unit).join(" · ");
}
export default function AthleteOS({ uid, today, wellness, checkin = null, food, water, onPick, lifts, foods, proteinTarget }) {
  const key = athleteKey(uid);
  const [plan,savePlan]=usePlan(key+":plan");
  const [rows,setRows] = useState(() => {
    try { return readDays(window.localStorage,key); } catch { return null; }
  });
  const [date,select] = useState(today);
  const [draft,edit] = useState(null);
  const [message,notify] = useState("");
  const days = pastDays(today);
  const recent = days.filter(day => rows?.[day]);
  const sleeps = recent.map(day => rows[day].sleep).filter(v => v != null);
  const row = rows?.[date];
  function changeDay(day) { select(day); edit(null); notify(""); }
  function save(event) {
    event.preventDefault();
    let valid;
    try { valid = cleanDay(draft); } catch (err) { notify(err.message); return; }
    update(valid);
  }
  function update(value,all = false) {
    try {
      const storage = window.localStorage;
      const current = readDays(storage,key);
      if (!all && JSON.stringify(current[date]) !== JSON.stringify(row)) {
        setRows(current);
        edit(null);
        notify("This day changed in another window. Check it before editing.");
        return;
      }
      if (all) { storage.removeItem(key); setRows({}); }
      else {
        if (value) current[date] = value;
        else delete current[date];
        const stored=JSON.parse(storage.getItem(key)||"{}");
        if(value) stored[date]=value;
        else delete stored[date];
        storage.setItem(key,JSON.stringify(stored));
        setRows(current);
      }
      edit(null);
      notify(value ? "Saved on this device." : "Deleted from this device.");
    } catch { notify("Could not update device storage. Check browser settings and try again."); }
  }
  return <section className="ath-os space-y-3">
    <svg aria-hidden="true" className="ath-range" viewBox="0 0 400 450" preserveAspectRatio="none">
    <path fill="#691720" d="M0 91L46 80 74 97 101 88 170 156 241 121 280 129 357 77 400 84V290H0Z"/>
    <path fill="#4a151c" d="M0 120L68 141 106 180 178 173 217 197 296 142 335 148 400 102V324H0Z"/>
    <path fill="#341016" d="M0 169L77 203 170 217 210 253 315 189 400 158V318H0Z"/>
    <path fill="#1b1014" d="M0 232L139 266 249 278 329 229 400 204V378H0Z"/>
    <path fill="#0e0e10" d="M0 284L134 310 217 336 400 259V450H0Z"/></svg>
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-display text-[28px]">Athlete OS</h2>
      <span className="text-xs font-bold text-white">TRAIN • TODAY</span>
    </div>
    {!draft && rows && <Snapshot rows={rows} today={today} plan={plan} lifts={lifts} checkin={checkin} water={water||0} onPick={onPick} onLog={() => { notify(""); select(today); edit(rows[today] || {}); }}/>}
    <button className="text-sm text-zinc-300" onClick={()=>onPick("nutrition")}>{food?"Food logged":"Log food"} · {water?water+" cups":"Log water"} · Open nutrition</button>
    <p className="text-xs text-zinc-300">Team wellness • {wellness ? "Checked in" : "Check in on Home"}</p>
    <div className="border-t border-line pt-3">
      <h3 className="font-semibold">My daily log <span className="text-xs text-zinc-400">• optional</span></h3>
      <p className="mt-1 text-xs leading-5 text-zinc-400">Private to this browser. Avoid shared devices.</p>
    </div>
    {!rows ? <p role="alert">Can't read the local log. Existing entries have not been changed.</p> : <>
      <div className="flex items-center justify-between gap-2">
        <select aria-label="Log date, Phoenix time" disabled={!!draft} className={control} value={date} onChange={e => changeDay(e.target.value)}>
          {(days.includes(date) ? days : [...days,date]).map(day => <option key={day} value={day}>{day === today ? "Today" : day.slice(5)}{rows[day] ? " • logged" : ""}</option>)}
        </select>
        {!draft && <button className={primary} onClick={() => { notify(""); edit(row || {}); }}>{row ? "Edit entry" : "Add entry"}</button>}
      </div>
      {draft ? <form className="space-y-3" onSubmit={save}>
        <p className="text-xs text-zinc-400">Skip anything you don't know. Enter sleep in hours (7.5 = 7 h 30 min). Soreness 5 = very sore. Protein replaces the food total for this day only. For one session, rate effort from 1 easy to 10 maximum.</p>
        <div className="grid grid-cols-2 gap-3">
          {["energy","sore"].map(id=><div className="col-span-2" key={id}>{id==="energy"?"Energy • low to high":"Soreness • none to very sore"}
            <div className="grid grid-cols-5 gap-1 mt-1">{[1,2,3,4,5].map(n=><button key={n} type="button" aria-pressed={draft[id]===n} className={draft[id]===n?primary:control} onClick={()=>edit({...draft,[id]:draft[id]===n?"":n})}>{n}</button>)}</div></div>)}
          <label className="col-span-2"><input type="checkbox" checked={!!draft.match} onChange={e=>edit({...draft,match:e.target.checked})}/> Match day</label>
          {fields.filter(([id])=>!["energy","sore"].includes(id)).map(([id,label,unit,min,max,step]) => <label key={id} className="min-w-0 text-xs text-zinc-300">{label} ({unit})
            <input className={control + " mt-1 w-full text-base"} type="number" inputMode={step === 1 ? "numeric" : "decimal"} min={min} max={max} step={step} value={draft[id] ?? ""} onChange={e => edit({...draft,[id]:e.target.value})}/>
          </label>)}
        </div>
        <div className="flex gap-2"><button className={primary}>Save entry</button>
          <button type="button" className={control} onClick={() => { edit(null); notify(""); }}>Cancel</button></div>
      </form> : row && <div className="rounded-xl bg-ink-900 p-3 text-sm">
        <p className="mb-1 text-xs text-zinc-400">{date}</p>
        {summary(row)}
        {loadFor(row) != null && <p className="mt-2 font-semibold">Session load {loadFor(row)} · minutes × effort</p>}
        <button className="block min-h-[44px] text-xs text-brand-text" onClick={() => window.confirm("Delete the entry for " + date + "?") && update(null)}>Delete entry</button>
      </div>}
      {sleeps.length > 0 && <p className="text-sm">Last 7 days • {sleeps.length} logged • {(sleeps.reduce((a,b)=>a+b,0)/sleeps.length).toFixed(1)} h average sleep</p>}
      {!draft && <AthletePlan key={plan?.name+"-"+plan?.date+"-"+plan?.weekly+"-"+plan?.target} rows={rows} today={today} plan={plan} save={savePlan} lifts={lifts} foods={foods} proteinTarget={proteinTarget} onPick={onPick}/>}
      {!draft && Object.keys(rows).length > 0 && <details>
        <summary className="cursor-pointer py-2 text-sm font-semibold">History &amp; data controls</summary>
        {Object.keys(rows).sort().reverse().map(day => <button key={day} onClick={()=>changeDay(day)} className="block w-full border-t border-line py-3 text-left text-xs text-zinc-300">{day} · {summary(rows[day])}</button>)}
        <button className="min-h-[44px] text-sm text-brand-text" onClick={()=>window.confirm("Delete all your manual Athlete OS entries on this device?") && update(null,true)}>Delete all manual entries</button>
      </details>}
    </>}
    <p role="status" className="text-sm text-zinc-200">{message}</p>
  </section>;
}

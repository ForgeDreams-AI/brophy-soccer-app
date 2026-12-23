import {Activity,Moon,Dumbbell,Droplet,Target} from "lucide-react";
import {useState} from "react";
import {pastDays,mean,readiness,fuelByDay,loadFor,withCheckin} from "../lib/athleteDay";
import {WATER_CUPS_GOAL} from "./shared";
const box="rounded-xl bg-ink-900 p-3 space-y-2 text-sm";
const btn="min-h-[44px] rounded-xl border border-line px-3 text-sm font-semibold";
const input="block w-full rounded-lg bg-ink-800 p-3 text-base";
const fmt=n=>n==null?"—":Number(n.toFixed(1));
const blank={notes:[],target:8};
function read(key) {
 try {
  const p=JSON.parse(localStorage.getItem(key) || "null") ?? blank;
  return Array.isArray(p.notes) ? p : null;
 } catch {return null;}
}
export function usePlan(key) {
 const [plan,set]=useState(()=>read(key));
 function save(next) {
  try {
   if(next) localStorage.setItem(key,JSON.stringify(next));
   else localStorage.removeItem(key);
   set(next || blank);
   return true;
  } catch {window.alert("Could not save changes on this device.");return false;}
 }
 return [plan,save];
}
export function Snapshot({rows,today,plan,lifts=[],checkin=null,water=0,onPick,onLog}) {
 const target=plan?.target || 8;
 // Energy and soreness fall back to today's team check-in (see withCheckin).
 const todayRow=withCheckin(rows[today],checkin);
 const {score,factors}=readiness({...rows,[today]:todayRow},today,target);
 const inputs=[todayRow.sleep!=null?`Sleep ${todayRow.sleep} h`:"",todayRow.energy?`Energy ${todayRow.energy}`:"",todayRow.sore?`Soreness ${todayRow.sore}`:""].filter(Boolean).join(" · ");
 const short=pastDays(today,3).every(d=>rows[d]?.sleep<target);
 const yesterday=rows[pastDays(today)[1]];
 const band=score==null?"Check in":score>=80?"High":score>=60?"Steady":score>=40?"Mixed":"Low";
 const hint=short?"Three nights below your sleep goal. Review your schedule with your coach.":
 score==null?"Log two inputs such as sleep and energy for a daily estimate.":
 score<60 && yesterday?.effort>=8?"Yesterday’s session felt hard and today’s check-in is lower. Tell your coach how you feel.":
 rows[today]?.sore>=4?"You reported high soreness. Check in with your coach before practice.":
 rows[today]?.match?"Check your schedule and review your focus cue.":"Review your training plan and how you feel before starting.";
 const d=pastDays(today).reverse();
 const sleep=rows[today]?.sleep;
 const total=lifts.filter(l=>d.includes(l.date)).length;
 const left=plan?.date?Math.ceil((Date.parse(plan.date)-Date.parse(today))/86400000):null;
 const jump=id=>{const el=document.getElementById(id);if(el){el.open=true;el.scrollIntoView({block:"start"});}};
 return <>
 <div><h3 className="text-[26px] leading-tight font-semibold tracking-tight">{score==null?"How are you feeling?":rows[today]?.match?"Match day.":"Your daily overview"}</h3>
 <p className="text-sm mt-1 leading-5 text-white">{hint}</p></div>
 <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
 <button className="metric glass" onClick={onLog} aria-label={`Readiness ${score??"not set"}. Open today's self-report`}>
 <span className="caption"><Activity size={14}/> Readiness</span>
 <span className="self-center relative grid place-items-center h-24 w-24">
 <svg aria-hidden="true" viewBox="0 0 100 100" className="absolute inset-0 -rotate-90"><circle cx="50" cy="50" r="45" fill="none" stroke="#ffffff26" strokeWidth="5"/><circle cx="50" cy="50" r="45" fill="none" stroke="#ff5966" strokeWidth="5" strokeLinecap="round" pathLength="100" strokeDasharray={(score??0)+" 100"}/></svg>
 <span className="big">{score??"—"}</span></span><small className="self-center">{band} · estimate</small>{inputs&&<small className="self-center text-center">{inputs}{todayRow.from.length?" · from team check-in":""}</small>}</button>
 <button className="metric glass" onClick={()=>jump("os-recovery")}><span className="caption"><Moon size={14}/> Sleep</span>
 <span className="big">{sleep??"—"} <small>hours</small></span>
 <span className="h-14 flex items-end gap-1">{d.map(day=><span key={day} className="flex-1 rounded-t bg-white/60 last:bg-[#ff5966]" style={{height:Math.min(100, (rows[day]?.sleep||0)*8)+"%"}}/>)}</span>
 <small>Last 7 nights</small></button>
 <button className="metric glass" onClick={()=>onPick("gym")}><span className="caption"><Dumbbell size={14}/> Training</span>
 <span className="big">{lifts.loading?"—":total}{plan?.weekly?" / "+plan.weekly:""} <small>lifts</small></span>
 <span className="flex gap-1">{d.map(day=><span key={day} className={"flex-1 rounded h-2 "+(lifts.some(l=>l.date===day)?"bg-[#ff5966]":"bg-white/25")}/>)}</span><small>Last 7 days</small></button>
 <button className="metric glass" onClick={()=>onPick("nutrition")}><span className="caption"><Droplet size={14}/> Hydration</span>
 <span className="big">{water} <small>cups today</small></span>
 <span className="rounded h-2 bg-white/25"><span className="block h-full rounded bg-[#ff5966]" style={{width:Math.min(100,100*water/WATER_CUPS_GOAL)+"%"}}/></span>
 <small>Goal {WATER_CUPS_GOAL} cups</small></button>
 </div>
 <button className="glass w-full p-3 flex items-center justify-between gap-2 text-left" onClick={()=>jump("os-goal")}><span className="min-w-0"><span className="caption"><Target size={14}/> Goal</span><span className="block truncate mt-1">{plan?.name||"Set your next goal"}</span></span><span className="shrink-0 text-[#ff7d87]">{left==null?"Add":left<0?"Review":left+" days"}</span></button>
 {plan?.notes.filter(n=>n.pin).map(n=><p className="text-sm break-words" key={n.id}>Focus · {n.title}</p>)}
 <details id="os-method" className="text-xs text-zinc-300"><summary className="cursor-pointer">How readiness works</summary>
 <p>{Object.entries(factors).map(([k,v])=>k+" "+Math.round(v)).join(" · ") || "No inputs yet"}</p>
 <p>Average of two or more inputs. Sleep as a percentage of {target} h capped at 100, energy scaled from 1–5 and soreness reversed. A personal estimate only.</p></details>
 </>;
}
export function AthletePlan({rows,today,plan,save,lifts=[],foods=[],proteinTarget,onPick}) {
 const [query,search]=useState("");
 const [note,open]=useState(null);
 if(!plan) return <p>Unable to load local goals and notes.</p>;
 const days=pastDays(today), prev=pastDays(today,14).slice(7);
 const scores=days.map(d=>readiness(rows,d,plan.target).score);
 const sleep=days.map(d=>rows[d]?.sleep);
 const fuel=fuelByDay(foods,rows,days);
 const sessions=lifts.filter(l=>days.includes(l.date));
 const last=lifts[0];
 const remaining=plan.date?Math.round((Date.parse(plan.date)-Date.parse(today))/86400000):null;
 const matches=days.filter(d=>rows[d]?.match);
 const split=flag=>days.map((d,i)=>rows[d] && Boolean(rows[d].match)===flag?scores[i]:null).filter(Number.isFinite);
 const loads=days.map(d=>loadFor(rows[d])).filter(Number.isFinite);
 const weeks=Array.from({length:4},(_,i)=>pastDays(today,28).slice(7*i,7*i+7));
 const counts=weeks.map(w=>lifts.filter(l=>w.includes(l.date)).length);
 const streak=counts.findIndex(c=>c<3);
 const count=fuel.filter(Number.isFinite).length;
 function download(){
  const url=URL.createObjectURL(new Blob([JSON.stringify({today,days:rows,plan},null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="athlete-private-"+today+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
 }
 return <>
 <details id="os-recovery" className={box}><summary className="cursor-pointer font-semibold">Recovery • last 7 days</summary>
 <p>Sleep this week {fmt(mean(sleep))} h · previous {fmt(mean(prev.map(d=>rows[d]?.sleep)))} h</p>
 {[["Sleep (h)",sleep],["Readiness",scores]].map(([label,values])=><div key={label}>
 <p>{label} · avg {fmt(mean(values))}</p>
 <div className="grid grid-cols-7 gap-1 text-center text-[10px]">{days.map((d,i)=><div key={d} className="flex flex-col justify-end">
 <span>{fmt(values[i])}</span><div className="mx-auto w-3 rounded-t bg-brand" style={{height:values[i]==null?0:Math.max(2,34*values[i]/Math.max(1,...values.filter(Number.isFinite)))}}/>{d.slice(-2)}</div>).reverse()}</div></div>)}
 {matches.length>0 && split(true).length>=2 && split(false).length>=2 && <p>Average readiness • match days {fmt(mean(split(true)))} · other days {fmt(mean(split(false)))}</p>}
 <p>Manual session load • {loads.length ? loads.reduce((a,b)=>a+b,0)+" across "+loads.length+" logged days":"No complete sessions"}</p>
 </details>
 <div className={box}><strong>Training • last 7 days</strong>
 <p>{lifts.loading?"Loading lifts…":lifts.error?"Lift history unavailable":sessions.length+" logged lifts"+(plan.weekly?" / "+plan.weekly+" planned":"")}</p>
 {last && <><p>{last.workoutName} · {last.date}</p>
 {(last.entries||[]).slice(0,3).map((e,i)=>{
 const top=[...(e.sets||[])].sort((a,b)=>b.weight-a.weight)[0];
 return top && <p key={i}>{e.name} · {top.weight} × {top.reps}</p>})}
 <p>3+ lifts per week • streak {streak<0?"4+":streak} weeks (last 4 weeks)</p></>}
 <button className={btn} onClick={()=>onPick("gym")}>Open workouts</button></div>
 <div className={box}><strong>Nutrition • protein</strong>
 <p>{fuel[0]==null?"No entry today":fmt(fuel[0])+" g today"}{proteinTarget>0?" / "+proteinTarget+" g":""}{rows[today]?.protein!=null?" • manual override":""}</p>
 {proteinTarget>0 && fuel[0]!=null && <progress className="w-full accent-brand-bright" max={proteinTarget} value={fuel[0]} aria-label="Protein logged"/>}
 <p>{count?fmt(mean(fuel))+" g average • "+count+"/7 days logged":"No protein entries this week"}</p>
 {count>0 && proteinTarget>0 && <p>Current target reached on {fuel.filter(v=>v>=proteinTarget).length} of {count} logged days.</p>}
 <button className={btn} onClick={()=>onPick("nutrition")}>Meals &amp; targets</button></div>
 <details id="os-goal" className={box}><summary className="cursor-pointer break-words font-semibold">{plan.name || "Set a goal"}{remaining!=null && (remaining<0?" • date passed":" • "+remaining+" days left")}</summary>
 <form className="space-y-2" onSubmit={e=>{e.preventDefault(); const f=Object.fromEntries(new FormData(e.currentTarget));save({...plan,...f,target:Number(f.target)});}}>
 {["name","date","phase","target","weekly"].map((id,i)=><label key={id} className="block">{["Soccer goal","Target date","Current phase","Sleep goal (hours)","Planned weekly lifts"][i]}
 <input className={input} name={id} type={["text","date","text","number","number"][i]} defaultValue={plan[id]??""} required={i===3} min={i===3?1:i===4?0:undefined} max={i===3?24:i===4?21:undefined} step={i===3?0.5:undefined}/></label>)}
 <button className={btn}>Save plan</button></form></details>
 <details className={box}><summary className="cursor-pointer font-semibold">Athlete Brain • {plan.notes.length} notes</summary>
 <input className={input} aria-label="Search notes" placeholder="Search notes or tags" value={query} onChange={e=>search(e.target.value)}/>
 <button className={btn} onClick={()=>open({})}>New note</button>
 {note && <form key={note.id||"new"} className="space-y-2" onSubmit={e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);
 const n={id:note.id||crypto.randomUUID(),created:note.created||today,updated:today,title:f.get("title"),body:f.get("body"),tags:f.get("tags"),pin:f.has("pin")};
 if(save({...plan,notes:[n,...plan.notes.filter(x=>x.id!==n.id)]}))open(null);
 }}>
 <input className={input} name="title" required aria-label="Cue" placeholder="Focus cue" defaultValue={note.title}/>
 <textarea className={input} name="body" aria-label="Details" placeholder="What worked?" defaultValue={note.body}/>
 <input className={input} name="tags" aria-label="Tags" placeholder="Tags" defaultValue={note.tags}/>
 <label className="block"><input type="checkbox" name="pin" defaultChecked={note.pin}/> Pin to dashboard</label>
 <button className={btn}>Save note</button> <button type="button" className={btn} onClick={()=>open(null)}>Cancel</button></form>}
 {plan.notes.filter(n=>[n.title,n.body,n.tags].join(" ").toLowerCase().includes(query.toLowerCase())).map(n=><div className="break-words" key={n.id}><b>{n.title}</b><p>{n.body}</p><p>{n.tags} · {n.updated}</p>
 <button className={btn} onClick={()=>open(n)}>Edit</button> <button className={btn} onClick={()=>{if(window.confirm("Delete note?") && save({...plan,notes:plan.notes.filter(x=>x.id!==n.id)}))open(null);}}>Delete</button></div>)}</details>
 <details className={box}><summary className="cursor-pointer font-semibold">Privacy &amp; export</summary>
 <p>Local notes and check-ins persist after logout. Export contains private details. Delete daily entries in History.</p>
 <button className={btn} onClick={download}>Export local data</button>
 <button className={btn} onClick={()=>{if(window.confirm("Erase local goals and notes?") && save(null))open(null);}}>Erase goals and notes</button></details>
 </>;
}

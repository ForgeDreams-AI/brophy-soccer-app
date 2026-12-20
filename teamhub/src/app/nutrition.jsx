// Split out of TeamHubRoles.jsx (F81). Area: nutrition.
// Every top-level declaration here is exported for the other app modules.
import { useEffect, useMemo, useRef, useState } from "react";
import { Apple, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Droplet, Flame, Minus, Pencil, Plus, ScanLine, Star, Trash2, X } from "lucide-react";
import { searchFoods, usdaAvailable } from "../lib/usda";
import { lookupBarcode, searchProducts } from "../lib/openfoodfacts";
import { toast } from "../lib/toast";
import { SkelLine } from "../components/Skeleton";
import { CSV_TEMPLATE, FEELINGS, HYDRATION_TIP, WATER_CUPS_GOAL, computeStreak, formatDayKey, formatTime, mealBucket, parseRecipeCSV, reportError } from "./shared";


/* ─── NUTRITION (log presets + custom food + post-meal rating) ─── */
export const HeroBar = ({ value, target, color = "bg-white" }) => {
  const pct = Math.min(100, target ? (value / target) * 100 : 0);
  return (
    <div className="h-2 rounded-full overflow-hidden bg-ink-700">
      <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
};
export const NutritionHero = ({ totals, goal, streak, waterCups, setWaterCups }) => {
  const waterDots = Array.from({ length: WATER_CUPS_GOAL }, (_, i) => i < waterCups);
  return (
    <div className="relative overflow-hidden rounded-2xl p-4 text-white bg-ink-850 border border-line">
      <span aria-hidden className="absolute top-0 left-0 h-[3px] w-24 bg-brand-bright" />
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-[26px] leading-none">Today</h2>
        {streak > 0 && (
          <span className="text-xs font-semibold px-2 py-1 rounded-md flex items-center gap-1 bg-brand/20 text-brand-text">
            <Flame className="w-3 h-3" aria-hidden="true" /> {streak}-day streak
          </span>
        )}
      </div>
      <div className="space-y-3.5">
        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display text-[44px] leading-none tabular-nums">{totals.cal.toLocaleString()}</span>
              <span className="text-sm text-zinc-400">{goal?.cal > 0 ? `/ ${goal.cal.toLocaleString()} kcal` : "kcal"}</span>
            </div>
            {goal?.cal > 0 && <span className="text-sm font-semibold text-zinc-300 tabular-nums">{Math.round((totals.cal / goal.cal) * 100)}%</span>}
          </div>
          {goal?.cal > 0 && <HeroBar value={totals.cal} target={goal.cal} color="bg-brand-bright" />}
        </div>
        <div>
          <div className="flex items-baseline justify-between mb-1.5">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display text-[32px] leading-none tabular-nums">{totals.p}g</span>
              <span className="text-sm text-zinc-400">{goal?.protein > 0 ? `/ ${goal.protein}g protein` : "protein"}</span>
            </div>
            {goal?.protein > 0 && <span className="text-sm font-semibold text-zinc-300 tabular-nums">{Math.round((totals.p / goal.protein) * 100)}%</span>}
          </div>
          {goal?.protein > 0 && <HeroBar value={totals.p} target={goal.protein} color="bg-emerald-400" />}
        </div>
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="rounded-xl px-3 py-2.5 bg-ink-800 border border-line">
            <div className="text-[13px] font-medium text-zinc-400">Carbs</div>
            <div className="font-display text-[26px] leading-none mt-1 tabular-nums">{totals.c}g</div>
          </div>
          <div className="rounded-xl px-3 py-2.5 bg-ink-800 border border-line">
            <div className="text-[13px] font-medium text-zinc-400">Fat</div>
            <div className="font-display text-[26px] leading-none mt-1 tabular-nums">{totals.f}g</div>
          </div>
        </div>
      </div>
      <div className="mt-4 pt-3 border-t border-line flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-1.5">
            <Droplet className="w-4 h-4 flex-shrink-0 self-center text-sky-300" fill="currentColor" aria-hidden="true" />
            <span className="font-display text-[26px] leading-none tabular-nums">{waterCups}</span>
            <span className="text-sm text-zinc-400">/ {WATER_CUPS_GOAL} cups water</span>
          </div>
          <div className="flex gap-1 mt-2" aria-hidden="true">
            {waterDots.map((on, i) => (
              <div key={i} className={`h-2 flex-1 max-w-[14px] rounded-sm -skew-x-[14deg] ${on ? "bg-sky-300" : "bg-ink-700"}`} />
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button onClick={() => setWaterCups(Math.max(0, waterCups - 1))} disabled={waterCups === 0} aria-label="One less cup of water" className="press w-11 h-11 rounded-full bg-ink-800 border border-line hover:bg-ink-700 flex items-center justify-center text-white disabled:opacity-30"><Minus className="w-4 h-4" /></button>
          <button onClick={() => setWaterCups(waterCups + 1)} aria-label="Add a cup of water" className="press w-11 h-11 rounded-full bg-brand hover:bg-brand-deep flex items-center justify-center text-white"><Plus className="w-4 h-4" /></button>
        </div>
      </div>
      <p className="mt-3 text-[13px] leading-snug text-zinc-400">{HYDRATION_TIP}</p>
    </div>
  );
};
// Dark-theme tints for the post-meal feeling chips (same four feelings and
// hues as FEELING_COLOR in shared.jsx, readable on ink backgrounds).
const FEELING_CHIP = {
  Sluggish: "bg-red-500/20 border-red-400 text-red-200",
  OK: "bg-amber-500/20 border-amber-400 text-amber-200",
  Good: "bg-emerald-500/20 border-emerald-400 text-emerald-200",
  Energized: "bg-sky-500/20 border-sky-400 text-sky-200",
};
const FEELING_TEXT = { Sluggish: "text-red-300", OK: "text-amber-300", Good: "text-emerald-300", Energized: "text-sky-300" };
export const DEFAULT_NUTRITION_CATEGORIES = ["Breakfast", "Lunch", "Dinner", "Snacks", "Pre-Game", "Post-Game"];

// Default a freshly logged item to whichever standard meal slot the current
// time falls into. Players can override in the manual form before saving.
export const timeOfDayCategory = () => {
  const h = new Date().getHours();
  if (h < 11) return "Breakfast";
  if (h < 15) return "Lunch";
  if (h < 21) return "Dinner";
  return "Snacks";
};

export const TargetBar = ({ label, value, goal, unit }) => {
  const pct = goal ? Math.min(100, Math.round((value / goal) * 100)) : 0;
  return (
    <div>
      <div className="flex justify-between items-baseline text-[13px] font-medium text-zinc-400 mb-1.5"><span>{label}</span><span><span className="font-display text-[20px] leading-none text-white tabular-nums">{value}</span> / {goal} {unit}</span></div>
      <div className="h-2 rounded-full bg-ink-800 overflow-hidden"><div className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-emerald-400" : "bg-brand-bright"}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
};

// The player's OWN daily goal (calories + protein, optional). No coach sets
// it — the player sets it for themselves if they want to, and it lives in
// their private food-log area (logs/{uid}/goals/main). The hero bars and the
// Today checklist show progress against this goal when one is set.
const LOW_CAL_WARN = 1800;
const splitList = (t) => String(t || "").split(",").map((x) => x.trim()).filter(Boolean);
const splitLines = (t, commaFallback = false) => {
  const str = String(t || "");
  if (commaFallback && !str.includes("\n")) return splitList(str);
  return str.split("\n").map((x) => x.trim()).filter(Boolean);
};
export const MyNutritionGoalSection = ({ goal, totals = { cal: 0, protein: 0 }, onSave, onClear }) => {
  const [open, setOpen] = useState(false);
  const [cal, setCal] = useState("");
  const [protein, setProtein] = useState("");
  const [busy, setBusy] = useState(false);
  const hasGoal = goal && (goal.cal > 0 || goal.protein > 0);

  const startEdit = () => {
    setCal(goal?.cal ? String(goal.cal) : "");
    setProtein(goal?.protein ? String(goal.protein) : "");
    setOpen(true);
  };
  const calNum = Number(cal) || 0;
  const proteinNum = Number(protein) || 0;
  // Guardrails for teen athletes (RED-S / under-fuelling risk): warn on very
  // low calorie goals and on protein far outside the sports-nutrition range.
  const lowCal = calNum > 0 && calNum < LOW_CAL_WARN;
  const oddProtein = proteinNum > 0 && (proteinNum < 50 || proteinNum > 250);
  const save = async () => {
    if (!cal && !protein) return;
    if (lowCal && !confirm(`${calNum} calories is very low for a teen athlete — most need 2,400–3,500+ on training days. Under-eating hurts speed, recovery and growth, and raises injury risk. Save anyway?`)) return;
    setBusy(true);
    try {
      await onSave({ cal, protein });
      setOpen(false);
    } catch (e) {
      toast("Couldn't save goal — " + (e.message || ""));
    } finally {
      setBusy(false);
    }
  };
  const clear = async () => {
    if (!confirm("Clear your daily goal?")) return;
    try { await onClear(); setOpen(false); } catch (e) { toast("Couldn't clear — " + (e.message || "")); }
  };

  return (
    <div className="px-5">
      <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-[22px] leading-none text-white">My daily goal</h3>
          {hasGoal && !open && (
            <div className="flex gap-1.5">
              <button onClick={startEdit} className="press min-h-11 text-sm font-semibold px-3.5 rounded-xl bg-ink-800 border border-line text-white">Edit</button>
              <button onClick={clear} className="press min-h-11 text-sm font-semibold px-3.5 rounded-xl bg-ink-800 border border-line text-zinc-300">Clear</button>
            </div>
          )}
        </div>
        {hasGoal && !open ? (
          <div className="space-y-2">
            {goal.cal > 0 && <TargetBar label="Calories" value={totals.cal} goal={goal.cal} unit="kcal" />}
            {goal.protein > 0 && <TargetBar label="Protein" value={totals.protein} goal={goal.protein} unit="g" />}
            <p className="text-xs text-zinc-400">Your goal is just for you — coaches don't set it.</p>
          </div>
        ) : open ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="0" inputMode="numeric" value={cal} onChange={(e) => setCal(e.target.value)} placeholder="Calories" aria-label="Daily calories" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
              <input type="number" min="0" inputMode="numeric" value={protein} onChange={(e) => setProtein(e.target.value)} placeholder="Protein g" aria-label="Daily protein in grams" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            </div>
            {lowCal && (
              <p className="text-xs font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/40 rounded-xl px-3 py-2 leading-snug">That's very low for a teen athlete. Most players need 2,400–3,500+ kcal on training days. Talk to your coach, trainer or a dietitian before eating less.</p>
            )}
            {oddProtein && (
              <p className="text-xs font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/40 rounded-xl px-3 py-2 leading-snug">Most athletes need about 0.5–0.9 g of protein per lb of bodyweight (1.2–2.0 g/kg) — roughly 70–160 g a day.</p>
            )}
            <p className="text-xs text-zinc-400 leading-snug">Guide for teen soccer players: calories 2,400–3,500+ on training days (more if you're growing fast or play two sports); protein 1.2–2.0 g per kg bodyweight (a 150 lb player ≈ 80–135 g), spread across meals.</p>
            <div className="flex gap-2">
              <button onClick={save} disabled={busy || (!cal && !protein)} className="press flex-1 min-h-11 rounded-xl text-sm font-semibold text-white disabled:opacity-40 bg-brand hover:bg-brand-deep">{busy ? "Saving…" : "Save goal"}</button>
              <button onClick={() => setOpen(false)} className="press min-h-11 px-4 rounded-xl text-sm font-semibold bg-ink-800 border border-line text-white">Cancel</button>
            </div>
          </div>
        ) : (
          <div>
            <p className="text-sm text-zinc-400 leading-snug">No goal set. It's optional: set your own daily calories and protein if you want a number to aim for.</p>
            <button onClick={startEdit} className="press mt-3 w-full min-h-11 rounded-xl text-sm font-semibold text-white bg-ink-800 border border-line hover:bg-ink-700">Set my goal</button>
          </div>
        )}
      </div>
    </div>
  );
};


// Full recipe: ingredients with amounts, steps, servings, when to eat it,
// allergens and a whole-food swap for protein-powder recipes.
export const RecipeDetails = ({ m }) => (
  <div className="mt-3 pt-3 border-t border-line space-y-3 text-sm text-zinc-200 leading-snug">
    {(m.servings || m.timing) && (
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-zinc-400">
        {m.servings ? <span><b className="text-zinc-200">Serves:</b> {m.servings}</span> : null}
        {m.timing ? <span><b className="text-zinc-200">When:</b> {m.timing}</span> : null}
      </div>
    )}
    {m.ingredients && m.ingredients.length > 0 && (
      <div>
        <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Ingredients</div>
        <ul className="list-disc marker:text-brand-bright pl-4 space-y-1">{m.ingredients.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </div>
    )}
    {m.steps && m.steps.length > 0 && (
      <div>
        <div className="text-[13px] font-semibold text-zinc-400 mb-1.5">Steps</div>
        <ol className="list-decimal marker:text-brand-text marker:font-semibold pl-5 space-y-1.5">{m.steps.map((x, i) => <li key={i}>{x}</li>)}</ol>
      </div>
    )}
    {m.swap && (
      <div className="rounded-xl bg-sky-500/15 border border-sky-500/30 px-3 py-2 text-xs text-sky-300 leading-snug"><b>Food-first swap:</b> {m.swap}</div>
    )}
    {m.allergens && m.allergens.length > 0 && (
      <div className="text-xs text-amber-300"><b>Contains:</b> {m.allergens.join(", ")}</div>
    )}
  </div>
);

export const NutritionPage = ({ user, recipes, addRecipe, updateRecipe, deleteRecipe, importRecipes, seedRecipes, categories, addCategory, logged, addLog, updateLog, deleteLog, waterCups, setWaterCups, myNutritionGoal, myNutritionTotals, saveMyNutritionGoal, clearMyNutritionGoal, savedFoods = [], addSavedFood, deleteSavedFood }) => {
  const isAdmin = user.role === "admin";
  // Union of premade defaults + admin's custom categories. Defaults are
  // always available so the UI is never empty and players have a sane set
  // to file food into on day one.
  const effectiveCategories = useMemo(() => {
    const seen = new Set();
    const out = [];
    [...DEFAULT_NUTRITION_CATEGORIES, ...categories].forEach((c) => {
      if (c && !seen.has(c)) { seen.add(c); out.push(c); }
    });
    return out;
  }, [categories]);
  const [catPref, setCat] = useState(effectiveCategories[0] || "Breakfast");
  const cat = effectiveCategories.includes(catPref) ? catPref : (effectiveCategories[0] || catPref);
  const [sub, setSub] = useState(null);
  // Food-type sub-category filter within the active meal category (e.g. Lunch →
  // "Fish & Seafood"). null = "All". A stale pick (from another category) simply
  // resolves back to "All" via `activeSub` below — no reset effect needed.
  const [subCat, setSubCat] = useState(null);
  const [openRecipe, setOpenRecipe] = useState(null);
  const [manual, setManual] = useState({ name: "", cat: timeOfDayCategory(), cal: "", p: "", c: "", f: "" });
  const [showManual, setShowManual] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState("");
  // Status note for the log form (barcode lookups) — shown as a banner above
  // the manual entry fields. (Food photo AI was removed — no photo flow.)
  const [formState, setFormState] = useState("idle"); // idle | uploading | done | error
  const [formNote, setFormNote] = useState("");
  // Barcode scanner — html5-qrcode + Open Food Facts lookup.
  const [scannerOpen, setScannerOpen] = useState(false);

  const handleBarcode = async (code) => {
    setScannerOpen(false);
    setShowManual(true);
    setFormState("uploading");
    setFormNote(`Looking up ${code}…`);
    try {
      const data = await lookupBarcode(code);
      applyPer100(data.name || `Product ${code}`, data);
      setFormNote(`Open Food Facts · values per 100g — set the amount you ate below.`);
      setFormState("done");
    } catch (e) {
      setFormState("error");
      setFormNote(e.message || "Barcode lookup failed");
    }
  };

  const pickedName = useRef("");
  const searchQuery = showManual ? manual.name.trim() : "";
  const searchActive = searchQuery.length >= 2;
  useEffect(() => {
    if (!searchActive) return;
    // Picking a result fills in the name: don't search again for it.
    if (searchQuery === pickedName.current) return;
    const q = searchQuery;
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      // Open Food Facts (packaged foods, instant) and USDA (whole foods, via
      // a server function — a second or two) run at once. Results show as
      // each source answers, USDA first in the list, de-duped by name.
      const bySource = { usda: [], off: [] };
      const errors = [];
      const show = () => {
        const merged = [];
        const seen = new Set();
        [...bySource.usda, ...bySource.off].forEach((r) => {
          const key = (r.name || "").toLowerCase();
          if (!key || seen.has(key)) return;
          seen.add(key);
          merged.push(r);
        });
        setSearchResults(merged.slice(0, 16));
      };
      const run = (src, p) => p.then((rows) => { if (!ctl.signal.aborted) { bySource[src] = rows || []; show(); } })
        .catch((e) => { if (e?.name !== "AbortError") errors.push(e); });
      const tasks = [run("off", searchProducts(q, ctl.signal))];
      if (usdaAvailable()) tasks.push(run("usda", searchFoods(q, ctl.signal)));
      await Promise.all(tasks);
      if (ctl.signal.aborted) return;
      setSearchErr(!bySource.usda.length && !bySource.off.length && errors.length ? (errors[0]?.message || "search failed") : "");
      setSearching(false);
    }, 300);
    return () => { clearTimeout(timer); ctl.abort(); setSearching(false); };
  }, [searchQuery, searchActive]);
  // Search and barcode results are per 100 g. Keep the base values and let
  // the player enter the amount they actually ate; macros scale from it.
  const [per100, setPer100] = useState(null); // { cal, p, c, f } | null
  const [grams, setGrams] = useState("100");
  const scaled = (base, g) => {
    const k = (Number(g) || 0) / 100;
    return {
      cal: String(Math.round((Number(base.cal) || 0) * k)),
      p: String(Math.round((Number(base.p) || 0) * k)),
      c: String(Math.round((Number(base.c) || 0) * k)),
      f: String(Math.round((Number(base.f) || 0) * k)),
    };
  };
  const applyPer100 = (name, base) => {
    setPer100(base);
    setGrams("100");
    setManual((m) => ({ ...m, name, ...scaled(base, 100) }));
  };
  const changeGrams = (g) => {
    setGrams(g);
    if (per100) setManual((m) => ({ ...m, ...scaled(per100, g) }));
  };
  const pickFood = (r) => {
    pickedName.current = String(r.name || "").trim();
    applyPer100(r.name, r);
    setSearchResults([]);
  };
  // admin recipe management
  const [mode, setMode] = useState("single");
  const [single, setSingle] = useState({ name: "", cat: categories[0] || "Breakfast", sub: "", cal: "", p: "", c: "", f: "", prep: "", ingredients: "", steps: "", tags: "", allergens: "" });
  const [seeding, setSeeding] = useState(false);
  const runSeedRecipes = async () => {
    if (!seedRecipes || seeding) return;
    setSeeding(true);
    setImportMsg("");
    try {
      const { added, skipped } = await seedRecipes();
      setImportMsg(added ? `Added ${added} starter recipe${added === 1 ? "" : "s"}${skipped ? ` · ${skipped} already existed` : ""}.` : "All starter recipes are already added.");
    } catch (e) {
      setImportMsg("Couldn't add starter recipes — " + (e.message || "check Firestore rules."));
    } finally {
      setSeeding(false);
    }
  };
  const [editingRecipeId, setEditingRecipeId] = useState(null);
  const [csvText, setCsvText] = useState("");
  const [newCat, setNewCat] = useState("");
  const [importMsg, setImportMsg] = useState("");
  const inCat = recipes.filter((m) => m.cat === cat);
  // Food-type sub-categories present in this meal category (recipes without a
  // `sub` fall under "Other" so nothing is hidden). Only shown when there's more
  // than one, so simple libraries stay clean.
  const subCats = useMemo(() => {
    const seen = [];
    inCat.forEach((m) => { const s = m.sub || "Other"; if (!seen.includes(s)) seen.push(s); });
    return seen;
  }, [inCat]);
  // A sub pick only applies if it exists in the current category, so switching
  // meal categories cleanly falls back to "All" without a reset effect.
  const activeSub = subCat && subCats.includes(subCat) ? subCat : null;
  const filtered = activeSub ? inCat.filter((m) => (m.sub || "Other") === activeSub) : inCat;
  const todayKey = formatDayKey(new Date());
  const todayLogs = logged.filter((l) => formatDayKey(l.createdAt) === todayKey);
  const totals = todayLogs.reduce((a, l) => ({ cal: a.cal + (l.cal || 0), p: a.p + (l.p || 0), c: a.c + (l.c || 0), f: a.f + (l.f || 0) }), { cal: 0, p: 0, c: 0, f: 0 });
  const streak = computeStreak(logged);
  // Group today's log by the categorical bucket the user (or recipe) picked
  // when logging. Falls back to the time-of-day bucket for older entries
  // that pre-date the `cat` field, so existing data isn't orphaned.
  const todayByCat = useMemo(() => {
    const map = {};
    todayLogs.forEach((l) => {
      const c = l.cat || mealBucket(l.createdAt) || "Other";
      (map[c] = map[c] || []).push(l);
    });
    return map;
  }, [todayLogs]);
  const catOrder = useMemo(() => {
    const present = Object.keys(todayByCat);
    const known = effectiveCategories.filter((c) => present.includes(c));
    const extras = present.filter((c) => !effectiveCategories.includes(c));
    return [...known, ...extras];
  }, [todayByCat, effectiveCategories]);

  const nowTime = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const log = (m) => addLog({ name: m.name, cat: m.cat || timeOfDayCategory(), cal: m.cal || 0, p: m.p || 0, c: m.c || 0, f: m.f || 0, time: nowTime(), feeling: null }).then(() => toast(`Logged: ${m.name}`, "success"), (e) => toast("Couldn't log — " + e.message));

  // Quick-add: one-tap re-log a saved or recent food.
  const quickLog = async (m) => {
    try { await addLog({ name: m.name, cat: timeOfDayCategory(), cal: Number(m.cal) || 0, p: Number(m.p) || 0, c: Number(m.c) || 0, f: Number(m.f) || 0, time: nowTime(), feeling: null }); toast(`Logged ${m.name}`); }
    catch (e) { toast("Couldn't log — " + (e.message || "")); }
  };
  // Load a food into the manual form so the portion can be tweaked before logging.
  const fillFromFood = (m) => {
    setManual({ name: m.name || "", cat: manual.cat || timeOfDayCategory(), cal: m.cal != null ? String(m.cal) : "", p: m.p != null ? String(m.p) : "", c: m.c != null ? String(m.c) : "", f: m.f != null ? String(m.f) : "" });
    setSearchResults([]);
    // This food has its own numbers: drop the per-100 g base of whatever was
    // searched before, or changing grams would overwrite it with that food's.
    setPer100(null);
    setGrams("100");
    setShowManual(true);
  };
  const isSaved = (name) => (savedFoods || []).some((s) => (s.name || "").toLowerCase() === (name || "").toLowerCase());
  const saveFood = async (m) => {
    const name = (m.name || "").trim();
    if (!name || !addSavedFood) return;
    if (isSaved(name)) { toast(`${name} is already saved`); return; }
    try { await addSavedFood({ name, cal: Number(m.cal) || 0, p: Number(m.p) || 0, c: Number(m.c) || 0, f: Number(m.f) || 0 }); toast(`Saved ${name}`); }
    catch (e) { toast("Couldn't save — " + (e.message || "")); }
  };
  // Recent distinct foods from the log (most-recent first), for quick re-logging.
  const recentFoods = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const l of logged || []) {
      const key = (l.name || "").trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ name: l.name, cal: l.cal || 0, p: l.p || 0, c: l.c || 0, f: l.f || 0 });
      if (out.length >= 12) break;
    }
    return out;
  }, [logged]);
  const addManual = async () => {
    if (!manual.name.trim()) return;
    try {
      await addLog({
        name: manual.name.trim(),
        cat: manual.cat || timeOfDayCategory(),
        cal: Math.max(0, Math.round(Number(manual.cal) || 0)),
        p: Math.max(0, Math.round(Number(manual.p) || 0)),
        c: Math.max(0, Math.round(Number(manual.c) || 0)),
        f: Math.max(0, Math.round(Number(manual.f) || 0)),
        time: nowTime(),
        feeling: null,
        custom: true,
      });
      setManual({ name: "", cat: timeOfDayCategory(), cal: "", p: "", c: "", f: "" });
      setPer100(null);
      setGrams("100");
      setSearchResults([]);
      setFormState("idle");
      setFormNote("");
      setShowManual(false);
    } catch (e) {
      toast("Couldn't add — " + e.message);
    }
  };
  const rate = (logId, feeling) => updateLog(logId, { feeling }).catch(reportError("Couldn't save the rating"));
  const removeLog = (logId) => deleteLog(logId).catch(reportError("Couldn't remove the entry"));
  // Fix a logged entry (name / calories / macros).
  const [editLog, setEditLog] = useState(null);
  const saveEditLog = () => {
    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    updateLog(editLog.id, { name: String(editLog.name || "").trim() || "Food", cal: n(editLog.cal), p: n(editLog.p), c: n(editLog.c), f: n(editLog.f) })
      .then(() => { toast("Entry updated.", "success"); setEditLog(null); }, reportError("Couldn't save the entry"));
  };
  // Earlier days (from the recent entries already loaded), newest first.
  const [openDay, setOpenDay] = useState("");
  const pastDays = useMemo(() => {
    const by = new Map();
    for (const l of logged || []) {
      const k = formatDayKey(l.createdAt);
      if (!k || k === todayKey) continue;
      if (!by.has(k)) by.set(k, { key: k, when: l.createdAt?.toDate ? l.createdAt.toDate() : null, items: [], cal: 0, p: 0, c: 0, f: 0 });
      const d = by.get(k); d.items.push(l); d.cal += l.cal || 0; d.p += l.p || 0; d.c += l.c || 0; d.f += l.f || 0;
    }
    return [...by.values()].sort((a, b) => (b.when?.getTime() || 0) - (a.when?.getTime() || 0)).slice(0, 30);
  }, [logged, todayKey]);

  const addSingle = async () => {
    if (!single.name.trim()) return;
    const name = single.name.trim();
    const targetCat = single.cat || "Other";
    try {
      if (targetCat && !categories.includes(targetCat)) await addCategory(targetCat);
      const data = {
        name, cat: targetCat,
        sub: (single.sub || "").trim(),
        cal: Number(single.cal) || 0,
        p: Number(single.p) || 0,
        c: Number(single.c) || 0,
        f: Number(single.f) || 0,
        prep: single.prep || "—",
        // One ingredient per line (a single line with commas still splits on commas).
        ingredients: splitLines(single.ingredients, true),
        steps: splitLines(single.steps),
        tags: splitList(single.tags),
        allergens: splitList(single.allergens),
      };
      if (editingRecipeId) {
        await updateRecipe(editingRecipeId, data);
        setImportMsg(`Updated "${name}".`);
        setEditingRecipeId(null);
      } else {
        await addRecipe(data);
        setImportMsg(`Added "${name}" to ${targetCat}.`);
      }
      setSingle({ name: "", cat: targetCat, sub: single.sub, cal: "", p: "", c: "", f: "", prep: "", ingredients: "", steps: "", tags: "", allergens: "" });
    } catch (e) {
      setImportMsg("Couldn't save recipe — " + (e.message || "check Firestore rules."));
    }
  };
  const startEditRecipe = (r) => {
    setEditingRecipeId(r.id);
    setSingle({
      name: r.name || "",
      cat: r.cat || categories[0] || "Breakfast",
      sub: r.sub || "",
      cal: String(r.cal || ""),
      p: String(r.p || ""),
      c: String(r.c || ""),
      f: String(r.f || ""),
      prep: r.prep || "",
      ingredients: (r.ingredients || []).join("\n"),
      steps: (r.steps || []).join("\n"),
      tags: (r.tags || []).join(", "),
      allergens: (r.allergens || []).join(", "),
    });
    setSub("manage");
    setMode("single");
    setImportMsg("");
  };
  const removeRecipe = (id) => {
    if (!confirm("Delete this recipe?")) return;
    deleteRecipe(id).catch((e) => toast("Couldn't delete — " + e.message));
  };
  const submitCategory = async () => {
    const c = newCat.trim();
    if (!c || categories.includes(c)) return;
    try {
      await addCategory(c);
      setImportMsg(`Added category "${c}".`);
      setNewCat("");
    } catch (e) {
      setImportMsg("Couldn't add category — " + (e.message || "check Firestore rules."));
    }
  };
  const doImport = async () => {
    const parsed = parseRecipeCSV(csvText);
    if (!parsed.length) { setImportMsg("No valid rows found — check the format."); return; }
    const newCats = [...new Set(parsed.map((r) => r.cat))].filter((c) => c && !categories.includes(c));
    try {
      for (const c of newCats) await addCategory(c);
      await importRecipes(parsed);
      setImportMsg(`Imported ${parsed.length} recipe${parsed.length === 1 ? "" : "s"}${newCats.length ? `, added ${newCats.length} new categor${newCats.length === 1 ? "y" : "ies"}` : ""}.`);
      setCsvText("");
    } catch (e) {
      setImportMsg("Couldn't import — " + (e.message || "check Firestore rules."));
    }
  };

  if (sub === "manage") {
    return (
      <div className="px-5 pt-5 pb-4 space-y-5">
        <button onClick={() => { setSub(null); setImportMsg(""); }} className="press min-h-11 -ml-1 pr-2 text-sm font-medium text-zinc-400 hover:text-white flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> Back to Nutrition</button>
        <div><h2 className="font-display text-[32px] leading-none text-white">Manage recipes</h2><p className="text-sm text-zinc-400 mt-1.5">{recipes.length} recipes · {categories.length} categories</p></div>

        <div className="bg-ink-850 rounded-full p-1 flex border border-line">
          {[["single", "Add one"], ["sheet", "From a sheet"], ["category", "Category"]].map(([id, lbl]) => (
            <button key={id} onClick={() => { setMode(id); setImportMsg(""); }} className={`press flex-1 min-h-11 text-sm font-semibold rounded-full ${mode === id ? "bg-brand text-white" : "text-zinc-400 hover:text-white"}`}>{lbl}</button>
          ))}
        </div>

        {importMsg && <div className="rounded-xl px-3 py-2.5 text-sm font-medium flex items-center gap-1.5 bg-ink-850 border border-line text-zinc-200"><Check className="w-3.5 h-3.5" />{importMsg}</div>}

        {seedRecipes && (
          <div className="bg-ink-850 rounded-2xl p-4 border border-line flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 bg-ink-800 border border-line"><Apple className="w-4 h-4 text-brand-text" /></div>
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-semibold text-white">Add starter recipes</div>
              <div className="text-xs text-zinc-400 leading-snug mt-0.5">132 recipes across every meal, by food type — including simple school-lunch picks (5 ingredients or less). Skips ones you already have.</div>
            </div>
            <button onClick={runSeedRecipes} disabled={seeding} className="press flex-shrink-0 min-h-11 text-sm font-semibold px-4 rounded-xl text-white disabled:opacity-50 bg-brand hover:bg-brand-deep">{seeding ? "Adding…" : "Add"}</button>
          </div>
        )}

        {mode === "single" && (
          <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-2">
            <input value={single.name} onChange={(e) => setSingle({ ...single, name: e.target.value })} placeholder="Recipe name" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <div className="grid grid-cols-2 gap-2">
              <select value={single.cat} onChange={(e) => setSingle({ ...single, cat: e.target.value })} className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]">{effectiveCategories.map((c) => <option key={c}>{c}</option>)}</select>
              <input list="recipe-subs" value={single.sub} onChange={(e) => setSingle({ ...single, sub: e.target.value })} placeholder="Food type (e.g. Poultry)" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
              <datalist id="recipe-subs">{[...new Set(recipes.map((r) => r.sub).filter(Boolean))].map((s) => <option key={s} value={s} />)}</datalist>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[["cal", "Cal"], ["p", "Protein"], ["c", "Carbs"], ["f", "Fat"]].map(([k, lbl]) => (
                <input key={k} type="number" value={single[k]} onChange={(e) => setSingle({ ...single, [k]: e.target.value })} placeholder={lbl} className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center" />
              ))}
            </div>
            <input value={single.prep} onChange={(e) => setSingle({ ...single, prep: e.target.value })} placeholder="Prep time (e.g. 15 min)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <textarea rows={4} value={single.ingredients} onChange={(e) => setSingle({ ...single, ingredients: e.target.value })} placeholder="Ingredients — one per line (e.g. 4 oz chicken breast)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <textarea rows={4} value={single.steps} onChange={(e) => setSingle({ ...single, steps: e.target.value })} placeholder="Steps — one per line" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <input value={single.tags} onChange={(e) => setSingle({ ...single, tags: e.target.value })} placeholder="Tags, comma-separated (vegetarian, gluten-free, nut-free…)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <input value={single.allergens} onChange={(e) => setSingle({ ...single, allergens: e.target.value })} placeholder="Allergens, comma-separated (milk, eggs, wheat…)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
            <button onClick={addSingle} className="w-full min-h-11 press rounded-xl text-sm font-semibold text-white bg-brand hover:bg-brand-deep">{editingRecipeId ? "Save changes" : "Add recipe"}</button>
            {editingRecipeId && (
              <button onClick={() => { setEditingRecipeId(null); setSingle({ name: "", cat: single.cat, sub: "", cal: "", p: "", c: "", f: "", prep: "", ingredients: "", steps: "", tags: "", allergens: "" }); setImportMsg(""); }} className="press w-full min-h-11 rounded-xl text-sm font-semibold text-white bg-ink-800 border border-line">Cancel edit</button>
            )}
          </div>
        )}

        {mode === "sheet" && (
          <div className="space-y-3">
            <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-2">
              <div className="text-sm font-semibold text-zinc-200">Paste rows from a spreadsheet, or upload a .csv</div>
              <textarea value={csvText} onChange={(e) => setCsvText(e.target.value)} rows={6} placeholder={CSV_TEMPLATE} className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-sm font-mono" />
              <div className="flex gap-2">
                <label className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white text-center cursor-pointer flex items-center justify-center">
                  Upload CSV
                  <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => setCsvText(String(r.result)); r.readAsText(f); }} />
                </label>
                <button onClick={() => setCsvText(CSV_TEMPLATE)} className="flex-1 min-h-11 press rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white">Fill example</button>
              </div>
              <button onClick={doImport} className="w-full min-h-11 press rounded-xl text-sm font-semibold text-white bg-brand hover:bg-brand-deep">Import recipes</button>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed px-1">Columns: name, category, calories, protein, carbs, fat, prep. New categories are created automatically. The header row is optional.</p>
          </div>
        )}

        {mode === "category" && (
          <div className="space-y-3">
            <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-2">
              <input value={newCat} onChange={(e) => setNewCat(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitCategory()} placeholder="New category (e.g. Pre-Game)" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
              <button onClick={submitCategory} className="w-full min-h-11 press rounded-xl text-sm font-semibold text-white bg-brand hover:bg-brand-deep">Add category</button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((c) => <span key={c} className="text-sm font-medium px-3 py-1.5 rounded-full bg-ink-850 border border-line text-zinc-200">{c}</span>)}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (sub === "log") {
    return (
      <div className="px-5 pt-5 pb-4 space-y-5">
        <button onClick={() => setSub(null)} className="press min-h-11 -ml-1 pr-2 text-sm font-medium text-zinc-400 hover:text-white flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> Back to Meals</button>
        <NutritionHero totals={totals} goal={myNutritionGoal} streak={streak} waterCups={waterCups} setWaterCups={setWaterCups} />

        <button onClick={() => setShowManual(!showManual)} className="w-full min-h-11 press rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-1.5 bg-brand hover:bg-brand-deep">
          <Plus className="w-3.5 h-3.5" /> Log food
        </button>
        <button onClick={() => setScannerOpen(true)} className="w-full min-h-11 press rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 bg-ink-800 border border-line text-white">
          <ScanLine className="w-3.5 h-3.5" /> Scan a barcode
        </button>
        {scannerOpen && <BarcodeScannerModal onClose={() => setScannerOpen(false)} onScan={handleBarcode} />}

        {/* Quick add — one tap re-logs a saved or recent food. */}
        {(savedFoods.length > 0 || recentFoods.length > 0) && (
          <div className="space-y-3">
            {savedFoods.length > 0 && (
              <div>
                <p className="text-[13px] font-semibold text-zinc-400 mb-1.5 px-1 flex items-center gap-1"><Star className="w-3 h-3 text-brand-text" /> Saved foods</p>
                <div className="flex flex-wrap gap-1.5">
                  {savedFoods.map((s) => (
                    <div key={s.id} className="flex items-center rounded-full border border-line overflow-hidden bg-ink-850">
                      <button onClick={() => quickLog(s)} aria-label={`Log ${s.name}, ${s.cal} calories`} className="min-h-11 pl-3.5 pr-2 text-left hover:bg-ink-800">
                        <span className="text-sm font-semibold text-zinc-100">{s.name}</span>
                        <span className="text-xs text-zinc-400 ml-1.5">{s.cal} cal</span>
                      </button>
                      <button onClick={() => fillFromFood(s)} aria-label={`Change the portion of ${s.name} before logging`} className="w-11 min-h-11 flex items-center justify-center text-zinc-400 hover:text-white border-l border-line"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => { if (confirm(`Remove "${s.name}" from saved foods?`)) Promise.resolve(deleteSavedFood(s.id)).catch(reportError("Couldn't remove it")); }} aria-label={`Remove ${s.name} from saved foods`} className="w-11 min-h-11 flex items-center justify-center text-zinc-400 hover:text-red-400 border-l border-line"><X className="w-3.5 h-3.5" /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {recentFoods.length > 0 && (
              <div>
                <p className="text-[13px] font-semibold text-zinc-400 mb-1.5 px-1 flex items-center gap-1"><Clock className="w-3 h-3" /> Recent</p>
                <div className="flex flex-wrap gap-1.5">
                  {recentFoods.map((r, i) => (
                    <div key={i} className="flex items-center rounded-full border border-line overflow-hidden bg-ink-850">
                      <button onClick={() => quickLog(r)} aria-label={`Log ${r.name}, ${r.cal} calories`} className="min-h-11 pl-3.5 pr-2 text-left hover:bg-ink-800">
                        <span className="text-sm font-semibold text-zinc-100">{r.name}</span>
                        <span className="text-xs text-zinc-400 ml-1.5">{r.cal} cal</span>
                      </button>
                      <button onClick={() => saveFood(r)} aria-label={isSaved(r.name) ? `${r.name} is saved` : `Save ${r.name}`} aria-pressed={isSaved(r.name)} className={`w-11 min-h-11 flex items-center justify-center border-l border-line ${isSaved(r.name) ? "text-brand-text" : "text-zinc-400 hover:text-white"}`}><Star className="w-3.5 h-3.5" fill={isSaved(r.name) ? "currentColor" : "none"} /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {showManual && (
          <div className="bg-ink-850 rounded-2xl p-4 border border-line space-y-2">
            {formState !== "idle" && (
              <div role="status" className={`rounded-xl px-3 py-2.5 text-sm font-medium flex items-start gap-2 border ${formState === "error" ? "bg-red-500/15 border-red-500/40 text-red-200" : formState === "done" ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200" : "bg-ink-800 border-line text-zinc-200"}`}>
                {formState === "uploading" && <Clock className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-zinc-400" />}
                {formState === "done" && <Check className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />}
                {formState === "error" && <X className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />}
                <span className="leading-snug">{formNote}</span>
                {formState !== "uploading" && (
                  <button onClick={() => { setFormState("idle"); setFormNote(""); }} className="ml-auto -my-2 -mr-2 w-9 h-9 flex items-center justify-center opacity-70 hover:opacity-100 flex-shrink-0" aria-label="Dismiss"><X className="w-3.5 h-3.5" /></button>
                )}
              </div>
            )}
            <div className="relative">
              <input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} placeholder="Search foods or type your own…" aria-label="Food name or search" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
              {searching && searchActive && <span className="absolute right-3 top-1/2 -translate-y-1/2 w-16" role="status" aria-label="Searching"><SkelLine w="100%" h={8} /></span>}
            </div>
            {searchErr && <p className="text-xs text-red-400 font-medium px-1">{searchErr}</p>}
            {searchActive && searchResults.length > 0 && (
              <ul className="max-h-56 overflow-y-auto rounded-xl border border-line bg-ink-800 divide-y divide-line">
                {searchResults.map((r) => (
                  <li key={r.fdcId || r.barcode || r.name}>
                    <button type="button" onClick={() => pickFood(r)} className="w-full min-h-11 text-left px-3 py-2 hover:bg-ink-700">
                      <div className="text-sm font-semibold text-white leading-tight">{r.name}</div>
                      <div className="text-xs text-zinc-400 mt-0.5">{r.cal} kcal · P {r.p}g · C {r.c}g · F {r.f}g <span className="text-zinc-400">(per 100g)</span></div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <select value={manual.cat} onChange={(e) => setManual({ ...manual, cat: e.target.value })} aria-label="Meal" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]">
              {effectiveCategories.map((c) => <option key={c}>{c}</option>)}
            </select>
            {per100 && (
              <label className="flex flex-wrap items-center gap-2 text-sm text-zinc-300">
                <span className="font-semibold">Amount eaten</span>
                <input type="number" min="0" value={grams} onChange={(e) => changeGrams(e.target.value)} className="w-20 bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2 text-sm tabular-nums" />
                <span>g</span>
                <span className="text-xs text-zinc-400">(values scale from per-100 g)</span>
              </label>
            )}
            <div className="grid grid-cols-2 gap-2"><input type="number" min="0" value={manual.cal} onChange={(e) => setManual({ ...manual, cal: e.target.value })} placeholder="Calories" aria-label="Calories" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" /><input type="number" min="0" value={manual.p} onChange={(e) => setManual({ ...manual, p: e.target.value })} placeholder="Protein g" aria-label="Protein in grams" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" /></div>
            <div className="grid grid-cols-2 gap-2"><input type="number" min="0" value={manual.c} onChange={(e) => setManual({ ...manual, c: e.target.value })} placeholder="Carbs g" aria-label="Carbs in grams" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" /><input type="number" min="0" value={manual.f} onChange={(e) => setManual({ ...manual, f: e.target.value })} placeholder="Fat g" aria-label="Fat in grams" className="bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" /></div>
            <div className="flex gap-2">
              <button onClick={() => saveFood(manual)} disabled={!manual.name.trim()} title="Save to favorites" className="press min-h-11 px-4 rounded-xl text-sm font-semibold bg-ink-800 border border-line text-white flex items-center gap-1.5 disabled:opacity-40"><Star className={`w-3.5 h-3.5 ${isSaved(manual.name) ? "text-brand-text" : ""}`} fill={isSaved(manual.name) ? "currentColor" : "none"} /> Save</button>
              <button onClick={addManual} className="flex-1 min-h-11 press rounded-xl text-sm font-semibold text-white bg-brand hover:bg-brand-deep">Add to log</button>
            </div>

          </div>
        )}

        <div>
          <h3 className="font-display text-[24px] leading-none text-white mb-3 px-1">Today's log</h3>
          {todayLogs.length === 0 ? (
            <p className="text-sm text-zinc-400 text-center py-8 bg-ink-850 rounded-2xl border border-line">Nothing logged yet today. Tap Log food to add a meal.</p>
          ) : (
            <div className="space-y-3">
              {catOrder.map((bucket) => (
                <div key={bucket}>
                  <div className="text-[13px] font-semibold text-zinc-400 px-1 mb-1.5">{bucket}</div>
                  <ul className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
                    {todayByCat[bucket].map((l, i, arr) => (
                      <li key={l.id} className={`px-4 py-3 ${i < arr.length - 1 ? "border-b border-line" : ""}`}>
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 bg-ink-800 border border-line"><Flame className="w-4 h-4 text-brand-text" /></div>
                          <div className="flex-1 min-w-0">
                            <div className="text-[15px] font-semibold text-white flex items-center gap-1.5">{l.name}{l.custom && <span className="text-xs font-medium text-zinc-300 bg-ink-700 px-1.5 py-0.5 rounded-md">Custom</span>}</div>
                            <div className="text-xs text-zinc-400">{l.time || formatTime(l.createdAt)} · {l.cal || 0} kcal · {l.p || 0}g protein</div>
                          </div>
                          <button onClick={() => setEditLog({ id: l.id, name: l.name || "", cal: l.cal || 0, p: l.p || 0, c: l.c || 0, f: l.f || 0 })} aria-label={`Edit ${l.name}`} className="w-10 h-11 flex items-center justify-center text-zinc-400 hover:text-zinc-300"><Pencil className="w-4 h-4" /></button>
                          <button onClick={() => removeLog(l.id)} aria-label={`Remove ${l.name}`} className="w-10 h-11 -mr-2 flex items-center justify-center text-zinc-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                        </div>
                        <div className="mt-2 pl-12">
                          <div className="text-[13px] font-medium text-zinc-400 mb-1.5">How did you feel after?</div>
                          <div className="flex flex-wrap gap-1.5">
                            {FEELINGS.map((f) => (
                              <button key={f} onClick={() => rate(l.id, f)} aria-pressed={l.feeling === f} className={`press min-h-11 text-sm font-semibold px-3.5 rounded-full border transition-colors ${l.feeling === f ? FEELING_CHIP[f] : "bg-ink-800 border-line text-zinc-300 hover:text-white"}`}>{f}</button>
                            ))}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
        {pastDays.length > 0 && (
          <div>
            <h3 className="font-display text-[24px] leading-none text-white mb-3 px-1">Earlier days</h3>
            <ul className="bg-ink-850 rounded-2xl border border-line overflow-hidden">
              {pastDays.map((d, i) => (
                <li key={d.key} className={i < pastDays.length - 1 ? "border-b border-line" : ""}>
                  <button onClick={() => setOpenDay(openDay === d.key ? "" : d.key)} aria-expanded={openDay === d.key} className="w-full min-h-12 px-4 py-3 flex items-center gap-3 text-left hover:bg-ink-800">
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-white">{d.when ? d.when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : d.key}</span>
                      <span className="block text-xs text-zinc-400">{d.items.length} item{d.items.length === 1 ? "" : "s"} · P{Math.round(d.p)} C{Math.round(d.c)} F{Math.round(d.f)}</span>
                    </span>
                    <span className="text-sm text-zinc-400"><span className="font-display text-[22px] leading-none text-white tabular-nums">{Math.round(d.cal)}</span> kcal</span>
                    {openDay === d.key ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
                  </button>
                  {openDay === d.key && (
                    <ul className="px-4 pb-3 space-y-1.5">
                      {d.items.map((l) => (
                        <li key={l.id} className="flex items-center gap-2 text-[13px] text-zinc-300">
                          <span className="flex-1 min-w-0 truncate"><b className="text-white">{l.name}</b> · {l.cal || 0} kcal{l.feeling ? <span className={FEELING_TEXT[l.feeling] || "text-zinc-300"}> · {l.feeling}</span> : null}</span>
                          <button onClick={() => setEditLog({ id: l.id, name: l.name || "", cal: l.cal || 0, p: l.p || 0, c: l.c || 0, f: l.f || 0 })} aria-label={`Edit ${l.name}`} className="w-11 h-11 flex items-center justify-center text-zinc-400 hover:text-white"><Pencil className="w-3.5 h-3.5" /></button>
                          <button onClick={() => removeLog(l.id)} aria-label={`Remove ${l.name}`} className="w-11 h-11 -mr-2 flex items-center justify-center text-zinc-400 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {editLog && (
          <div className="fixed inset-0 z-[70] bg-black/70 animate-fade-in flex items-end sm:items-center justify-center" onClick={() => setEditLog(null)} role="dialog" aria-label="Edit entry">
            <div className="w-full max-w-md bg-ink-900 border border-line rounded-t-3xl sm:rounded-3xl animate-sheet-up p-5 pb-[calc(20px+env(safe-area-inset-bottom))] space-y-3" onClick={(e) => e.stopPropagation()}>
              <h3 className="font-display text-[22px] text-white">Edit entry</h3>
              <input value={editLog.name} onChange={(e) => setEditLog({ ...editLog, name: e.target.value })} aria-label="Food name" className="w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-3 py-2.5 text-[15px]" />
              <div className="grid grid-cols-4 gap-2">
                {[["cal", "kcal"], ["p", "Protein"], ["c", "Carbs"], ["f", "Fat"]].map(([k, label]) => (
                  <label key={k} className="text-[13px] font-medium text-zinc-400">{label}
                    <input inputMode="numeric" value={editLog[k]} onChange={(e) => setEditLog({ ...editLog, [k]: e.target.value })} className="mt-0.5 w-full bg-ink-800 text-white placeholder:text-zinc-500 border border-line rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-bright px-2 py-2.5 text-sm text-center tabular-nums" />
                  </label>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <button onClick={() => setEditLog(null)} className="press flex-1 min-h-11 rounded-xl bg-ink-800 border border-line text-sm font-semibold text-white">Cancel</button>
                <button onClick={saveEditLog} className="press flex-1 min-h-11 rounded-xl text-sm font-semibold text-white bg-brand hover:bg-brand-deep">Save</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pt-5 pb-4 space-y-5">
      {/* Today's totals up front — calories, protein, carbs, fat, water — with
          progress against the player's OWN goal when they set one. */}
      <div className="px-5">
        <NutritionHero totals={totals} goal={myNutritionGoal} streak={streak} waterCups={waterCups} setWaterCups={setWaterCups} />
      </div>
      <MyNutritionGoalSection goal={myNutritionGoal} totals={myNutritionTotals} onSave={saveMyNutritionGoal} onClear={clearMyNutritionGoal} />
      <div className="px-5 space-y-2">
        <button onClick={() => setSub("log")} className="press w-full min-h-12 rounded-xl text-[15px] font-semibold text-white flex items-center justify-center gap-2 bg-brand hover:bg-brand-deep">
          <Plus className="w-4 h-4" /> Log food · {todayLogs.length} today
        </button>
        {isAdmin && (
          <button onClick={() => setSub("manage")} className="press w-full bg-ink-850 rounded-2xl p-3 border border-line flex items-center gap-3 hover:bg-ink-800">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-ink-800 border border-line"><Pencil className="w-4 h-4 text-zinc-300" /></div>
            <div className="text-left flex-1"><div className="text-[15px] font-semibold text-white">Manage recipes</div><div className="text-xs text-zinc-400">Add recipes & categories, or import a sheet</div></div>
            <ChevronRight className="w-4 h-4 text-zinc-400" />
          </button>
        )}
      </div>
      <div className="px-5 flex gap-2 overflow-x-auto no-scrollbar">
        {effectiveCategories.map((c) => (
          <button key={c} onClick={() => setCat(c)} className={`press min-h-11 px-4 rounded-full text-sm font-semibold whitespace-nowrap ${cat === c ? "bg-brand text-white border border-brand" : "bg-ink-800 text-zinc-300 border border-line"}`}>{c}</button>
        ))}
      </div>
      {subCats.length > 1 && (
        <div className="px-5 flex gap-1.5 overflow-x-auto no-scrollbar">
          <button onClick={() => setSubCat(null)} className={`press min-h-11 px-3.5 rounded-full text-sm font-medium whitespace-nowrap border ${activeSub === null ? "bg-ink-600 text-white border border-line-strong" : "bg-ink-800 text-zinc-300 border border-line"}`}>All</button>
          {subCats.map((s) => (
            <button key={s} onClick={() => setSubCat(s)} className={`press min-h-11 px-3.5 rounded-full text-sm font-medium whitespace-nowrap border ${activeSub === s ? "bg-ink-600 text-white border border-line-strong" : "bg-ink-800 text-zinc-300 border border-line"}`}>{s}</button>
          ))}
        </div>
      )}
      <div className="px-5 space-y-2.5">
        {filtered.length === 0 && <p className="text-sm text-zinc-400 text-center py-8 bg-ink-850 rounded-2xl border border-line">No recipes here yet.{isAdmin ? " Tap Manage recipes to add some." : ""}</p>}
        {filtered.map((m) => (
          <article key={m.id} className="bg-ink-850 rounded-2xl p-4 border border-line">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1">
                <h4 className="font-display text-[22px] leading-none text-white">{m.name}</h4>
                {m.sub && <span className="inline-block mt-1.5 text-xs font-semibold px-2 py-0.5 rounded-md bg-ink-700 text-zinc-200">{m.sub}</span>}
                {m.ingredients && m.ingredients.length > 0 && openRecipe !== m.id && (
                  <div className="mt-1.5 text-xs text-zinc-400 leading-snug line-clamp-2">{m.ingredients.join(" · ")}</div>
                )}
                {m.tags && m.tags.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {m.tags.map((t) => <span key={t} className="text-xs font-medium px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300">{t}</span>)}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5 text-xs font-medium text-zinc-400 tabular-nums"><span className="flex items-center gap-1"><Clock className="w-3 h-3" />{m.prep}</span><span className="flex items-center gap-1 text-zinc-200"><Flame className="w-3 h-3 text-brand-text" />{m.cal} kcal</span><span>P {m.p}g</span><span>C {m.c}g</span><span>F {m.f}g</span></div>
              </div>
              {!isAdmin ? (
                <button onClick={() => log(m)} className="press flex-shrink-0 min-h-11 text-sm font-semibold px-4 rounded-xl text-white bg-brand hover:bg-brand-deep">Log</button>
              ) : (
                <div className="flex flex-shrink-0">
                  <button onClick={() => startEditRecipe(m)} aria-label={`Edit ${m.name}`} className="w-10 h-11 -my-2 flex items-center justify-center text-zinc-400 hover:text-zinc-300"><Pencil className="w-4 h-4" /></button>
                  <button onClick={() => removeRecipe(m.id)} aria-label={`Delete ${m.name}`} className="w-10 h-11 -my-2 -mr-2 flex items-center justify-center text-zinc-400 hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                </div>
              )}
            </div>
            {((m.ingredients && m.ingredients.length > 0) || (m.steps && m.steps.length > 0)) && (
              <button onClick={() => setOpenRecipe(openRecipe === m.id ? null : m.id)} aria-expanded={openRecipe === m.id} className="mt-1 -ml-1 px-1 min-h-11 text-sm font-semibold flex items-center gap-1 text-brand-text hover:text-white">
                {openRecipe === m.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                {openRecipe === m.id ? "Hide recipe" : "How to make it"}
              </button>
            )}
            {openRecipe === m.id && <RecipeDetails m={m} />}
          </article>
        ))}
      </div>
    </div>
  );
};

/* ─── BARCODE SCANNER MODAL ─── */
export const BarcodeScannerModal = ({ onClose, onScan }) => {
  const [err, setErr] = useState("");
  const [ready, setReady] = useState(false);
  const onScanRef = useRef(onScan);
  useEffect(() => { onScanRef.current = onScan; });

  useEffect(() => {
    let cancelled = false;
    let scanner = null;
    (async () => {
      try {
        // Loaded on demand — keeps the scanner library out of the main bundle.
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
        if (cancelled) return;
        scanner = new Html5Qrcode("brophy-barcode-scanner", {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
          // Never use the browser's native BarcodeDetector: Safari on iPhone
          // does not support it, which is why the old scanner always failed
          // there. The library's own decoder works wherever getUserMedia does.
          useBarCodeDetectorIfSupported: false,
          verbose: false,
        });
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10 },
          (decodedText) => {
            if (cancelled) return;
            cancelled = true;
            onScanRef.current(decodedText);
          },
          () => { /* per-frame misses are normal */ }
        );
        if (cancelled) {
          // Unmounted while the camera was starting: release it.
          scanner.stop().catch(() => {});
          return;
        }
        setReady(true);
      } catch (e) {
        if (!cancelled) setErr("Couldn't open the camera. Allow camera access for this site, then try again." + (e?.message ? ` (${e.message})` : ""));
      }
    })();
    return () => {
      cancelled = true;
      const s = scanner;
      scanner = null;
      if (s) {
        // stop() throws when the camera never started; clear() frees the view.
        s.stop().catch(() => {}).finally(() => { try { s.clear(); } catch { /* already cleared */ } });
      }
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/85 animate-fade-in flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="bg-ink-900 border border-line rounded-3xl animate-sheet-up w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 py-3 border-b border-line flex items-center justify-between">
          <h3 className="font-display text-[22px] text-white flex items-center gap-2"><ScanLine className="w-5 h-5 text-brand-text" /> Scan a barcode</h3>
          <button onClick={onClose} aria-label="Close scanner" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center"><span className="w-8 h-8 rounded-full bg-ink-800 text-zinc-300 flex items-center justify-center"><X className="w-4 h-4" /></span></button>
        </div>
        <div className="aspect-video bg-ink-900 relative">
          {err ? (
            <div className="absolute inset-0 flex items-center justify-center text-white text-sm px-6 text-center">{err}</div>
          ) : (
            <>
              <div id="brophy-barcode-scanner" className="w-full h-full" />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-3/4 h-20 border-2 border-brand-bright rounded-xl" style={{ boxShadow: "0 0 0 9999px rgba(0,0,0,0.45)" }} />
              </div>
              {!ready && (
                <div className="absolute inset-0 flex items-center justify-center text-zinc-300 text-sm" role="status">Starting camera…</div>
              )}
            </>
          )}
        </div>
        <p className="text-sm text-zinc-400 text-center py-3 px-4">Center a barcode in the box. It scans automatically.</p>
      </div>
    </div>
  );
};

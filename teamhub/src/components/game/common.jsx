// Small pieces shared by the game stats screens.
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { toast } from "../../lib/toast";

export const HALF_MIN = 40; // high-school halves
export const RED = "#980000";
// Wall-clock reads happen in tap handlers only (not during render).
export const nowMs = () => Date.now();
export const buzz = () => { try { navigator.vibrate?.(12); } catch { /* not supported */ } };
export const shortName = (name = "") => {
  const p = String(name).trim().split(/\s+/).filter(Boolean);
  if (p.length < 2) return p[0] || "";
  return `${p[0]} ${p[p.length - 1][0]}.`;
};
export const abbr = (s) => (String(s || "OPP").replace(/[^A-Za-z ]/g, "").trim().slice(0, 3) || "OPP").toUpperCase();

export const Face = ({ p, size = 40 }) => (p?.photoURL ? (
  <img src={p.photoURL} alt="" className="rounded-full object-cover flex-shrink-0" style={{ width: size, height: size }} />
) : (
  // Grey = on the roster sheet but not in the app yet (still trackable).
  <div title={p?.notInApp ? "Not in the app yet" : undefined} className="rounded-full flex items-center justify-center font-bold text-white flex-shrink-0" style={{ width: size, height: size, backgroundColor: p?.notInApp ? "#64748b" : RED, fontSize: Math.round(size * 0.36) }}>
    {p?.initials || "?"}
  </div>
));

export const copyText = async (text, ok = "Link copied.") => {
  try { await navigator.clipboard.writeText(text); toast(ok, "success"); } catch { toast(text); }
};
// A player grid split into position sections (Goalkeepers, Defenders,
// Midfielders, Forwards, then anyone without a position), using the roster
// positions on `players.groups`. renderItem(p) draws one tile.
export const POS_SECTIONS = [["GK", "Goalkeepers"], ["DEF", "Defenders"], ["MID", "Midfielders"], ["FWD", "Forwards"], ["NONE", "No position"]];
export const ByPosition = ({ list, players, gridClass = "grid grid-cols-3 gap-2", children: renderItem }) => {
  const posOf = {};
  for (const [k] of POS_SECTIONS) for (const p of players?.groups?.[k] || []) posOf[p.id] = k;
  const sections = POS_SECTIONS.map(([k, label]) => [label, list.filter((p) => (posOf[p.id] || "NONE") === k)]).filter(([, l]) => l.length);
  if (!sections.length) return <p className="text-sm text-slate-500 text-center py-4">No players here.</p>;
  return sections.map(([label, l]) => (
    <div key={label} className="mb-2.5 last:mb-0">
      <div className="text-[12px] font-semibold text-slate-500 mb-1 px-0.5">{label} <span className="text-slate-500 font-normal tabular-nums">{l.length}</span></div>
      <div className={gridClass}>{l.map(renderItem)}</div>
    </div>
  ));
};

// Bottom sheet that sits above everything (incl. the live tracker).
// Escape closes the top-most sheet only (sheets can stack).
export const Sheet = ({ title, onClose, children }) => {
  const ref = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      const all = document.querySelectorAll("[data-sheet]");
      if (all[all.length - 1] === ref.current) close.current?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div ref={ref} data-sheet className="fixed inset-0 z-[70] bg-black/50 flex items-end justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md bg-white rounded-t-3xl p-4 pb-[calc(16px+env(safe-area-inset-bottom))] max-h-[88vh] overflow-y-auto overscroll-contain" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="font-bold text-base text-slate-900 min-w-0">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-1.5 -my-1 shrink-0 rounded-full bg-slate-100 active:bg-slate-200 flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
};

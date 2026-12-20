// Small pieces shared by the game stats screens.
import { useEffect, useRef, useState } from "react";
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
  <div title={p?.notInApp ? "Not in the app yet" : undefined} className="rounded-full flex items-center justify-center font-bold text-white flex-shrink-0" style={{ width: size, height: size, backgroundColor: p?.notInApp ? "#52525b" : RED, fontSize: Math.round(size * 0.36) }}>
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
  if (!sections.length) return <p className="text-sm text-zinc-400 text-center py-4">No players here.</p>;
  return sections.map(([label, l]) => (
    <div key={label} className="mb-2.5 last:mb-0">
      <div className="text-[12px] font-semibold text-zinc-400 mb-1.5 px-0.5">{label} <span className="text-zinc-500 font-normal tabular-nums">{l.length}</span></div>
      <div className={gridClass}>{l.map(renderItem)}</div>
    </div>
  ));
};

// Bottom sheet that sits above everything (incl. the live tracker).
// Escape closes the top-most sheet only (sheets can stack). Dragging the
// handle down closes it too.
export const Sheet = ({ title, onClose, children }) => {
  const ref = useRef(null);
  const close = useRef(onClose);
  const startY = useRef(null);
  const [drag, setDrag] = useState(0);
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
  const onTouchStart = (e) => { startY.current = e.touches[0].clientY; };
  const onTouchMove = (e) => { if (startY.current != null) setDrag(Math.max(0, e.touches[0].clientY - startY.current)); };
  const onTouchEnd = () => {
    const d = drag;
    startY.current = null;
    setDrag(0);
    if (d > 90) close.current?.();
  };
  return (
    <div ref={ref} data-sheet className="fixed inset-0 z-[70] bg-black/70 flex items-end justify-center animate-fade-in" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className="w-full max-w-md bg-ink-900 border-t border-x border-line-strong rounded-t-2xl px-4 pb-[calc(16px+env(safe-area-inset-bottom))] max-h-[88vh] overflow-y-auto overscroll-contain animate-sheet-up"
        style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
        onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 -mx-4 px-4 pt-2 pb-3 bg-ink-900" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-ink-600" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-[22px] text-white min-w-0 leading-tight">{title}</h3>
            <button onClick={onClose} aria-label="Close" className="press w-11 h-11 -mr-1.5 shrink-0 rounded-full bg-ink-800 border border-line text-zinc-300 active:bg-ink-700 flex items-center justify-center"><X className="w-5 h-5" /></button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
};

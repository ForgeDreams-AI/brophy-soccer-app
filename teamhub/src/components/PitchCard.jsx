// The Player Hub's red pitch card (Home "Up next", Performance "Last match",
// the player profile). Original SVG pitch outline, rotated, over the Brophy
// red gradient; white action button.
import { ArrowRight } from "lucide-react";

export const PitchLines = ({ className = "" }) => (
  <svg aria-hidden="true" viewBox="0 0 200 300" className={`pointer-events-none absolute ${className}`} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.4">
    <rect x="4" y="4" width="192" height="292" rx="2" />
    <line x1="4" y1="150" x2="196" y2="150" />
    <circle cx="100" cy="150" r="30" />
    <circle cx="100" cy="150" r="2.5" fill="rgba(255,255,255,0.28)" />
    <rect x="50" y="4" width="100" height="46" />
    <rect x="76" y="4" width="48" height="18" />
    <rect x="50" y="250" width="100" height="46" />
    <rect x="76" y="278" width="48" height="18" />
  </svg>
);

const BADGE = { W: "bg-emerald-500/25 text-emerald-200 border-emerald-300/30", L: "bg-black/30 text-white border-white/20", D: "bg-white/15 text-white border-white/20" };

export function PitchCard({ eyebrow, title, sub, action, onAction, badge = "", children }) {
  return (
    <section className="relative overflow-hidden rounded-[19px] border border-white/10 p-5 text-white" style={{ background: "linear-gradient(135deg, #42080D 0%, #990F1B 55%, #510712 100%)" }}>
      <PitchLines className="-right-16 -top-10 w-[230px] h-[330px] rotate-[64deg]" />
      <div className="relative">
        <div className="flex items-center gap-2">
          {eyebrow && <p className="text-[12px] font-bold tracking-[0.14em] uppercase text-white/85">{eyebrow}</p>}
          {badge && <span className={`ml-auto text-[12px] font-bold px-2 py-0.5 rounded-full border ${BADGE[badge] || BADGE.D}`}>{badge === "W" ? "Win" : badge === "L" ? "Loss" : "Draw"}</span>}
        </div>
        <h2 className="font-display text-[33px] leading-[1.02] mt-2 break-words">{title}</h2>
        {sub && <p className="text-[15px] text-white/90 mt-1.5">{sub}</p>}
        {children}
        {action && (
          <button onClick={onAction} className="press mt-4 w-full min-h-[48px] rounded-xl bg-[#F7F7FA] text-ink-950 px-4 flex items-center justify-between text-[15px] font-semibold">
            {action}<ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}

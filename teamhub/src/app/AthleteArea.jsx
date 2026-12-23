// Header for each Train area (Workouts, Nutrition, Videos, Documents) in the
// same look as Athlete OS: Brophy red gradient, mountain range, glass tiles.
// Display only — every number comes from data the page already loads.
import "./athlete.css";
import { Apple, Dumbbell, FileText, Footprints, Video } from "lucide-react";

const AREAS = {
  gym: { title: "Workouts", caption: "Train • lifts", Icon: Dumbbell },
  touches: { title: "Ball work", caption: "Train • touch", Icon: Footprints },
  nutrition: { title: "Nutrition", caption: "Train • fuel", Icon: Apple },
  videos: { title: "Videos", caption: "Train • film", Icon: Video },
  library: { title: "Documents", caption: "Train • plans", Icon: FileText },
};

// tiles: [{ label, value, unit?, sub?, pct? }] — up to three.
export default function AthleteArea({ area, tiles = [], line = "" }) {
  const a = AREAS[area];
  if (!a) return null;
  const { Icon } = a;
  return (
    <section className="ath-os ath-area mx-4 mt-1 mb-3 space-y-3" aria-label={`${a.title} overview`}>
      <svg aria-hidden="true" className="ath-range ath-range-area" viewBox="0 0 400 450" preserveAspectRatio="none">
        <path fill="#691720" d="M0 91L46 80 74 97 101 88 170 156 241 121 280 129 357 77 400 84V290H0Z" />
        <path fill="#4a151c" d="M0 120L68 141 106 180 178 173 217 197 296 142 335 148 400 102V324H0Z" />
        <path fill="#341016" d="M0 169L77 203 170 217 210 253 315 189 400 158V318H0Z" />
        <path fill="#1b1014" d="M0 232L139 266 249 278 329 229 400 204V378H0Z" />
        <path fill="#0e0e10" d="M0 284L134 310 217 336 400 259V450H0Z" />
      </svg>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[28px] leading-none flex items-center gap-2"><Icon className="w-6 h-6" aria-hidden="true" />{a.title}</h2>
        <span className="text-xs font-bold text-white uppercase">{a.caption}</span>
      </div>
      {line && <p className="text-sm leading-5 text-white">{line}</p>}
      {tiles.length > 0 && (
        <div className={`grid gap-2.5 ${tiles.length === 1 ? "grid-cols-1" : tiles.length === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
          {tiles.slice(0, 3).map((t) => (
            <div key={t.label} className="metric glass">
              <span className="caption">{t.label}</span>
              <span className="big">{t.value ?? "—"}{t.unit && <small> {t.unit}</small>}</span>
              {t.pct != null && <span className="rounded h-2 bg-white/25"><span className="block h-full rounded bg-[#ff5966]" style={{ width: `${Math.max(0, Math.min(100, t.pct))}%` }} /></span>}
              {t.sub && <small>{t.sub}</small>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

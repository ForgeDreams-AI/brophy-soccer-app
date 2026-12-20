import { RefreshCw } from "lucide-react";

// Thin bar shown at the very top of the app when a newer build is live. Tapping
// Refresh reloads the tab, which fetches the new HTML + assets. `color` is
// kept for callers; the bar is dark with a red rule so it reads as app
// chrome, not an alarm.
export function UpdateBanner({ onReload, color = "#980000" }) {
  return (
    <div className="w-full flex items-center gap-3 pl-4 pr-2 bg-ink-900 border-b border-line text-white animate-fade-in" style={{ boxShadow: `inset 3px 0 0 ${color}` }} role="status">
      <RefreshCw className="w-4 h-4 flex-shrink-0 text-brand-text" aria-hidden="true" />
      <span className="flex-1 text-[14px] leading-tight text-zinc-200">A new version is available.</span>
      <button onClick={onReload} className="press min-h-[44px] my-1 px-4 rounded-xl bg-brand text-white text-[13px] font-semibold hover:bg-[#a30000]">Refresh</button>
    </div>
  );
}

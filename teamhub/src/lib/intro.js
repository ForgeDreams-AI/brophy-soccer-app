import { teamDateKey } from "./dates";

// When the team intro plays (components/Intro.jsx): once a day after sign-in,
// never while a game is being tracked, never with "reduce motion" on.
export const DAY_KEY = "brophy_intro_day";
export const TRACKING_KEY = "brophy_tracking_game"; // set by the stat tracker

export const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export function shouldPlayIntro() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  // The tracker writes "<gameId>|<time>"; a mark older than 3 hours is left
  // over from a tab that was closed mid-game, so it no longer counts.
  const mark = Number(String(store.get(TRACKING_KEY) || "").split("|")[1]) || 0;
  if (Date.now() - mark < 3 * 3600 * 1000) return false;
  return store.get(DAY_KEY) !== teamDateKey();
}


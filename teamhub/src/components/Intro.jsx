import { useEffect, useRef, useState } from "react";
import { teamDateKey } from "../lib/dates";
import { DAY_KEY, store } from "../lib/intro";

// The team intro ("WE LOVE US." → "BROPHY vs EVERYONE"), played over the app
// once a day after sign-in. It shows players' faces, so it is never shown
// before sign-in (the loading screen in index.html has the same look without
// photos). Tap anywhere to skip. Never plays while a game is being tracked,
// and not at all for people who turn on "reduce motion".
export default function Intro({ onDone }) {
  const ref = useRef(null);
  const [leaving, setLeaving] = useState(false);
  const [src, setSrc] = useState(null);
  const finish = () => {
    if (leaving) return;
    store.set(DAY_KEY, teamDateKey());
    setLeaving(true);
    setTimeout(onDone, 320);
  };
  const finishRef = useRef(finish);
  useEffect(() => { finishRef.current = finish; });
  // iPhones only stream a video from a server that answers partial
  // (byte-range) requests, and our hosting answers with the whole file, so
  // Safari gave up and the intro was skipped. Download the file first
  // (about 0.5 MB) and play it from memory, which every phone accepts.
  useEffect(() => {
    let url = null;
    let alive = true;
    // If the download is slow or the video never starts, don't trap anyone.
    const safety = setTimeout(() => finishRef.current(), 8000);
    fetch("/brand/intro.mp4")
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => { if (!alive) return; url = URL.createObjectURL(b); setSrc(url); })
      .catch(() => finishRef.current());
    return () => { alive = false; clearTimeout(safety); if (url) URL.revokeObjectURL(url); };
  }, []);
  useEffect(() => {
    if (src) ref.current?.play?.().catch(() => finishRef.current());
  }, [src]);
  return (
    <div
      className={`fixed inset-0 z-[2147482000] bg-black transition-opacity duration-300 ${leaving ? "opacity-0" : "opacity-100"}`}
      onClick={finish}
      role="presentation"
    >
      <video
        ref={ref}
        className="w-full h-full object-cover"
        src={src || undefined}
        poster="/brand/intro-poster.jpg"
        muted
        playsInline
        autoPlay
        preload="auto"
        onEnded={finish}
        onError={finish}
        aria-label="Brophy Soccer intro"
      />
      <button
        onClick={(e) => { e.stopPropagation(); finish(); }}
        className="absolute right-3 min-h-[44px] px-4 rounded-full text-[13px] font-semibold text-white/80 bg-black/35 backdrop-blur"
        style={{ top: "calc(env(safe-area-inset-top) + 10px)" }}
      >
        Skip
      </button>
    </div>
  );
}

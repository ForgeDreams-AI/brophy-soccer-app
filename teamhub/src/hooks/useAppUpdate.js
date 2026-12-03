import { useEffect, useRef, useState } from "react";
import { BUILD_ID } from "../lib/appVersion";

// Detects when a newer build has been deployed while the app is open. Polls the
// static /version.json (emitted at build time) and flips `updateReady` once its
// build id differs from the one this tab is running. A cache-busting query plus
// `no-store` bypasses the browser and any service-worker cache so the check sees
// the freshly deployed file. We check on an interval and whenever the tab regains
// focus (covers the common "left it open overnight" case). No-ops in dev, where
// version.json isn't emitted.
export function useAppUpdate(intervalMs = 5 * 60 * 1000) {
  const [updateReady, setUpdateReady] = useState(false);
  const found = useRef(false);

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (stopped || found.current || document.hidden) return;
      try {
        const res = await fetch(`/version.json?ts=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const { build } = await res.json();
        if (build && String(build) !== String(BUILD_ID)) {
          found.current = true;
          setUpdateReady(true);
        }
      } catch {
        /* offline, or dev with no version.json — ignore */
      }
    };
    const id = setInterval(check, intervalMs);
    // Coming back to the app after a while (phone unlocked, switched back) with
    // a newer version waiting: reload straight into it — the "restart" a
    // suspended home-screen app otherwise never gets. Mid-use it still just
    // shows the Update banner.
    // Never reload over work in progress: an open sheet / dialog, the live
    // game tracker, or a field being typed in. Those keep the banner.
    const busy = () => {
      const a = document.activeElement;
      const typing = a && (a.tagName === "TEXTAREA" || a.tagName === "INPUT" || a.isContentEditable);
      const draft = [...document.querySelectorAll("textarea, input[type=text], input:not([type])")].some((el) => (el.value || "").trim());
      return typing || draft || Boolean(document.querySelector('[role="dialog"], [data-no-reload]'));
    };
    let hiddenAt = 0;
    const onVisible = async () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      const away = hiddenAt && Date.now() - hiddenAt > 30000;
      hiddenAt = 0; // one background = one chance; a later focus isn't "away"
      await check();
      if (away && found.current && !busy()) window.location.reload();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisible);
    check();
    return () => {
      stopped = true;
      clearInterval(id);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs]);

  return { updateReady, reload: () => window.location.reload() };
}

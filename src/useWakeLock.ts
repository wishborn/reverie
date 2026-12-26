import { useEffect, useState } from "react";
type WakeStatus = "active" | "unavailable" | "waiting" | "inactive";
/** Keep the screen awake only while the visualizer is visible; reacquire after resume. */
export function useWakeLock(enabled = true): WakeStatus {
  const [status, setStatus] = useState<WakeStatus>("waiting");
  useEffect(() => {
    if (!enabled) { setStatus("inactive"); return; }
    let disposed = false, pending = false, retryWhenVisible = false; let sentinel: WakeLockSentinel | null = null;
    async function request() {
      if (disposed || document.hidden || pending || sentinel) return;
      if (!("wakeLock" in navigator)) { setStatus("unavailable"); return; }
      pending = true;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (disposed || document.hidden) { await next.release(); return; }
        sentinel = next; retryWhenVisible = false; setStatus("active");
        next.addEventListener("release", () => { if (sentinel === next) { sentinel = null; if (!disposed) setStatus("waiting"); } });
      } catch { if (!disposed) setStatus("unavailable"); }
      finally { pending = false; if (retryWhenVisible && !disposed && !document.hidden && !sentinel) { retryWhenVisible = false; void request(); } }
    }
    function visibility() {
      if (document.hidden) { const old = sentinel; sentinel = null; void old?.release(); setStatus("waiting"); }
      else if (pending) retryWhenVisible = true;
      else void request();
    }
    document.addEventListener("visibilitychange", visibility); void request();
    return () => { disposed = true; document.removeEventListener("visibilitychange", visibility); void sentinel?.release(); };
  }, [enabled]);
  return status;
}

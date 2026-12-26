import { useEffect, useRef } from "react";
import { type Pad, Performer } from "./performer";
/** Face/stick buttons drive pads; shoulders remain reserved for tab navigation. */
const MAP: ReadonlyArray<readonly [number, Pad | "tap"]> = [[2,"flash"],[3,"burst"],[10,"cut"],[11,"freeze"],[6,"hold"],[7,"strobe"],[9,"blackout"],[8,"tap"]];
export function usePerformerGamepad(performer: Performer, tap: () => void, crossfade: (value: number) => void) {
  const callbacks = useRef({ tap, crossfade }); callbacks.current = { tap, crossfade };
  useEffect(() => {
    const was = MAP.map(() => false); let raf = 0, lastAxis = 0;
    const poll = () => {
      const pads = navigator.getGamepads?.(); let pad: Gamepad | null = null;
      if (pads) for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) { pad = pads[i]; break; }
      for (let i = 0; i < MAP.length; i++) {
        const [button, action] = MAP[i], pressed = !!pad?.buttons[button]?.pressed;
        if (pressed !== was[i]) {
          if (action === "tap") { if (pressed) callbacks.current.tap(); }
          else performer.act(action, pressed);
        }
        was[i] = pressed;
      }
      const axis = pad?.axes[0] ?? 0;
      if (Math.abs(axis) > .15 && Math.abs(axis - lastAxis) > .03) { callbacks.current.crossfade(Math.max(0, Math.min(1, (axis + 1) / 2))); lastAxis = axis; }
      if (Math.abs(axis) <= .15) lastAxis = 0;
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => { cancelAnimationFrame(raf); performer.act("hold", false); };
  }, [performer]);
}

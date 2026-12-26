import { useEffect, type RefObject } from "react";

const BUTTONS = [0, 1, 12, 13, 14, 15];
/** D-pad navigates; A activates; B closes. Left/right adjust a focused tempo slider. */
export function useGamepad(open: boolean, setOpen: (open: boolean) => void, changeTempo: (delta: number) => void, launcher: RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    let raf = 0;
    const was = [false, false, false, false, false, false];
    const poll = () => {
      const pads = navigator.getGamepads?.();
      let pad: Gamepad | null = null;
      if (pads) for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) { pad = pads[i]; break; }
      for (let i = 0; i < BUTTONS.length; i++) {
        const pressed = !!pad?.buttons[BUTTONS[i]]?.pressed;
        if (pressed && !was[i]) {
          if (i === 1 && open) setOpen(false);
          else if (i === 0) {
            if (!open) setOpen(true);
            else if (document.activeElement instanceof HTMLElement && document.activeElement.matches("[data-pad-control]:not([data-tempo])")) document.activeElement.click();
          } else if (open && (i === 4 || i === 5) && document.activeElement?.hasAttribute("data-tempo")) {
            changeTempo(i === 4 ? -1 : 1);
          } else if (open && i >= 2) {
            const items = Array.from(document.querySelectorAll<HTMLElement>("[data-react-fancy-drawer] [data-pad-control]:not(:disabled)"));
            if (items.length) {
              const current = items.indexOf(document.activeElement as HTMLElement);
              const next = current < 0 ? 0 : (current + (i === 2 || i === 4 ? -1 : 1) + items.length) % items.length;
              items[next].focus();
            }
          }
        }
        was[i] = pressed;
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [open, setOpen, changeTempo]);
  useEffect(() => {
    if (!open) { launcher.current?.focus({ preventScroll: true }); return; }
    const id = window.setTimeout(() => document.querySelector<HTMLElement>("[data-react-fancy-drawer] [data-pad-control]")?.focus(), 80);
    return () => window.clearTimeout(id);
  }, [open, launcher]);
}

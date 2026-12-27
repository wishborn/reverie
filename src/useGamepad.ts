import { useEffect, useRef, type RefObject } from "react";
const BUTTONS = [0, 1, 4, 5, 12, 13, 14, 15];
const selector = "[data-react-fancy-drawer] button:not(:disabled), [data-react-fancy-drawer] input:not(:disabled):not([type=file]), [data-react-fancy-drawer] select:not(:disabled), [data-react-fancy-drawer] textarea:not(:disabled)";
export function useGamepad(open: boolean, setOpen: (open: boolean) => void, switchTab: (direction: number) => void, launcher: RefObject<HTMLButtonElement | null>, surprise: RefObject<HTMLButtonElement | null>, toggleAudioSharing: () => void) {
  const was = useRef(BUTTONS.map(() => false));
  useEffect(() => {
    let raf = 0;
    const poll = () => {
      const pads = navigator.getGamepads?.(); let pad: Gamepad | null = null;
      if (pads) for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) { pad = pads[i]; break; }
      for (let i = 0; i < BUTTONS.length; i++) {
        const pressed = !!pad?.buttons[BUTTONS[i]]?.pressed;
        if (pressed && !was.current[i]) {
          const active = document.activeElement;
          if (i === 1 && open) {
            const item = active instanceof HTMLElement ? active.closest<HTMLElement>("[data-react-fancy-accordion-item][data-state=open]") : null;
            const trigger = item?.querySelector<HTMLButtonElement>(":scope > [data-react-fancy-accordion-trigger], :scope > .layer-row > [data-react-fancy-accordion-trigger]");
            if (trigger) { trigger.click(); trigger.focus(); } else setOpen(false);
          }
          else if (i === 0) {
            if (!open && active === surprise.current && surprise.current?.getClientRects().length) surprise.current.click();
            else if (!open) setOpen(true);
            else if (active instanceof HTMLButtonElement && active.matches('[data-audio-sharing-switch]') && active.closest('[data-react-fancy-drawer]')) toggleAudioSharing();
            else if (active instanceof HTMLSelectElement) {
              active.selectedIndex = (active.selectedIndex + 1) % active.options.length;
              active.dispatchEvent(new Event("change", { bubbles: true }));
            } else if (active instanceof HTMLButtonElement || (active instanceof HTMLInputElement && active.type === "color")) active.click();
          } else if (!open && i >= 4 && surprise.current?.getClientRects().length && launcher.current?.getClientRects().length) {
            (active === surprise.current ? launcher.current : surprise.current).focus();
          } else if (open && (i === 2 || i === 3)) switchTab(i === 2 ? -1 : 1);
          else if (open && (i === 6 || i === 7) && active instanceof HTMLInputElement && active.type === "range") {
            const next = Math.max(Number(active.min), Math.min(Number(active.max), Number(active.value) + (i === 6 ? -1 : 1) * Number(active.step || 1)));
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(active, String(next));
            active.dispatchEvent(new Event("input", { bubbles: true }));
          } else if (open && (i === 6 || i === 7) && active instanceof HTMLSelectElement) {
            active.selectedIndex = Math.max(0, Math.min(active.options.length - 1, active.selectedIndex + (i === 6 ? -1 : 1)));
            active.dispatchEvent(new Event("change", { bubbles: true }));
          } else if (open && i >= 4) {
            const items = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(el => {
              if (!el.getClientRects().length || el.closest("[hidden]")) return false;
              // A closed accordion's own trigger stays reachable; its contents do not.
              const inHeader = el.matches("[data-react-fancy-accordion-trigger]") || !!el.closest(".layer-row");
              const ancestor = inHeader ? el.closest("[data-react-fancy-accordion-item]")?.parentElement : el.parentElement;
              return !ancestor?.closest("[data-react-fancy-accordion-item][data-state=closed]");
            });
            if (items.length) {
              const current = items.indexOf(active as HTMLElement), direction = i === 4 || i === 6 ? -1 : 1;
              items[current < 0 ? 0 : (current + direction + items.length) % items.length].focus();
            }
          }
        }
        was.current[i] = pressed;
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [open, setOpen, switchTab, launcher, surprise, toggleAudioSharing]);
  useEffect(() => {
    if (!open) { launcher.current?.focus({ preventScroll: true }); return; }
    const id = window.setTimeout(() => document.querySelector<HTMLElement>("[data-react-fancy-drawer] [role=tab][aria-selected=true]")?.focus(), 80);
    return () => window.clearTimeout(id);
  }, [open, launcher]);
}

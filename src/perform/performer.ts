export type Pad = "flash" | "strobe" | "cut" | "burst" | "freeze" | "hold" | "blackout";
export const PADS: readonly Pad[] = ["flash", "strobe", "cut", "burst", "freeze", "hold", "blackout"];
export type PerformerSnapshot = { flashAt: number; burstAt: number; cut: number; strobe: boolean; freeze: boolean; hold: boolean; blackout: boolean };
/** All performer interactions retain the final light limiter, even with safe mode off. */
export class Performer {
  flashAt = -Infinity; burstAt = -Infinity; cut = 0;
  strobe = false; freeze = false; hold = false; blackout = false; safe = true;
  guarded = false; private lastActionAt = -Infinity;
  private listeners = new Set<() => void>();
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private changed() { for (const listener of this.listeners) listener(); }
  protect(now = performance.now() / 1000) { this.guarded = true; this.lastActionAt = Math.max(this.lastActionAt, now); }
  setSafe(safe: boolean, now = performance.now() / 1000) {
    // Explicitly disabling safe mode may release a settled performance guard,
    // but never while a pad is active or a recent effect is still decaying.
    if (!safe && this.safe && !this.strobe && !this.freeze && !this.hold && !this.blackout && now - this.lastActionAt >= 10) this.guarded = false;
    this.safe = safe;
    if (safe && this.strobe) { this.strobe = false; this.protect(now); this.changed(); }
  }
  act(pad: Pad, pressed = true, now = performance.now() / 1000) {
    if (pad === "hold") { if (this.hold !== pressed) { this.hold = pressed; this.protect(now); this.changed(); } return; }
    if (!pressed || (pad === "strobe" && this.safe)) return;
    this.protect(now);
    if (pad === "flash") this.flashAt = now;
    else if (pad === "burst") this.burstAt = now;
    else if (pad === "cut") this.cut++;
    else if (pad === "freeze") this.freeze = !this.freeze;
    else if (pad === "blackout") this.blackout = !this.blackout;
    else if (pad === "strobe") this.strobe = !this.strobe;
    this.changed();
  }
  limited() { return this.safe || this.guarded || this.strobe || this.freeze || this.hold || this.blackout; }
  snapshot(): PerformerSnapshot { return { flashAt: this.flashAt, burstAt: this.burstAt, cut: this.cut, strobe: this.strobe, freeze: this.freeze, hold: this.hold, blackout: this.blackout }; }
  restore(value: PerformerSnapshot) {
    this.flashAt = value.flashAt; this.burstAt = value.burstAt; this.cut = value.cut;
    this.strobe = this.safe ? false : value.strobe; this.freeze = value.freeze; this.hold = value.hold; this.blackout = value.blackout;
    this.protect(); this.changed();
  }
}

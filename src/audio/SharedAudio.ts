import type { AudioInput } from "@particle-academy/fancy-audio";
import { SIGNAL_COUNT } from "@particle-academy/fancy-audio/analysis";

type EventName = "state" | "frame" | "onset" | "beat";

/** Privacy view of the same input: even files and streams need a person's opt-in. */
export class SharedAudio {
  readonly signals = new Float32Array(SIGNAL_COUNT);
  private input: AudioInput;
  private consent = false;
  private primed = false;
  private cachedState: AudioInput["state"] | null = null;
  private previousState: AudioInput["state"] | null = null;
  private previousSharing = "";
  private readonly listeners = new Map<EventName, Set<() => void>>();
  private off: (() => void)[] = [];
  constructor(input: AudioInput) { this.input = input; }
  get enabled() { return this.consent; }
  get state() {
    const state = this.input.state, sharing = this.consent && this.primed && state.status === "running" ? "on" : "off";
    if (!this.cachedState || this.previousState !== state || this.previousSharing !== sharing) {
      this.previousState = state; this.previousSharing = sharing; this.cachedState = { ...state, sharing };
    }
    return this.cachedState;
  }
  on(type: EventName, listener: () => void) {
    let group = this.listeners.get(type); if (!group) this.listeners.set(type, group = new Set());
    group.add(listener); return () => { group!.delete(listener); };
  }
  private emit(type: EventName) { for (const fn of this.listeners.get(type) ?? []) fn(); }
  bind(input: AudioInput) {
    this.detach(); this.input = input;
    this.off = [input.on("state", () => {
      this.cachedState = null;
      const state = input.state;
      if (state.status !== "running" || (state.sharing !== "not-live" && state.sharing !== "on")) this.clear();
      this.emit("state");
    }), input.on("frame", () => {
      if (this.consent && input.state.status === "running" && (input.state.sharing === "not-live" || input.state.sharing === "on")) {
        this.signals.set(input.signals);
        if (!this.primed) { this.primed = true; this.emit("state"); }
        this.emit("frame");
      }
    }), input.on("onset", () => this.emit("onset")), input.on("beat", () => this.emit("beat"))];
    this.emit("state");
  }
  /** Enable only from a trusted click or the physical gamepad's A-button edge. */
  setSharing(enabled: boolean, personGesture: boolean) {
    if (enabled && (!personGesture || this.input.state.status !== "running")) return false;
    if (!enabled) {
      this.clear();
      if (this.input.state.sharing !== "not-live") this.input.setLiveSharing(false);
    } else {
      this.consent = true; this.primed = false; this.signals.fill(0);
      if (this.input.state.sharing !== "not-live" && !this.input.setLiveSharing(true)) this.clear();
    }
    this.emit("state");
    return this.consent;
  }
  private clear() { this.consent = false; this.primed = false; this.cachedState = null; this.signals.fill(0); }
  detach() { for (const off of this.off) off(); this.off = []; this.clear(); this.emit("state"); }
}

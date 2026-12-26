import { SIGNAL } from "@particle-academy/fancy-audio/analysis";
import type { AudioInput } from "@particle-academy/fancy-audio";
import { FakeSource } from "./FakeSource";
import { clamp01, decay, SourceEvents, type Signals } from "./SignalSource";

/** Adapt the stable fancy-audio buffer without allocating on the render loop. */
export class FancySource extends SourceEvents {
  private readonly fallback = new FakeSource();
  private readonly off: (() => void)[];
  private lastTime: number | null = null;
  private snare = 0;
  private manualTempo: number | null = null;
  private origin: number | null = null;
  private manualBeat = -1;
  constructor(readonly input: AudioInput) {
    super();
    this.off = [
      this.fallback.onBeat(() => this.emitBeat()),
      this.fallback.onOnset(kind => this.emitOnset(kind)),
      this.fallback.onSilence(() => this.emitSilence()),
      input.on("frame", s => {
        const low = s[SIGNAL.ONSET_LOW] === 1, mid = s[SIGNAL.ONSET_MID] === 1, high = s[SIGNAL.ONSET_HIGH] === 1;
        if (low) this.emitOnset("kick");
        if (high) this.emitOnset("hat");
        if (mid && !low && !high) { this.snare = 1; this.emitOnset("snare"); }
      }),
      input.on("beat", () => { if (this.manualTempo === null && input.signals[SIGNAL.TEMPO_CONFIDENCE] >= .5) this.emitBeat(); }),
      input.on("silence-start", () => this.emitSilence()),
    ];
  }
  setBpm(bpm: number) { this.fallback.setBpm(bpm); }
  setTempoOverride(bpm: number | null) { this.manualTempo = bpm; this.origin = null; this.manualBeat = -1; }
  read(time: number): Readonly<Signals> {
    if (this.input.state.status !== "running") return this.fallback.read(time);
    const dt = this.lastTime === null ? 0 : Math.max(0, Math.min(1, time - this.lastTime)); this.lastTime = time;
    this.snare = decay(this.snare, dt, 10);
    const a = this.input.signals, s = this.signals;
    s.bass = clamp01(a[SIGNAL.BAND_LOW]); s.mid = clamp01(a[SIGNAL.BAND_MID]); s.treble = clamp01(a[SIGNAL.BAND_HIGH]);
    s.level = clamp01(a[SIGNAL.LEVEL_NORMALIZED]); s.brightness = clamp01(a[SIGNAL.SPECTRUM_BRIGHTNESS]); s.flux = clamp01(a[SIGNAL.SPECTRUM_FLUX]);
    s.kick = clamp01(a[SIGNAL.ONSET_LOW]); s.hat = clamp01(a[SIGNAL.ONSET_HIGH]); s.snare = this.snare;
    s.bpmConfidence = clamp01(a[SIGNAL.TEMPO_CONFIDENCE]); s.bpm = a[SIGNAL.TEMPO_BPM]; s.beatPhase = clamp01(a[SIGNAL.TEMPO_PHASE]);
    s.beat = clamp01(a[SIGNAL.TEMPO_BEAT]) * clamp01((s.bpmConfidence - .25) / .5);
    if (this.manualTempo !== null) {
      if (this.origin === null || time < this.origin) { this.origin = time; this.manualBeat = -1; }
      const beats = (time - this.origin) * this.manualTempo / 60, step = Math.floor(beats);
      if (step !== this.manualBeat) { this.manualBeat = step; this.emitBeat(); }
      s.bpm = this.manualTempo; s.bpmConfidence = 1; s.beatPhase = beats - step; s.beat = Math.exp(-5 * (beats - step) * 60 / this.manualTempo);
    }
    return s;
  }
  dispose() { for (const off of this.off) off(); this.fallback.dispose(); this.clearListeners(); }
}

import { clamp01, decay, SourceEvents, type Signals } from "./SignalSource";

/** Synthetic clock; no timers, allocations, or audio playback in the frame loop. */
export class FakeSource extends SourceEvents {
  private start: number | null = null;
  private previous: number | null = null;
  private lastStep = -1;
  private tempo: number;
  constructor(bpm = 110) { super(); this.tempo = Math.max(40, Math.min(200, bpm)); }
  setBpm(bpm: number) { this.tempo = Math.max(40, Math.min(200, bpm)); this.start = null; this.lastStep = -1; this.previous = null; }
  read(time: number): Readonly<Signals> {
    if (!Number.isFinite(time)) return this.signals;
    if (this.start === null || (this.previous !== null && time < this.previous)) { this.start = time; this.lastStep = -1; this.previous = time; }
    const dt = Math.max(0, time - (this.previous ?? time));
    this.previous = time;
    const beats = (time - this.start) * this.tempo / 60;
    const step = Math.floor(beats * 2);
    const s = this.signals;
    s.beat = decay(s.beat, dt, 5); s.kick = decay(s.kick, dt, 8);
    s.snare = decay(s.snare, dt, 10); s.hat = decay(s.hat, dt, 15);
    if (step !== this.lastStep) {
      // On a dropped frame, report the current subdivision once instead of flooding listeners.
      if (Math.floor(step / 2) > Math.floor(this.lastStep / 2)) {
        s.beat = 1; this.emitBeat();
        if (Math.floor(step / 2) % 2 === 0) { s.kick = 1; this.emitOnset("kick"); }
        else { s.snare = 1; this.emitOnset("snare"); }
      }
      s.hat = 1; this.emitOnset("hat");
      this.lastStep = step;
    }
    const noise = (Math.sin(time * 7.3) + Math.sin(time * 17.1)) * 0.025;
    s.bass = clamp01(0.18 + s.kick * 0.72 + noise);
    s.mid = clamp01(0.16 + s.snare * 0.55 + noise);
    s.treble = clamp01(0.12 + s.hat * 0.45 + noise);
    s.level = clamp01((s.bass + s.mid + s.treble) / 3);
    s.brightness = clamp01((s.mid + 2 * s.treble) / 3);
    s.flux = clamp01((s.kick + s.snare + s.hat) / 3);
    s.beatPhase = beats - Math.floor(beats); s.bpm = this.tempo; s.bpmConfidence = 1;
    return s;
  }
  dispose() { this.clearListeners(); }
}

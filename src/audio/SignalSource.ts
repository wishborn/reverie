export type OnsetKind = "kick" | "snare" | "hat";
export interface Signals {
  bass: number; mid: number; treble: number; level: number;
  beat: number; beatPhase: number; bpm: number; bpmConfidence: number;
  kick: number; snare: number; hat: number; brightness: number; flux: number;
}
export type Unsubscribe = () => void;

/** The returned object is reused; read its values before the next call. Time is monotonic seconds. */
export interface SignalSource {
  read(time: number): Readonly<Signals>;
  onBeat(listener: () => void): Unsubscribe;
  onOnset(listener: (kind: OnsetKind) => void): Unsubscribe;
  onSilence(listener: () => void): Unsubscribe;
  dispose(): void;
}

export const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
export const decay = (value: number, seconds: number, rate: number) => value * Math.exp(-Math.max(0, seconds) * rate);

export abstract class SourceEvents implements SignalSource {
  protected readonly signals: Signals = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0, beatPhase: 0, bpm: 0, bpmConfidence: 0, kick: 0, snare: 0, hat: 0, brightness: 0, flux: 0 };
  private readonly beats: (() => void)[] = [];
  private readonly onsets: ((kind: OnsetKind) => void)[] = [];
  private readonly silences: (() => void)[] = [];
  onBeat(listener: () => void): Unsubscribe { this.beats.push(listener); return () => { const i = this.beats.indexOf(listener); if (i >= 0) this.beats.splice(i, 1); }; }
  onOnset(listener: (kind: OnsetKind) => void): Unsubscribe { this.onsets.push(listener); return () => { const i = this.onsets.indexOf(listener); if (i >= 0) this.onsets.splice(i, 1); }; }
  onSilence(listener: () => void): Unsubscribe { this.silences.push(listener); return () => { const i = this.silences.indexOf(listener); if (i >= 0) this.silences.splice(i, 1); }; }
  protected emitBeat() { for (let i = 0; i < this.beats.length; i++) this.beats[i](); }
  protected emitOnset(kind: OnsetKind) { for (let i = 0; i < this.onsets.length; i++) this.onsets[i](kind); }
  protected emitSilence() { for (let i = 0; i < this.silences.length; i++) this.silences[i](); }
  protected clearListeners() { this.beats.length = 0; this.onsets.length = 0; this.silences.length = 0; }
  abstract read(time: number): Readonly<Signals>;
  abstract dispose(): void;
}

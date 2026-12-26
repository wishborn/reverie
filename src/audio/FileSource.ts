import { clamp01, decay, SourceEvents, type OnsetKind, type Signals } from "./SignalSource";

/** Temporary Web Audio analysis; the media element also plays the selected local file. */
export class FileSource extends SourceEvents {
  readonly audio: HTMLAudioElement;
  private readonly context: AudioContext;
  private readonly analyser: AnalyserNode;
  private readonly spectrum: Uint8Array<ArrayBuffer>;
  private readonly waveform: Float32Array<ArrayBuffer>;
  private readonly url: string;
  private previousTime: number | null = null;
  private previousBass = 0; private previousMid = 0; private previousTreble = 0;
  private lastKick = -Infinity; private lastSnare = -Infinity; private lastHat = -Infinity;
  private lastBeat = -Infinity; private silenceSince: number | null = null; private silent = false;
  private disposed = false;
  private manualTempo: number | null = null; private manualOrigin: number | null = null; private manualBeat = -1;

  constructor(file: File) {
    super();
    this.context = new AudioContext();
    this.audio = new Audio();
    this.url = URL.createObjectURL(file);
    this.audio.src = this.url;
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.65;
    this.spectrum = new Uint8Array(this.analyser.frequencyBinCount);
    this.waveform = new Float32Array(this.analyser.fftSize);
    const media = this.context.createMediaElementSource(this.audio);
    media.connect(this.analyser);
    this.analyser.connect(this.context.destination);
  }
  async play(): Promise<void> {
    if (this.disposed) return;
    await this.context.resume();
    await this.audio.play();
  }
  pause(): void { this.audio.pause(); }
  setTempoOverride(bpm: number | null) {
    this.manualTempo = bpm === null ? null : Math.max(40, Math.min(200, bpm));
    this.manualOrigin = null; this.manualBeat = -1;
    if (bpm === null) { this.signals.bpm = 0; this.signals.bpmConfidence = 0; this.lastBeat = -Infinity; }
  }
  /** A recording receives only the user-selected file's audio, not a generated soundtrack. */
  recordingAudio(): { stream: MediaStream; release: () => void } {
    if (this.disposed) throw new Error("The selected audio file is no longer available.");
    const destination = this.context.createMediaStreamDestination();
    this.analyser.connect(destination);
    return { stream: destination.stream, release: () => { try { this.analyser.disconnect(destination); } catch { /* Source already disposed. */ } destination.stream.getTracks().forEach(track => track.stop()); } };
  }
  read(time: number): Readonly<Signals> {
    const s = this.signals;
    if (this.disposed || !Number.isFinite(time)) return s;
    const dt = this.previousTime === null ? 0 : Math.max(0, Math.min(1, time - this.previousTime));
    this.previousTime = time;
    this.analyser.getByteFrequencyData(this.spectrum);
    this.analyser.getFloatTimeDomainData(this.waveform);
    let bass = 0, mid = 0, treble = 0, bassCount = 0, midCount = 0, trebleCount = 0, weighted = 0, total = 0, rms = 0;
    const hzPerBin = this.context.sampleRate / this.analyser.fftSize;
    for (let i = 1; i < this.spectrum.length; i++) {
      const value = this.spectrum[i] / 255, hz = i * hzPerBin;
      if (hz < 250) { bass += value; bassCount++; }
      else if (hz < 2000) { mid += value; midCount++; }
      else if (hz < 12000) { treble += value; trebleCount++; }
      weighted += value * i / this.spectrum.length; total += value;
    }
    for (let i = 0; i < this.waveform.length; i++) rms += this.waveform[i] * this.waveform[i];
    s.bass = clamp01(bass / Math.max(1, bassCount)); s.mid = clamp01(mid / Math.max(1, midCount)); s.treble = clamp01(treble / Math.max(1, trebleCount));
    s.level = clamp01(Math.sqrt(rms / this.waveform.length) * 2.5);
    s.brightness = total ? clamp01(weighted / total) : 0;
    const db = Math.max(0, s.bass - this.previousBass), dm = Math.max(0, s.mid - this.previousMid), dh = Math.max(0, s.treble - this.previousTreble);
    s.flux = clamp01((db + dm + dh) * 2);
    s.beat = decay(s.beat, dt, 5); s.kick = decay(s.kick, dt, 8); s.snare = decay(s.snare, dt, 10); s.hat = decay(s.hat, dt, 15);
    if (db > 0.12 && s.bass > 0.22 && time - this.lastKick > 0.22) {
      s.kick = 1; this.lastKick = time; this.emitOnset("kick");
      if (time - this.lastBeat > 0.32) {
        const interval = time - this.lastBeat;
        if (Number.isFinite(interval) && interval < 1.5) { s.bpm = Math.min(200, Math.max(40, 60 / interval)); s.bpmConfidence = 0.35; }
        this.lastBeat = time;
        if (this.manualTempo === null) { s.beat = 1; this.emitBeat(); }
      }
    }
    if (dm > 0.12 && s.mid > 0.18 && time - this.lastSnare > 0.15) { s.snare = 1; this.lastSnare = time; this.emitOnset("snare"); }
    if (dh > 0.10 && s.treble > 0.14 && time - this.lastHat > 0.10) { s.hat = 1; this.lastHat = time; this.emitOnset("hat"); }
    if (this.manualTempo !== null) {
      if (this.manualOrigin === null || time < this.manualOrigin) { this.manualOrigin = time; this.manualBeat = -1; }
      const beats = (time - this.manualOrigin) * this.manualTempo / 60, step = Math.floor(beats);
      if (step !== this.manualBeat) { this.manualBeat = step; s.beat = 1; this.emitBeat(); }
      s.bpm = this.manualTempo; s.bpmConfidence = 1; s.beatPhase = beats - step;
    } else s.beatPhase = s.bpm && Number.isFinite(this.lastBeat) ? ((time - this.lastBeat) * s.bpm / 60) % 1 : 0;
    if (s.level < 0.01) {
      if (this.silenceSince === null) this.silenceSince = time;
      if (!this.silent && time - this.silenceSince >= 2) { this.silent = true; this.emitSilence(); }
    } else { this.silenceSince = null; this.silent = false; }
    this.previousBass = s.bass; this.previousMid = s.mid; this.previousTreble = s.treble;
    return s;
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.audio.pause(); this.audio.removeAttribute("src"); this.audio.load();
    this.analyser.disconnect(); URL.revokeObjectURL(this.url); this.clearListeners(); void this.context.close();
  }
}
// Keep the onset names explicit for the eventual fancy-audio adapter.
export type FileOnset = OnsetKind;

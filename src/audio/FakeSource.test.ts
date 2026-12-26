import { describe, expect, it } from "vitest";
import { FakeSource } from "./FakeSource";
import { decay } from "./SignalSource";

describe("fake signal source", () => {
  it("keeps a stable signal object and emits beats and onsets at the selected tempo", () => {
    const source = new FakeSource(120);
    let beats = 0;
    const onsets: string[] = [];
    const off = source.onBeat(() => beats++);
    source.onOnset((kind) => onsets.push(kind));
    const signal = source.read(0);
    expect(signal.beat).toBe(1);
    expect(signal.kick).toBe(1);
    expect(onsets).toEqual(["kick", "hat"]);
    expect(source.read(0.125)).toBe(signal);
    expect(signal.beatPhase).toBeCloseTo(0.25);
    expect(signal.beat).toBeLessThan(1);
    source.read(0.25);
    expect(onsets.at(-1)).toBe("hat");
    source.read(0.5);
    expect(beats).toBe(2);
    expect(signal.snare).toBe(1);
    expect(signal.beatPhase).toBeCloseTo(0);
    off(); source.read(1);
    expect(beats).toBe(2);
    for (const key of ["bass", "mid", "treble", "level", "beat", "beatPhase", "kick", "snare", "hat", "brightness", "flux"] as const) {
      expect(signal[key]).toBeGreaterThanOrEqual(0);
      expect(signal[key]).toBeLessThanOrEqual(1);
    }
  });
  it("changes tempo, decays envelopes by elapsed time, and doesn't emit a backlog", () => {
    const source = new FakeSource(60);
    let beats = 0;
    source.onBeat(() => beats++);
    source.read(0); source.read(0.1);
    expect(source.read(0.2).beat).toBeCloseTo(Math.exp(-1));
    source.setBpm(120); source.read(3);
    expect(beats).toBe(2);
    source.read(8);
    expect(beats).toBe(3);
    source.dispose(); source.read(8.5);
    expect(beats).toBe(3);
  });
  it("detects a beat crossed between frames even when the current subdivision is a hat", () => {
    const source = new FakeSource(120);
    let beats = 0;
    source.onBeat(() => beats++);
    source.read(0.25); source.read(1.01);
    expect(beats).toBe(2);
  });
  it("decays consistently across frame sizes", () => {
    expect(decay(decay(1, 0.1, 5), 0.1, 5)).toBeCloseTo(decay(1, 0.2, 5));
    expect(decay(1, -1, 5)).toBe(1);
  });
});

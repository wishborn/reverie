import { describe, expect, it } from "vitest";
import { SIGNAL, SIGNAL_COUNT } from "@particle-academy/fancy-audio/analysis";
import type { AudioInput } from "@particle-academy/fancy-audio";
import { FancySource } from "./FancySource";

function input() {
  const signals = new Float32Array(SIGNAL_COUNT), listeners = new Map<string, Set<(value: never) => void>>();
  const state = { status: "running" };
  const fake = { signals, state, on(name: string, fn: (value: never) => void) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name)!.add(fn); return () => listeners.get(name)!.delete(fn); } };
  return { signals, state, fake: fake as unknown as AudioInput, emit(name: string) { for (const fn of listeners.get(name) ?? []) fn(signals as never); } };
}
describe("fancy-audio adapter", () => {
  it("maps the stable grouped signals without allocating a new frame", () => {
    const { fake, signals } = input(), source = new FancySource(fake);
    signals[SIGNAL.BAND_LOW] = .2; signals[SIGNAL.BAND_MID] = .4; signals[SIGNAL.BAND_HIGH] = .6;
    signals[SIGNAL.LEVEL_NORMALIZED] = .3; signals[SIGNAL.SPECTRUM_BRIGHTNESS] = .7; signals[SIGNAL.SPECTRUM_FLUX] = .5;
    signals[SIGNAL.TEMPO_BPM] = 128; signals[SIGNAL.TEMPO_PHASE] = .25; signals[SIGNAL.TEMPO_CONFIDENCE] = 1; signals[SIGNAL.TEMPO_BEAT] = .8;
    const s = source.read(0);
    expect(s.bass).toBeCloseTo(.2); expect(s.mid).toBeCloseTo(.4); expect(s.treble).toBeCloseTo(.6);
    expect(s.level).toBeCloseTo(.3); expect(s.brightness).toBeCloseTo(.7); expect(s.flux).toBeCloseTo(.5);
    expect(s.bpm).toBe(128); expect(s.beatPhase).toBeCloseTo(.25); expect(s.beat).toBeCloseTo(.8); expect(source.read(.01)).toBe(s);
    source.dispose();
  });
  it("suppresses mid hits when low or high fire in the same analysis frame", () => {
    const { fake, signals, emit } = input(), source = new FancySource(fake), hits: string[] = [];
    source.onOnset(kind => hits.push(kind));
    signals[SIGNAL.ONSET_MID] = 1; signals[SIGNAL.ONSET_LOW] = 1; emit("frame");
    expect(hits).toEqual(["kick"]); expect(source.read(0).snare).toBe(0);
    signals[SIGNAL.ONSET_LOW] = 0; signals[SIGNAL.ONSET_HIGH] = 1; emit("frame");
    expect(hits).toEqual(["kick", "hat"]); expect(source.read(.1).snare).toBe(0);
    signals[SIGNAL.ONSET_HIGH] = 0; emit("frame");
    expect(hits).toEqual(["kick", "hat", "snare"]); expect(source.read(.2).snare).toBeGreaterThan(0);
  });
  it("fades beat output and suppresses beat events when confidence is low", () => {
    const { fake, signals, emit } = input(), source = new FancySource(fake); let beats = 0;
    source.onBeat(() => beats++); signals[SIGNAL.TEMPO_BEAT] = 1;
    signals[SIGNAL.TEMPO_CONFIDENCE] = .2; emit("beat"); expect(source.read(0).beat).toBe(0); expect(beats).toBe(0);
    signals[SIGNAL.TEMPO_CONFIDENCE] = .5; expect(source.read(.1).beat).toBeCloseTo(.5); emit("beat"); expect(beats).toBe(1);
  });
  it("falls back to the synthetic pulse when capture is unavailable or stops", () => {
    const { fake, state } = input(), source = new FancySource(fake); let beats = 0;
    source.onBeat(() => beats++); state.status = "denied";
    expect(source.read(0).bpmConfidence).toBe(1); expect(beats).toBe(1);
    state.status = "stopped"; expect(source.read(1).level).toBeGreaterThan(0);
  });
});

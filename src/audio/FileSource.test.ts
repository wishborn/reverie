import { afterEach, describe, expect, it, vi } from "vitest";
import { FileSource } from "./FileSource";

describe("file source", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("reads stable buffers, emits an onset and silence, and releases browser resources", async () => {
    let active = true, closed = false, paused = false, disconnected = false, revoked = "";
    const analyser = {
      fftSize: 2048, frequencyBinCount: 1024, smoothingTimeConstant: 0,
      getByteFrequencyData(data: Uint8Array) { data.fill(0); if (active) data.fill(200, 1, 10); },
      getFloatTimeDomainData(data: Float32Array) { data.fill(active ? 0.2 : 0); },
      connect() {}, disconnect() { disconnected = true; },
    };
    class Context {
      sampleRate = 48000; destination = {};
      createAnalyser() { return analyser; }
      createMediaElementSource() { return { connect() {} }; }
      async resume() {} async close() { closed = true; }
    }
    class Media {
      src = "";
      async play() {} pause() { paused = true; } removeAttribute() {} load() {}
    }
    vi.stubGlobal("AudioContext", Context); vi.stubGlobal("Audio", Media);
    vi.stubGlobal("URL", { createObjectURL: () => "blob:test", revokeObjectURL: (url: string) => { revoked = url; } });
    const source = new FileSource(new File([""], "sound.wav"));
    const events: string[] = [];
    source.onBeat(() => events.push("beat"));
    source.onOnset((kind) => events.push(kind));
    source.onSilence(() => events.push("silence"));
    await source.play();
    const signal = source.read(0);
    expect(signal.bass).toBeGreaterThan(0.2);
    expect(signal.level).toBeGreaterThan(0);
    expect(events).toContain("kick");
    expect(events).toContain("beat");
    expect(source.read(0.1)).toBe(signal);
    expect(events.filter((event) => event === "beat")).toHaveLength(1);
    events.length = 0;
    source.setTempoOverride(120); source.read(.2); source.read(.69); source.read(.71);
    expect(events.filter(event => event === "beat")).toHaveLength(2);
    expect(source.read(.72).bpm).toBe(120);
    source.setTempoOverride(null);
    active = false;
    source.read(1); source.read(3.1); source.read(4);
    expect(events.filter((event) => event === "silence")).toHaveLength(1);
    source.dispose(); source.dispose();
    expect({ paused, disconnected, closed, revoked }).toEqual({ paused: true, disconnected: true, closed: true, revoked: "blob:test" });
  });
});

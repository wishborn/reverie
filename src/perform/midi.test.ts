import { describe, expect, it } from "vitest";
import { bindMidi, matches, parseMidi, validMapping, type MidiMapping } from "./midi";
describe("MIDI learn", () => {
  it("parses controller and note messages and rejects other messages", () => {
    expect(parseMidi([0xb2, 74, 64])).toEqual({ kind: "cc", channel: 2, number: 74, value: 64 / 127, pressed: true });
    expect(parseMidi([0x92, 60, 0])?.pressed).toBe(false); expect(parseMidi([0x82, 60, 99])?.value).toBe(0);
    expect(parseMidi([0xf0, 1, 2])).toBeNull(); expect(parseMidi([0xb0, 128, 1])).toBeNull();
  });
  it("replaces a mapping when relearning and matches the device and channel", () => {
    const a: MidiMapping = { device: "controller", channel: 2, kind: "cc", number: 74, target: "slider:colour.hue" };
    expect(validMapping(a)).toBe(true); expect(validMapping({ ...a, channel: 16 })).toBe(false);
    const message = parseMidi([0xb2, 74, 127])!;
    expect(matches(a, "controller", message)).toBe(true); expect(matches(a, "other", message)).toBe(false);
    const b = { ...a, target: "pad:flash" }; expect(bindMidi([a], b)).toEqual([b]);
    expect(bindMidi([b], { ...b, number: 12 })).toEqual([{ ...b, number: 12 }]);
    expect(JSON.parse(JSON.stringify(b))).toEqual(b);
  });
});

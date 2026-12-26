import { describe, expect, it } from "vitest";
import { TapTempo } from "./tapTempo";
import { Performer } from "./performer";
import { crossfadePresets } from "./crossfade";
import { FIRST_LIGHT } from "../visual/preset";
import { STARTERS } from "../presets/starters";
describe("performer", () => {
  it("estimates tempo from taps, rejects accidental doubles, and resets after a pause", () => {
    const tap = new TapTempo(); expect(tap.tap(0)).toBeNull(); expect(tap.tap(500)).toBe(120);
    expect(tap.tap(600)).toBeNull(); expect(tap.tap(1000)).toBe(120);
    expect(tap.tap(3000)).toBeNull(); expect(tap.tap(3750)).toBe(80);
  });
  it("blocks strobe in safe mode and protects every performer action", () => {
    const p = new Performer(); p.act("strobe", true, 0); expect(p.strobe).toBe(false);
    p.setSafe(false, 0); p.act("strobe", true, 1); expect(p.strobe).toBe(true); expect(p.limited()).toBe(true);
    p.setSafe(true, 2); expect(p.strobe).toBe(false); p.setSafe(false, 3); expect(p.limited()).toBe(true);
    p.act("blackout", true, 30); expect(p.limited()).toBe(true);
    p.act("blackout", true, 100); expect(p.limited()).toBe(true);
    p.setSafe(true, 111); p.setSafe(false, 112); expect(p.limited()).toBe(false);
    p.act("hold", true, 120); expect(p.hold).toBe(true); p.act("hold", false, 121); expect(p.hold).toBe(false);
  });
  it("records momentary pad events without acting on release", () => {
    const p = new Performer(); p.act("flash", true, 2); p.act("burst", true, 3); p.act("cut", true, 4); p.act("cut", false, 5);
    expect(p.flashAt).toBe(2); expect(p.burstAt).toBe(3); expect(p.cut).toBe(1); expect(p.limited()).toBe(true);
  });
  it("crossfades continuously, clamps input, and preserves both endpoints", () => {
    const b = STARTERS[1], mid = crossfadePresets(FIRST_LIGHT, b, .5);
    expect(mid.preset.colour.hue).toBeCloseTo((FIRST_LIGHT.colour.hue + b.colour.hue) / 2);
    expect(crossfadePresets(FIRST_LIGHT, b, -1).preset).toEqual(FIRST_LIGHT);
    expect(crossfadePresets(FIRST_LIGHT, b, 2).preset).toEqual(b);
    expect(crossfadePresets(FIRST_LIGHT, b, NaN).preset).toEqual(FIRST_LIGHT);
  });
});

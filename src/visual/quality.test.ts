import { describe, expect, it } from "vitest";
import { QualityGovernor, TIERS } from "./quality";
function frames(g: QualityGovernor, ms: number, seconds: number) { for (let i = 0; i < Math.ceil(seconds * 1000 / ms); i++) g.observe(ms); }
describe("adaptive quality", () => {
  it("backs off only after sustained slow frames and recovers slowly after headroom", () => {
    const g = new QualityGovernor(3, false); expect(g.tier).toBe(2);
    frames(g, 30, 2); expect(g.tier).toBe(2);
    frames(g, 30, 2); expect(g.tier).toBe(1);
    frames(g, 16.7, 8); expect(g.tier).toBe(1);
    frames(g, 16.7, 4); expect(g.tier).toBe(2);
  });
  it("uses cooldown and preset ceilings; a weak phone targets 30 fps", () => {
    const g = new QualityGovernor(3, true); expect(g.targetFps).toBe(30);
    g.setMode("battery"); expect(g.tier).toBe(1);
    frames(g, 25, 20); expect(g.tier).toBe(1);
    frames(g, 50, 4); expect(g.tier).toBe(0);
    frames(g, 25, 4); expect(g.tier).toBe(0);
    frames(g, 25, 8); expect(g.tier).toBe(1);
    g.setMode("max"); frames(g, 25, 11); expect(g.tier).toBe(2);
  });
  it("backs off on sustained very slow but visible frames", () => {
    const g = new QualityGovernor(3, false); frames(g, 500, 4); expect(g.tier).toBe(1);
  });
  it("ignores background-sized gaps and each tier reduces work", () => {
    const g = new QualityGovernor(3, false); frames(g, 30, 2); g.observe(3000); frames(g, 30, 2); expect(g.tier).toBe(2);
    for (let i = 1; i < TIERS.length; i++) { expect(TIERS[i].scale).toBeGreaterThan(TIERS[i - 1].scale); expect(TIERS[i].particles).toBeGreaterThan(TIERS[i - 1].particles); expect(TIERS[i].detail).toBeGreaterThan(TIERS[i - 1].detail); }
  });
});

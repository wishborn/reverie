import { expect, it } from "vitest";
import { SafeGlow } from "./SafeGlow";

it("bounds brightness and holds rapid reversals below three per second", () => {
  const glow = new SafeGlow();
  const first = glow.update(1, 0, 0.1);
  const turn = glow.update(0, 0.1, 0.1);
  expect(first).toBeGreaterThan(turn);
  expect(glow.update(1, 0.2, 0.1)).toBe(turn);
  const next = glow.update(1, 0.6, 0.1);
  expect(next).toBeGreaterThan(turn);
  for (let i = 1; i < 200; i++) {
    const value = glow.update(i % 2, 0.6 + i * 0.1, 0.1);
    expect(value).toBeGreaterThanOrEqual(0.28);
    expect(value).toBeLessThanOrEqual(0.4);
  }
});

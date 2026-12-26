import { expect, it } from "vitest";
import { FinalLimiter, MAX_OUTPUT_CHANGE_PER_SECOND } from "./FinalLimiter";

it("bounds final-output changes in linear light and caps long frame gaps", () => {
  const limiter = new FinalLimiter(true);
  expect(limiter.advance(1 / 60)).toBeCloseTo(MAX_OUTPUT_CHANGE_PER_SECOND / 60);
  expect(limiter.advance(10)).toBeCloseTo(MAX_OUTPUT_CHANGE_PER_SECOND * 0.1);
});

it("accumulates enough time for an 8-bit target to make a representable safe step", () => {
  const limiter = new FinalLimiter(false);
  expect(limiter.advance(1 / 120)).toBeNull();
  expect(limiter.advance(1 / 120)).toBeNull();
  expect(limiter.advance(1 / 120)).toBeNull();
  const step = limiter.advance(1 / 120);
  expect(step).toBeGreaterThan(1 / 255);
  expect(step).toBeCloseTo(MAX_OUTPUT_CHANGE_PER_SECOND / 30);
  expect(limiter.advance(1 / 120)).toBeNull();
});

it("bypasses the cap only when explicitly disabled, and resumes it immediately", () => {
  const limiter = new FinalLimiter(true);
  expect(limiter.advance(1 / 60, false)).toBe(1);
  expect(limiter.advance(1 / 60, true)).toBeCloseTo(MAX_OUTPUT_CHANGE_PER_SECOND / 60);
});

it("limits rapid full-brightness requests even across alternating frames", () => {
  const limiter = new FinalLimiter(true); let value = 0, minimum = 1, maximum = 0;
  for (let i = 0; i < 60; i++) {
    const desired = i % 2 ? 0 : 1, limit = limiter.advance(1 / 60)!;
    value += Math.max(-limit, Math.min(limit, desired - value));
    minimum = Math.min(minimum, value); maximum = Math.max(maximum, value);
  }
  expect(maximum - minimum).toBeLessThan(MAX_OUTPUT_CHANGE_PER_SECOND);
  expect(limiter.advance(.0002)).toBeCloseTo(.0002 * MAX_OUTPUT_CHANGE_PER_SECOND);
});

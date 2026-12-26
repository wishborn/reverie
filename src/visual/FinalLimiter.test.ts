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

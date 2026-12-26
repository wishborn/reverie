import { describe, expect, it } from "vitest";
import { compileExpression, MAX_EXPRESSION_DEPTH, MAX_EXPRESSION_LENGTH, parseExpression, protectExpressionOutput } from "./expression";
import { Performer } from "../perform/performer";
import { FinalLimiter, MAX_OUTPUT_CHANGE_PER_SECOND } from "./FinalLimiter";
import type { Signals } from "../audio/SignalSource";

const signals: Signals = { bass: .5, mid: .25, treble: .2, level: .7, beat: .9, beatPhase: .4, bpm: 120, bpmConfidence: .8, kick: .3, snare: .4, hat: .6, brightness: .8, flux: .15 };
const value = (source: string, time = 0) => compileExpression(source)(signals, time);

describe("safe expressions", () => {
  it("parses a clean AST and applies arithmetic precedence and right-associative powers", () => {
    expect(parseExpression("bass * 2")).toEqual({ type: "binary", op: "*", left: { type: "signal", name: "bass" }, right: { type: "number", value: 2 } });
    expect(value("1 + 2 * 3 ^ 2")).toBe(19);
    expect(value("2 ** 3 ** 2")).toBe(512);
    expect(value("-2 ^ 2")).toBe(-4);
    expect(value("(-2) ^ 2")).toBe(4);
    expect(value("12 / 5 % 2")).toBeCloseTo(.4);
    expect(value(".5 + bass * .3 * sin(time)", Math.PI / 2)).toBeCloseTo(.65);
  });
  it("supports signal names, comparisons, logical operators and lazy nested conditionals", () => {
    expect(value("beat > .8 ? 1 : 1/0")).toBe(1);
    expect(value("bass < 0 ? 1 : mid < .5 ? 2 : 3")).toBe(2);
    expect(value("kick <= snare && hat != 0 ? bpm + beatPhase + flux : 0")).toBeCloseTo(120.55);
    expect(value("!(level == 0) || 0")).toBe(1);
    expect(value("0 && 1/0")).toBe(0);
  });
  it("implements the function set with explicit arity and deterministic noise", () => {
    expect(value("cos(0)+sin(0)+tan(0)+abs(-2)+floor(1.9)+fract(-1.25)")).toBeCloseTo(4.75);
    expect(value("asin(0)+acos(1)+atan(0)+atan2(0,1)+log(1)+log10(100)")).toBeCloseTo(2);
    expect(value("min(3,2,1) + max(1,2,3)")).toBe(4);
    expect(value("clamp(3,0,1)+mix(1,3,.5)+step(.5,.6)+smoothstep(0,1,.5)")).toBeCloseTo(4.5);
    expect(value("pulse(2.25,.5) + pulse(2.75,.5)")).toBe(1);
    expect(value("noise(2)")).toBe(value("noise(2)"));
    expect(value("noise(2)")).toBeGreaterThanOrEqual(0);
    expect(value("noise(2)")).toBeLessThan(1);
    expect(() => compileExpression("sin() ")).toThrow(/expects/);
    expect(() => compileExpression("clamp(1,2)")).toThrow(/expects/);
    expect(() => compileExpression("min(1)")).toThrow(/expects/);
  });
  it("rejects unknown identifiers, property access, code, unbounded length and nesting", () => {
    for (const source of ["constructor", "__proto__", "globalThis", "bass.constructor", "window.alert(1)", "sin.constructor('x')", "this", "[1]", "a=1", "sin(0); alert(1)", "while(1)", "1e999"]) {
      expect(() => compileExpression(source), source).toThrow();
    }
    expect(() => compileExpression("1".repeat(MAX_EXPRESSION_LENGTH + 1))).toThrow(/characters/);
    expect(() => compileExpression("(".repeat(MAX_EXPRESSION_DEPTH + 1) + "1" + ")".repeat(MAX_EXPRESSION_DEPTH + 1))).toThrow(/depth/);
    expect(() => compileExpression(Array(40).fill("1").join("+"))).toThrow(/depth/);
  });
  it("forces the final limiter for expressions even with safe mode off", () => {
    const performer = new Performer(); performer.setSafe(false, 0);
    protectExpressionOutput([{ source: "bass" }], performer); expect(performer.limited()).toBe(false);
    protectExpressionOutput([{ source: "expression" }], performer); expect(performer.limited()).toBe(true);
    expect(new FinalLimiter(true).advance(.05, performer.limited())).toBeCloseTo(.05 * MAX_OUTPUT_CHANGE_PER_SECOND);
  });
});

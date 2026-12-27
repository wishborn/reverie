import { describe, expect, it } from "vitest";
import { FIRST_LIGHT } from "../visual/preset";
import { initialScene, saveLastScene } from "./lastScene";
import { NEW_STARTERS } from "./starters";

describe("starting and restoring scenes", () => {
  it("picks from the new compositions on an untouched visit", () => {
    const storage = { getItem: () => null, setItem: () => {} };
    expect(initialScene(storage, () => 0).name).toBe(NEW_STARTERS[0].name);
    expect(initialScene(storage, () => .999).name).toBe(NEW_STARTERS.at(-1)?.name);
    expect(NEW_STARTERS.every(scene => scene.name !== "First light")).toBe(true);
  });
  it("restores a changed scene, including First light, and validates stored data", () => {
    let saved = "";
    const storage = { getItem: () => saved || null, setItem: (_key: string, value: string) => { saved = value; } };
    saveLastScene(FIRST_LIGHT, storage);
    expect(initialScene(storage, () => .5)).toEqual(FIRST_LIGHT);
    saved = '{"version":999}';
    expect(initialScene(storage, () => 0).name).toBe(NEW_STARTERS[0].name);
    saved = "x".repeat(1_000_001);
    expect(initialScene(storage, () => 0).name).toBe(NEW_STARTERS[0].name);
  });
  it("still works when browser storage is blocked", () => {
    const storage = { getItem: (): string => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(initialScene(storage, () => 0).name).toBe(NEW_STARTERS[0].name);
    expect(() => saveLastScene(FIRST_LIGHT, storage)).not.toThrow();
  });
});

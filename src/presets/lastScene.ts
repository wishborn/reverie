import { parsePreset, type Preset } from "../visual/preset";
import { NEW_STARTERS } from "./starters";

const KEY = "reverie.lastScene";
type SceneStorage = Pick<Storage, "getItem" | "setItem">;

export function initialScene(storage?: SceneStorage, random: () => number = Math.random): Preset {
  try {
    const saved = (storage ?? window.localStorage).getItem(KEY);
    if (saved && saved.length <= 1_000_000) return parsePreset(JSON.parse(saved));
  } catch { /* Invalid or unavailable storage falls back to a starter. */ }
  const index = Math.max(0, Math.min(NEW_STARTERS.length - 1, Math.floor(random() * NEW_STARTERS.length)));
  return parsePreset(NEW_STARTERS[index]);
}

export function saveLastScene(preset: Preset, storage?: SceneStorage): void {
  try { (storage ?? window.localStorage).setItem(KEY, JSON.stringify(preset)); } catch { /* Visuals remain usable when storage is unavailable. */ }
}

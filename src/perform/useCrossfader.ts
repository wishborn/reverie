import { useCallback, useRef, useState } from "react";
import { FIRST_LIGHT, type Preset } from "../visual/preset";
import { STARTERS } from "../presets/starters";
import type { PresetPlayer } from "../presets/usePresetPlayer";
import type { Performer } from "./performer";
export interface CrossfadeChoice { id: string; preset: Preset }
export function useCrossfader(player: PresetPlayer, performer: Performer) {
  const [left, setLeftState] = useState<CrossfadeChoice>({ id: `starter:${FIRST_LIGHT.name}`, preset: FIRST_LIGHT });
  const [right, setRightState] = useState<CrossfadeChoice>({ id: `starter:${STARTERS[1].name}`, preset: STARTERS[1] });
  const [value, setValueState] = useState(0);
  const state = useRef({ left, right, value }); state.current = { left, right, value };
  const apply = useCallback((a: CrossfadeChoice, b: CrossfadeChoice, v: number) => { performer.protect(); player.crossfade(a.preset, b.preset, v); }, [performer, player.crossfade]);
  const setValue = useCallback((value: number) => { const v = Math.max(0, Math.min(1, value)); state.current.value = v; setValueState(v); apply(state.current.left, state.current.right, v); }, [apply]);
  const setLeft = useCallback((left: CrossfadeChoice) => { state.current.left = left; setLeftState(left); apply(left, state.current.right, state.current.value); }, [apply]);
  const setRight = useCallback((right: CrossfadeChoice) => { state.current.right = right; setRightState(right); apply(state.current.left, right, state.current.value); }, [apply]);
  return { left, right, value, setValue, setLeft, setRight };
}
export type Crossfader = ReturnType<typeof useCrossfader>;

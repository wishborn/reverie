import { parseGraph, type GraphResult } from "@particle-academy/fancy-audio/modulate";
import { flashingTarget, parameters } from "./modulation";
import type { Preset } from "./preset";

/** Validate untrusted graphs against both fancy-audio and this scene's controls. */
export function validateSceneGraph(graph: unknown, preset: Preset): GraphResult {
  const result = parseGraph(graph);
  if (!result.ok) return result;
  const targets = new Set(parameters(preset).map(item => item.target));
  const errors: { path: string; message: string }[] = [];
  result.graph.outputs.forEach((output, index) => {
    if (!targets.has(output.name)) errors.push({ path: `outputs[${index}].name`, message: "Unknown scene parameter" });
    if (flashingTarget(output.name) && output.flashing !== true) errors.push({ path: `outputs[${index}].flashing`, message: "Brightness and colour outputs must be flashing: true" });
  });
  return errors.length ? { ok: false, errors } : result;
}

export function removeGraphTargets(preset: Preset, prefix: string): Preset {
  if (!preset.audioGraph) return preset;
  return { ...preset, audioGraph: { ...preset.audioGraph, outputs: preset.audioGraph.outputs.filter(output => !output.name.startsWith(prefix)) } };
}

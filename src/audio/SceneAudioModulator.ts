import type { AudioInput } from "@particle-academy/fancy-audio";
import { SIGNAL, SIGNAL_COUNT } from "@particle-academy/fancy-audio/analysis";
import { Modulator, type GraphResult } from "@particle-academy/fancy-audio/modulate";
import { flashingTarget, parameters, type ModulationEvaluator } from "../visual/modulation";
import type { Preset } from "../visual/preset";

/** One bridge-visible graph, applied to named parameters after ordinary modulation. */
export class SceneAudioModulator {
  private engine = new Modulator();
  private readonly frame = new Float32Array(SIGNAL_COUNT);
  private targetKey = "";
  constructor(private readonly input: () => AudioInput, private readonly preset: () => Preset) { this.configure(preset()); }
  get graph() { return this.engine.graph; }
  get schema() { return this.engine.schema; }
  get active() { return this.engine.outputNames.length > 0; }
  private targets(preset: Preset) { return parameters(preset).map(p => p.target); }
  configure(preset: Preset) {
    const names = this.targets(preset), key = JSON.stringify(names);
    if (key === this.targetKey) return;
    this.targetKey = key;
    const flashingOutputs = names.filter(name => flashingTarget(name) && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name));
    this.engine = new Modulator(this.engine.graph, { flashingOutputs });
  }
  validate(graph: unknown): GraphResult {
    this.configure(this.preset());
    const result = this.engine.validate(graph); if (!result.ok) return result;
    const targets = new Set(this.targets(this.preset()));
    const errors: { path: string; message: string }[] = [];
    result.graph.outputs.forEach((output, index) => {
      if (!targets.has(output.name)) errors.push({ path: `outputs[${index}].name`, message: "Unknown scene parameter" });
      if (flashingTarget(output.name) && output.flashing !== true) errors.push({ path: `outputs[${index}].flashing`, message: "Brightness and colour outputs must be flashing: true" });
    });
    return errors.length ? { ok: false, errors } : result;
  }
  replace(graph: unknown): GraphResult {
    const checked = this.validate(graph); if (!checked.ok) return checked;
    return this.engine.replace(checked.graph);
  }
  snapshot() { return this.engine.snapshot(); }
  reset() { this.engine.reset(); }
  evaluate(time: number, target: ModulationEvaluator) {
    const input = this.input();
    if (!this.active || input.state.status !== "running") return;
    this.frame.set(input.signals);
    this.frame[SIGNAL.TEMPO_BEAT] *= Math.max(0, Math.min(1, (this.frame[SIGNAL.TEMPO_CONFIDENCE] - .25) / .5));
    const values = this.engine.evaluate(this.frame, time), names = this.engine.outputNames;
    for (let i = 0; i < values.length; i++) target.applyExternal(names[i], values[i]);
  }
}

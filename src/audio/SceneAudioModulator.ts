import type { AudioInput } from "@particle-academy/fancy-audio";
import { SIGNAL, SIGNAL_COUNT } from "@particle-academy/fancy-audio/analysis";
import { EMPTY_GRAPH, Modulator, type GraphResult, type ModulationGraph } from "@particle-academy/fancy-audio/modulate";
import { flashingTarget, parameters, type ModulationEvaluator } from "../visual/modulation";
import type { Preset } from "../visual/preset";
import { validateSceneGraph } from "../visual/graph";
import type { Signals } from "./SignalSource";

/** One bridge-visible graph, applied to named parameters after ordinary modulation. */
export class SceneAudioModulator {
  private engine = new Modulator();
  private readonly frame = new Float32Array(SIGNAL_COUNT);
  private targetKey = "";
  private sceneGraphKey: string | undefined;
  constructor(private readonly input: () => AudioInput, private readonly preset: () => Preset, private readonly onReplace?: (graph: ModulationGraph) => void) { this.configure(preset()); }
  get graph() { return this.engine.graph; }
  get schema() { return this.engine.schema; }
  get active() { return this.engine.outputNames.length > 0; }
  private targets(preset: Preset) { return parameters(preset).map(p => p.target); }
  configure(preset: Preset) {
    const names = this.targets(preset), key = JSON.stringify(names);
    if (key !== this.targetKey) {
      this.targetKey = key;
      const flashingOutputs = names.filter(name => flashingTarget(name) && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name));
      this.engine = new Modulator(this.engine.graph, { flashingOutputs });
    }
    const graphKey = JSON.stringify(preset.audioGraph ?? null);
    if (graphKey !== this.sceneGraphKey) {
      this.sceneGraphKey = graphKey;
      const graph = validateSceneGraph(preset.audioGraph ?? EMPTY_GRAPH, preset);
      if (graph.ok) this.engine.replace(graph.graph);
    }
  }
  validate(graph: unknown): GraphResult {
    this.configure(this.preset());
    return validateSceneGraph(graph, this.preset());
  }
  replace(graph: unknown): GraphResult {
    const checked = this.validate(graph); if (!checked.ok) return checked;
    const result = this.engine.replace(checked.graph);
    if (result.ok) this.onReplace?.(result.graph);
    return result;
  }
  snapshot() { return this.engine.snapshot(); }
  reset() { this.engine.reset(); }
  evaluate(time: number, target: ModulationEvaluator, fallback?: Readonly<Signals>) {
    const input = this.input();
    if (!this.active) return;
    if (input.state.status === "running") {
      this.frame.set(input.signals);
      this.frame[SIGNAL.TEMPO_BEAT] *= Math.max(0, Math.min(1, (this.frame[SIGNAL.TEMPO_CONFIDENCE] - .25) / .5));
    } else if (fallback) {
      this.frame.fill(0);
      this.frame[SIGNAL.TIME] = time; this.frame[SIGNAL.LEVEL_NORMALIZED] = fallback.level;
      this.frame[SIGNAL.BAND_LOW] = fallback.bass; this.frame[SIGNAL.BAND_MID] = fallback.mid; this.frame[SIGNAL.BAND_HIGH] = fallback.treble;
      this.frame[SIGNAL.ONSET_LOW] = fallback.kick; this.frame[SIGNAL.ONSET_MID] = fallback.snare; this.frame[SIGNAL.ONSET_HIGH] = fallback.hat;
      this.frame[SIGNAL.TEMPO_BEAT] = fallback.beat; this.frame[SIGNAL.TEMPO_PHASE] = fallback.beatPhase; this.frame[SIGNAL.TEMPO_BPM] = fallback.bpm; this.frame[SIGNAL.TEMPO_CONFIDENCE] = fallback.bpmConfidence;
      this.frame[SIGNAL.SPECTRUM_BRIGHTNESS] = fallback.brightness; this.frame[SIGNAL.SPECTRUM_FLUX] = fallback.flux;
    } else return;
    const values = this.engine.evaluate(this.frame, time), names = this.engine.outputNames;
    for (let i = 0; i < values.length; i++) target.applyExternal(names[i], values[i]);
  }
}

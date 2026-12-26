import { describe, expect, it, vi } from "vitest";
import { FIRST_LIGHT, parsePreset } from "./preset";
import { SHADER_LOOKS } from "./shaderSources";
import { createShaderUniforms, fragmentSource, MAX_SHADER_BYTES, ShaderWatchdog, SIGNAL_UNIFORMS, updateShaderSignals, validateShaderSource } from "./shader";
import { TIERS } from "./quality";
import { decodePreset, encodePreset } from "../presets/share";
import type { Signals } from "../audio/SignalSource";
import { createLayer } from "./layers";
import { ModulationEvaluator } from "./modulation";

describe("shader safety and wiring", () => {
  it("wires every audio signal into a reusable uniform", () => {
    const signals = Object.fromEntries(SIGNAL_UNIFORMS.map((name, i) => [name, i / 10])) as unknown as Signals;
    const uniforms = createShaderUniforms(), resolution = uniforms.uResolution.value;
    updateShaderSignals(uniforms, signals);
    for (const name of SIGNAL_UNIFORMS) expect(uniforms[`u${name[0].toUpperCase()}${name.slice(1)}`].value).toBe(signals[name]);
    expect(uniforms.uResolution.value).toBe(resolution);
    expect(TIERS.map(t => t.shaderSteps)).toEqual([8, 16, 32, 48]);
  });
  it("updates feedback, resolution and quality and keeps the last working material on a compile error", () => {
    const gl = {
      VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
      createShader: () => ({ source: "" }), createProgram: () => ({}),
      shaderSource: (s: { source: string }, text: string) => { s.source = text; },
      compileShader: () => {}, getShaderParameter: (s: { source: string }) => !s.source.includes("THIS_WONT_COMPILE"),
      getShaderInfoLog: () => "syntax error", attachShader: () => {}, linkProgram: () => {}, getProgramParameter: () => true,
      deleteShader: () => {}, deleteProgram: () => {}, getExtension: () => null,
    };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => gl }) });
    try {
      const preset = structuredClone(FIRST_LIGHT);
      const layer = { id: "test", type: "shader" as const, enabled: true, blend: "normal" as const, source: SHADER_LOOKS.Metaballs, params: { intensity: .7, scale: 1.2, motion: .8 } };
      preset.layers.push(layer);
      const mod = new ModulationEvaluator(); mod.configure(preset);
      const feedback = {}, diagnostic = vi.fn();
      const runtime = createLayer(layer, false, mod, TIERS[1], { renderer: { getDrawingBufferSize: (v: { set: (x: number, y: number) => void }) => v.set(640, 360) }, feedback: () => feedback, diagnostic });
      const material = runtime.object.material, goodSource = material.fragmentShader;
      const signals = Object.fromEntries(SIGNAL_UNIFORMS.map((name, i) => [name, i / 10])) as unknown as Signals;
      mod.evaluate(signals, 0.1); runtime.update(signals, 12, .1, false, TIERS[1]);
      expect(material.uniforms.uFeedback.value).toBe(feedback);
      expect(material.uniforms.uResolution.value.toArray()).toEqual([640, 360]);
      expect(material.uniforms.uSteps.value).toBe(16);
      expect(material.uniforms.uTime.value).toBe(12);
      expect(material.uniforms.uIntensity.value).toBe(.7);
      runtime.setSource!("void main(){ THIS_WONT_COMPILE; }");
      expect(diagnostic).toHaveBeenLastCalledWith("test", "syntax error");
      expect(material.fragmentShader).toBe(goodSource);
      runtime.dispose();
    } finally { vi.unstubAllGlobals(); }
  });
  it("accepts all built-in looks and bounds source and loops", () => {
    for (const source of Object.values(SHADER_LOOKS)) expect(validateShaderSource(source)).toBeNull();
    expect(validateShaderSource("x".repeat(MAX_SHADER_BYTES + 1))).toMatch(/bytes/);
    expect(validateShaderSource("void main(){while(true){}}" )).toMatch(/while/);
    expect(validateShaderSource("#define X 1\nvoid main(){}" )).toMatch(/Preprocessor/);
    expect(validateShaderSource("void main(){for(int i=0;i<999;i++){if(i>=uSteps)break;}}" )).toMatch(/48 steps/);
    expect(validateShaderSource("void main(){for(int i=0;i<48;i++){if(i>=uSteps)break;i--;}}" )).toMatch(/counter/);
    expect(validateShaderSource("void main(){for(int i=0;i<48;i++){if(i>=uSteps)break;i &= 0;}}" )).toMatch(/counter/);
    expect(validateShaderSource("void main(){int a=0, uSteps=48; for(int i=0;i<48;i++){if(i>=uSteps)break;}}" )).toMatch(/reserved/);
    expect(fragmentSource("void main(){gl_FragColor=vec4(1.0);}")).toContain("* uLayerOpacity");
    expect(fragmentSource("// void main()\nvoid main(){gl_FragColor=vec4(1.0);}")).toContain("// void main()\nvoid reverieUserMain()");
  });
  it("downshifts on stalls and disables after sustained low-tier slowness", () => {
    const watchdog = new ShaderWatchdog();
    expect(watchdog.observe(2500, 2, 60)).toBe("downshift");
    for (let i = 0; i < 39; i++) expect(watchdog.observe(100, 0, 60)).toBe("none");
    expect(watchdog.observe(100, 0, 60)).toBe("disable");
    watchdog.observe(1000, 0, 60); watchdog.reset();
    expect(watchdog.observe(1000, 0, 60)).toBe("none");
  });
  it("round-trips shader text and modulation through JSON files and links", async () => {
    const preset = structuredClone(FIRST_LIGHT);
    preset.layers.push({ id: "shader-1", type: "shader", enabled: true, blend: "normal", source: SHADER_LOOKS.Metaballs, params: { intensity: .8, scale: 1, motion: 1 } });
    preset.modulation.push({ target: "layers.shader-1.params.scale", source: "bass", amount: .2, curve: "linear", min: .5, max: 2, smooth: .1 });
    expect(parsePreset(JSON.parse(JSON.stringify(preset)))).toEqual(preset);
    expect(await decodePreset(await encodePreset(preset))).toEqual(preset);
    const invalid = structuredClone(preset); const shader = invalid.layers.at(-1)!;
    if (shader.type === "shader") shader.source = "x".repeat(MAX_SHADER_BYTES + 1);
    expect(() => parsePreset(invalid)).toThrow(/bytes/);
  });
});

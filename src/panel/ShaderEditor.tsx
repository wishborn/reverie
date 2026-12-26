import { useEffect, useState } from "react";
import { Button, Select } from "@particle-academy/react-fancy";
import { CodeEditor } from "@particle-academy/fancy-code";
import { compileShader, MAX_SHADER_BYTES } from "../visual/shader";
import { SHADER_LOOKS } from "../visual/shaderSources";
import type { Layer } from "../visual/preset";

type Shader = Extract<Layer, { type: "shader" }>;
export function ShaderEditor({ layer, diagnostic, apply }: { layer: Shader; diagnostic?: string; apply: (source: string) => void }) {
  const [draft, setDraft] = useState(layer.source), [error, setError] = useState("");
  useEffect(() => { setDraft(layer.source); setError(""); }, [layer.source]);
  function change(value: string) {
    if (new TextEncoder().encode(value).length > MAX_SHADER_BYTES) { setError(`Shader source is limited to ${MAX_SHADER_BYTES} bytes.`); return; }
    setDraft(value); setError("");
  }
  function submit() {
    const problem = compileShader(draft);
    if (problem) { setError(problem); return; }
    setError(""); apply(draft);
  }
  return <div className="shader-editor">
    <Select label="Load a shader look" list={[{ value: "", label: "Choose a look" }, ...Object.keys(SHADER_LOOKS).map(name => ({ value: name, label: name }))]} value="" onValueChange={name => { if (name in SHADER_LOOKS) change(SHADER_LOOKS[name as keyof typeof SHADER_LOOKS]); }} />
    <p className="hint">Edit GLSL, then apply. The last working shader stays visible if compilation fails. A bounded loop can use up to 48 steps and must begin with <code>if (i &gt;= uSteps) break;</code></p>
    <CodeEditor value={draft} onChange={change} language="reverie-glsl-plain" theme="dark" aria-label={`Shader source for ${layer.id}`} minHeight={220} maxHeight={400} wordWrap><CodeEditor.Panel /></CodeEditor>
    <Button onClick={submit}>Apply shader</Button>
    {(error || diagnostic) && <pre className="error shader-error" role="alert">{error || diagnostic}</pre>}
    <p className="hint">Uniforms: uBass, uMid, uTreble, uLevel, uBeat, uBeatPhase, uBpm, uBpmConfidence, uKick, uSnare, uHat, uBrightness, uFlux, uTime, uResolution, uFeedback, uSteps, uIntensity, uScale and uMotion. Shader output always uses the flash limiter.</p>
  </div>;
}

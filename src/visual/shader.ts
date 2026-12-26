import * as THREE from "three";
import type { Signals } from "../audio/SignalSource";

export const MAX_SHADER_BYTES = 8192;
export const SIGNAL_UNIFORMS = ["bass", "mid", "treble", "level", "beat", "beatPhase", "bpm", "bpmConfidence", "kick", "snare", "hat", "brightness", "flux"] as const;
const uniformName = (name: string) => `u${name[0].toUpperCase()}${name.slice(1)}`;
const SIGNAL_NAMES = SIGNAL_UNIFORMS.map(uniformName);
export const UNIFORM_DECLARATIONS = `${SIGNAL_UNIFORMS.map(name => `uniform float ${uniformName(name)};`).join("\n")}
uniform float uTime, uIntensity, uScale, uMotion, uLayerOpacity;
uniform int uSteps;
uniform vec2 uResolution;
uniform sampler2D uFeedback;`;
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, comment => comment.replace(/[^\n]/g, " "));

/** Restrict loops before the text ever reaches the driver. This is not a GPU sandbox. */
export function validateShaderSource(source: string): string | null {
  if (new TextEncoder().encode(source).length > MAX_SHADER_BYTES) return `Shader source exceeds ${MAX_SHADER_BYTES} bytes.`;
  const text = withoutComments(source);
  if (/#|\b(?:while|do|inout|out)\b/.test(text)) return "Preprocessor directives, while/do loops and output parameters are not supported.";
  if (/\b(?:int|uint|float|bool|[biu]?vec[234]|mat[234])\s+[^;{}()]*\buSteps\b/.test(text)) return "uSteps is reserved for the quality governor.";
  if ((text.match(/\bvoid\s+main\s*\(\s*(?:void\s*)?\)/g) ?? []).length !== 1) return "Define one void main() function.";
  const loops = text.match(/\bfor\s*\(/g) ?? [];
  if (loops.length > 1) return "Only one bounded raymarch loop is supported.";
  if (loops.length) {
    const loop = /\bfor\s*\(\s*int\s+([a-zA-Z_]\w*)\s*=\s*0\s*;\s*\1\s*<\s*(\d+)\s*;\s*(?:\1\s*\+\+|\+\+\s*\1|\1\s*\+=\s*1)\s*\)\s*\{\s*if\s*\(\s*\1\s*>=\s*uSteps\s*\)\s*break\s*;/.exec(text);
    if (!loop || Number(loop[2]) > 48) return "Use a single loop up to 48 steps, beginning with if (i >= uSteps) break;";
    const rest = text.slice(0, loop.index) + text.slice(loop.index + loop[0].length);
    const counterWrite = new RegExp(`(?:\\b${loop[1]}\\s*(?:(?:<<|>>|[+*/%&|^<>-])?=(?!=)|\\+\\+|--)|(?:\\+\\+|--)\\s*\\b${loop[1]}\\b)`);
    if (counterWrite.test(rest)) return "The raymarch loop counter cannot be modified.";
  }
  return null;
}

export function fragmentSource(source: string): string {
  // The source is GLSL data only. The wrapper applies layer opacity after its main.
  const main = /\bvoid\s+main\s*\(\s*(?:void\s*)?\)/.exec(withoutComments(source));
  if (!main) throw new Error("Shader has no main function");
  const wrapped = source.slice(0, main.index) + "void reverieUserMain()" + source.slice(main.index + main[0].length);
  return `${UNIFORM_DECLARATIONS}\n${wrapped}
void main() { reverieUserMain(); gl_FragColor.a = clamp(gl_FragColor.a, 0.0, 1.0) * uLayerOpacity; }`;
}
export const FRAGMENT_PREFIX = "precision highp float;\nout vec4 reverieOutput;\n#define gl_FragColor reverieOutput\n#define texture2D texture\n";

/** Compile in an isolated WebGL context; never evaluate source as JavaScript or HTML. */
export function compileShader(source: string): string | null {
  const invalid = validateShaderSource(source); if (invalid) return invalid;
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "WebGL 2 is unavailable for shader compilation.";
  const vertex = gl.createShader(gl.VERTEX_SHADER), fragment = gl.createShader(gl.FRAGMENT_SHADER), program = gl.createProgram();
  try {
    if (!vertex || !fragment || !program) return "Could not allocate shader compiler resources.";
    gl.shaderSource(vertex, "#version 300 es\nin vec3 position; void main(){gl_Position=vec4(position,1.0);}");
    gl.compileShader(vertex);
    gl.shaderSource(fragment, `#version 300 es\n${FRAGMENT_PREFIX}${fragmentSource(source)}`);
    gl.compileShader(fragment);
    if (!gl.getShaderParameter(fragment, gl.COMPILE_STATUS)) return gl.getShaderInfoLog(fragment) || "Shader compilation failed.";
    gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return gl.getProgramInfoLog(program) || "Shader linking failed.";
    return null;
  } finally {
    if (vertex) gl.deleteShader(vertex); if (fragment) gl.deleteShader(fragment); if (program) gl.deleteProgram(program);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

export function createShaderUniforms() {
  const result: Record<string, { value: any }> = {};
  for (const name of SIGNAL_UNIFORMS) result[uniformName(name)] = { value: 0 };
  Object.assign(result, { uTime: { value: 0 }, uIntensity: { value: 1 }, uScale: { value: 1 }, uMotion: { value: 1 }, uLayerOpacity: { value: 1 }, uSteps: { value: 8 }, uResolution: { value: new THREE.Vector2(1, 1) }, uFeedback: { value: null } });
  return result;
}
export function updateShaderSignals(uniforms: Record<string, { value: any }>, signals: Readonly<Signals>) {
  for (let i = 0; i < SIGNAL_UNIFORMS.length; i++) uniforms[SIGNAL_NAMES[i]].value = signals[SIGNAL_UNIFORMS[i]];
}

/** After downshifting, disable a persistently slow shader; a long stalled frame forces a downshift first. */
export class ShaderWatchdog {
  private slow = 0;
  observe(ms: number, tier: number, targetFps: number): "none" | "downshift" | "disable" {
    if (!Number.isFinite(ms) || ms <= 0) return "none";
    if (tier > 0) { this.slow = 0; return ms > 2000 ? "downshift" : "none"; }
    if (ms > 1000 / targetFps * 1.5) this.slow += Math.min(ms, 2000);
    else this.slow = Math.max(0, this.slow - ms * 2);
    if (this.slow >= 4000) { this.slow = 0; return "disable"; }
    return "none";
  }
  reset() { this.slow = 0; }
}

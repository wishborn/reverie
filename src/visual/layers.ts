import * as THREE from "three";
import type { Signals } from "../audio/SignalSource";
import type { Blend, Layer, ProceduralLayer } from "./preset";
import type { ModulationEvaluator } from "./modulation";
import { TIERS, type QualityTier } from "./quality";
import { SafeGlow } from "./SafeGlow";
import { compileShader, createShaderUniforms, FRAGMENT_PREFIX, fragmentSource, updateShaderSignals } from "./shader";
import { proceduralLayer } from "./procedural";
import { withAxisTransform } from "./axisTransform";

export interface LayerRuntime {
  object: any;
  update(signals: Readonly<Signals>, time: number, dt: number, reduced: boolean, quality?: QualityTier): void;
  setOpacity(value: number): void;
  setSource?(source: string): void;
  dispose(): void;
}
const blending = (blend: Blend) => blend === "add" ? THREE.AdditiveBlending : THREE.NormalBlending;

export interface ShaderEnvironment { renderer: any; feedback: () => any; diagnostic: (id: string, message: string) => void }
function shaderLayer(layer: Extract<Layer, { type: "shader" }>, mod: ModulationEvaluator, env: ShaderEnvironment): LayerRuntime {
  const intensity = mod.bind(`layers.${layer.id}.params.intensity`), scale = mod.bind(`layers.${layer.id}.params.scale`), motion = mod.bind(`layers.${layer.id}.params.motion`);
  const uniforms = createShaderUniforms(), geometry = new THREE.PlaneGeometry(2, 2);
  const vertexShader = "precision highp float; in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }";
  // RawShaderMaterial avoids Three injecting declarations that differ from the validation context.
  const material = new THREE.RawShaderMaterial({ uniforms, vertexShader, glslVersion: THREE.GLSL3, fragmentShader: `${FRAGMENT_PREFIX}void main() { gl_FragColor = vec4(0.0); }`, transparent: true, depthTest: false, depthWrite: false, blending: blending(layer.blend), toneMapped: false });
  const object = new THREE.Mesh(geometry, material); object.frustumCulled = false;
  let attempted: string | null = null;
  function setSource(source: string) {
    if (attempted === source) return; attempted = source;
    const error = compileShader(source);
    if (error) { env.diagnostic(layer.id, error); return; }
    material.fragmentShader = FRAGMENT_PREFIX + fragmentSource(source); material.needsUpdate = true;
    env.diagnostic(layer.id, "");
  }
  setSource(layer.source);
  return {
    object, setSource,
    update(signals, time, _dt, reduced, quality = TIERS[3]) {
      updateShaderSignals(uniforms, signals);
      uniforms.uTime.value = reduced ? 0 : time; uniforms.uIntensity.value = intensity.value;
      uniforms.uScale.value = scale.value; uniforms.uMotion.value = reduced ? 0 : motion.value;
      uniforms.uSteps.value = quality.shaderSteps; uniforms.uFeedback.value = env.feedback();
      env.renderer.getDrawingBufferSize(uniforms.uResolution.value);
    },
    setOpacity(value) { uniforms.uLayerOpacity.value = value; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

function geometryLayer(layer: Extract<Layer, { type: "geometry" }>, mod: ModulationEvaluator, quality: QualityTier): LayerRuntime {
  const detail = mod.bind(`layers.${layer.id}.params.detail`), bass = mod.bind(`layers.${layer.id}.params.bass`), pulse = mod.bind(`layers.${layer.id}.params.pulse`);
  const hue = mod.bind("colour.hue"), saturation = mod.bind("colour.saturation"), lightness = mod.bind("colour.lightness");
  let currentDetail = Math.min(layer.params.detail, quality.detail), lastDetail = -Infinity;
  let geometry = new THREE.IcosahedronGeometry(1.25, currentDetail);
  let positions = geometry.attributes.position;
  let base = new Float32Array(positions.array);
  const material = new THREE.MeshStandardMaterial({ color: 0x4230a5, emissive: 0x5535df, emissiveIntensity: 0.32, roughness: 0.4, metalness: 0.25, flatShading: false, blending: blending(layer.blend) });
  const object = new THREE.Mesh(geometry, material);
  const safeGlow = new SafeGlow();
  return {
    object,
    update(s, time, dt, reduced, tier = TIERS[3]) {
      const nextDetail = Math.min(detail.value, tier.detail);
      if (nextDetail !== currentDetail && time - lastDetail >= 0.25) {
        currentDetail = nextDetail; lastDetail = time;
        const old = geometry; geometry = new THREE.IcosahedronGeometry(1.25, currentDetail);
        positions = geometry.attributes.position; base = new Float32Array(positions.array); object.geometry = geometry; old.dispose();
      }
      const motionTime = reduced ? 0 : time;
      const deformation = reduced ? 0.025 : 0.035 + s.bass * bass.value;
      for (let i = 0; i < base.length; i += 3) {
        const x = base[i], y = base[i + 1], z = base[i + 2];
        const wave = Math.sin(x * 3.4 + motionTime * 0.55) * Math.sin(y * 3.1 + z * 2.3 + motionTime * 0.4);
        const scale = 1 + deformation * wave;
        positions.array[i] = x * scale; positions.array[i + 1] = y * scale; positions.array[i + 2] = z * scale;
      }
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
      object.scale.setScalar(reduced ? 1 : 1 + s.beat * pulse.value);
      object.rotation.y += reduced ? 0 : dt * 0.08;
      const glow = safeGlow.update(s.brightness, time, dt);
      material.emissiveIntensity = glow;
      material.color.setHSL(hue.value, saturation.value, lightness.value * 0.7);
      material.emissive.setHSL((hue.value + (glow - 0.28) * (0.035 / 0.12) + 1) % 1, saturation.value, lightness.value);
    },
    setOpacity(value) { material.transparent = value < .999; material.opacity = value; material.depthWrite = value >= .999; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

const particleVertex = `
  attribute float seed;
  uniform float uTime, uBurst, uSpeed, uSize, uReduced;
  varying float vFade;
  void main() {
    float t = uTime * uSpeed * 0.25;
    vec3 p = position;
    // Analytic curl of A=(sin(y+t), sin(z+t), sin(x+t)); div(curl A)=0.
    vec3 curl = vec3(-cos(p.z+t), -cos(p.x+t), -cos(p.y+t));
    p += curl * (0.16 + seed * 0.1) * (1.0-uReduced);
    float age = max(0.0, uTime-uBurst);
    float burst = exp(-age*1.5) * (1.0-uReduced);
    // Each onset sends the existing swarm outward without moving it so far that
    // the final light limiter suppresses every point before it can be seen.
    p += normalize(position + vec3(0.0001)) * burst * (0.12 + seed * 0.18);
    vec4 mv = modelViewMatrix * vec4(p,1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uSize * (1.0 + burst) * 1000.0 / max(1.0,-mv.z), 5.0, 24.0);
    vFade = 0.72 + burst * 0.28;
  }
`;
const particleFragment = `
  varying float vFade; uniform float uOpacity; uniform vec3 uColor;
  void main() {
    float d = length(gl_PointCoord-vec2(0.5));
    float alpha = (1.0 - smoothstep(0.08,0.5,d)) * vFade * uOpacity;
    gl_FragColor = vec4(uColor,alpha);
  }
`;
function particleLayer(layer: Extract<Layer, { type: "particles" }>, mobile: boolean, mod: ModulationEvaluator): LayerRuntime {
  const amount = mod.bind(`layers.${layer.id}.params.count`), size = mod.bind(`layers.${layer.id}.params.size`), speed = mod.bind(`layers.${layer.id}.params.speed`);
  const hue = mod.bind("colour.hue"), saturation = mod.bind("colour.saturation"), lightness = mod.bind("colour.lightness");
  const count = mobile ? 1000 : 3000;
  const points = new Float32Array(count * 3), seeds = new Float32Array(count);
  let random = 0x59a713;
  const next = () => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 4294967296; };
  for (let i = 0; i < count; i++) {
    const angle = next() * Math.PI * 2, y = next() * 2 - 1, radius = 1.55 + next() * 1.55, ring = Math.sqrt(1 - y * y);
    points[i * 3] = Math.cos(angle) * ring * radius; points[i * 3 + 1] = y * radius; points[i * 3 + 2] = Math.sin(angle) * ring * radius;
    seeds[i] = next();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(points, 3)); geometry.setAttribute("seed", new THREE.BufferAttribute(seeds, 1));
  const uniforms = { uTime: { value: 0 }, uBurst: { value: -100 }, uSpeed: { value: layer.params.speed }, uSize: { value: layer.params.size }, uReduced: { value: 0 }, uOpacity: { value: 1 }, uColor: { value: new THREE.Color() } };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: particleVertex, fragmentShader: particleFragment, transparent: true, depthWrite: false, blending: blending(layer.blend) });
  const object = new THREE.Points(geometry, material);
  let wasOnset = false;
  return {
    object,
    update(s, time, _dt, reduced, tier = TIERS[3]) {
      const onset = Math.max(s.kick, s.snare, s.hat) > 0.8;
      if (onset && !wasOnset) uniforms.uBurst.value = time;
      wasOnset = onset;
      geometry.setDrawRange(0, Math.min(count, amount.value, tier.particles));
      uniforms.uSize.value = size.value; uniforms.uSpeed.value = speed.value;
      uniforms.uColor.value.setHSL(hue.value, saturation.value, Math.min(.8, lightness.value + .18));
      uniforms.uTime.value = time; uniforms.uReduced.value = reduced ? 1 : 0;
    },
    setOpacity(value) { uniforms.uOpacity.value = value; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

function spectrumLayer(layer: Extract<Layer, { type: "spectrum" }>, mod: ModulationEvaluator): LayerRuntime {
  const barCount = mod.bind(`layers.${layer.id}.params.bars`), ringRadius = mod.bind(`layers.${layer.id}.params.radius`), opacity = mod.bind(`layers.${layer.id}.params.opacity`);
  const red = mod.bind("feedback.tint.red"), green = mod.bind("feedback.tint.green"), blue = mod.bind("feedback.tint.blue");
  const hue = mod.bind("colour.hue"), saturation = mod.bind("colour.saturation"), lightness = mod.bind("colour.lightness");
  const geometry = new THREE.BoxGeometry(0.025, 1, 0.025);
  const material = new THREE.MeshBasicMaterial({ color: 0xb59cff, transparent: true, opacity: layer.params.opacity, depthWrite: false, blending: blending(layer.blend) });
  const object = new THREE.InstancedMesh(geometry, material, 128);
  const transform = new THREE.Object3D();
  let weight = 1;
  object.position.z = -0.55;
  return {
    object,
    update(s, time, _dt, reduced) {
      if (layer.tintFromFeedback) material.color.setRGB(red.value, green.value, blue.value, THREE.SRGBColorSpace);
      else material.color.setHSL(hue.value, saturation.value, Math.min(.8, lightness.value + .18));
      material.opacity = opacity.value * weight;
      const bars = barCount.value, radius = ringRadius.value; object.count = bars;
      for (let i = 0; i < bars; i++) {
        const phase = i / bars, angle = phase * Math.PI * 2;
        const band = phase < 1 / 3 ? s.bass : phase < 2 / 3 ? s.mid : s.treble;
        const length = reduced ? 0.13 : 0.12 + band * (0.35 + 0.1 * Math.sin(i * 1.7 + time));
        transform.position.set(Math.cos(angle) * (radius + length / 2), Math.sin(angle) * (radius + length / 2), 0);
        transform.rotation.set(0, 0, angle - Math.PI / 2); transform.scale.set(1, length, 1); transform.updateMatrix();
        object.setMatrixAt(i, transform.matrix);
      }
      object.instanceMatrix.needsUpdate = true;
    },
    setOpacity(value) { weight = value; material.opacity = opacity.value * value; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

/** Registry is exhaustive: every validated layer type has a renderer. */
export const LAYER_FACTORIES = {
  geometry: (layer: Extract<Layer, { type: "geometry" }>, _mobile: boolean, mod: ModulationEvaluator, quality: QualityTier) => geometryLayer(layer, mod, quality),
  particles: (layer: Extract<Layer, { type: "particles" }>, mobile: boolean, mod: ModulationEvaluator) => particleLayer(layer, mobile, mod),
  spectrum: (layer: Extract<Layer, { type: "spectrum" }>, _mobile: boolean, mod: ModulationEvaluator) => spectrumLayer(layer, mod),
  shader: (layer: Extract<Layer, { type: "shader" }>, _mobile: boolean, mod: ModulationEvaluator, _quality: QualityTier, env: ShaderEnvironment) => shaderLayer(layer, mod, env),
  fountain: proceduralLayer, ribbons: proceduralLayer, tunnel: proceduralLayer, terrain: proceduralLayer, grid: proceduralLayer,
  oscilloscope: proceduralLayer, lissajous: proceduralLayer, starfield: proceduralLayer, branching: proceduralLayer, cellular: proceduralLayer, advection: proceduralLayer, glyphs: proceduralLayer,
};
export function createLayer(layer: Layer, mobile: boolean, mod: ModulationEvaluator, quality: QualityTier = TIERS[3], env?: ShaderEnvironment): LayerRuntime {
  let runtime: LayerRuntime;
  switch (layer.type) {
    case "geometry": runtime = LAYER_FACTORIES.geometry(layer, mobile, mod, quality); break;
    case "particles": runtime = LAYER_FACTORIES.particles(layer, mobile, mod); break;
    case "spectrum": runtime = LAYER_FACTORIES.spectrum(layer, mobile, mod); break;
    case "shader": if (!env) throw new Error("Shader environment required"); return LAYER_FACTORIES.shader(layer, mobile, mod, quality, env);
    default: runtime = proceduralLayer(layer as ProceduralLayer, mobile, mod);
  }
  return withAxisTransform(layer, runtime, mod);
}

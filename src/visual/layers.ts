import * as THREE from "three";
import type { Signals } from "../audio/SignalSource";
import type { Blend, Layer } from "./preset";
import { SafeGlow } from "./SafeGlow";

export interface LayerRuntime {
  object: any;
  update(signals: Readonly<Signals>, time: number, dt: number, reduced: boolean): void;
  dispose(): void;
}
const blending = (blend: Blend) => blend === "add" ? THREE.AdditiveBlending : THREE.NormalBlending;

function geometryLayer(layer: Extract<Layer, { type: "geometry" }>): LayerRuntime {
  const geometry = new THREE.IcosahedronGeometry(1.25, layer.params.detail);
  const positions = geometry.attributes.position;
  const base = new Float32Array(positions.array);
  const material = new THREE.MeshStandardMaterial({ color: 0x4230a5, emissive: 0x5535df, emissiveIntensity: 0.32, roughness: 0.4, metalness: 0.25, flatShading: false, blending: blending(layer.blend) });
  const object = new THREE.Mesh(geometry, material);
  const safeGlow = new SafeGlow();
  return {
    object,
    update(s, time, dt, reduced) {
      const motionTime = reduced ? 0 : time;
      const deformation = reduced ? 0.025 : 0.035 + s.bass * layer.params.bass;
      for (let i = 0; i < base.length; i += 3) {
        const x = base[i], y = base[i + 1], z = base[i + 2];
        const wave = Math.sin(x * 3.4 + motionTime * 0.55) * Math.sin(y * 3.1 + z * 2.3 + motionTime * 0.4);
        const scale = 1 + deformation * wave;
        positions.array[i] = x * scale; positions.array[i + 1] = y * scale; positions.array[i + 2] = z * scale;
      }
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
      object.scale.setScalar(reduced ? 1 : 1 + s.beat * layer.params.pulse);
      object.rotation.y += reduced ? 0 : dt * 0.08;
      const glow = safeGlow.update(s.brightness, time, dt);
      material.emissiveIntensity = glow;
      material.emissive.setHSL(0.70 + (glow - 0.28) * (0.035 / 0.12), 0.65, 0.38);
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

const particleVertex = `
  attribute float seed;
  uniform float uTime, uBurst, uSpeed, uSize, uReduced;
  varying float vFade;
  void main() {
    float t = uTime * uSpeed;
    vec3 p = position;
    // Analytic curl of A=(sin(y+t), sin(z+t), sin(x+t)); div(curl A)=0.
    vec3 curl = vec3(-cos(p.z+t), -cos(p.x+t), -cos(p.y+t));
    p += curl * (0.16 + seed * 0.1) * (1.0-uReduced);
    float age = max(0.0, uTime-uBurst);
    float burst = exp(-age*1.5) * (1.0-uReduced);
    // A fresh onset emits particles near the orb; they travel outward and blend back into the swarm.
    vec3 emitted = normalize(position + vec3(0.0001)) * (1.15 + min(age,2.0) * (0.9 + seed * 1.3)) + curl * 0.16;
    p = mix(p, emitted, burst);
    vec4 mv = modelViewMatrix * vec4(p,1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uSize * (1.0 + burst) * 260.0 / max(1.0,-mv.z), 1.0, 14.0);
    vFade = 0.23 + burst * 0.30;
  }
`;
const particleFragment = `
  varying float vFade;
  void main() {
    float d = length(gl_PointCoord-vec2(0.5));
    float alpha = (1.0 - smoothstep(0.08,0.5,d)) * vFade;
    gl_FragColor = vec4(0.62,0.51,0.95,alpha);
  }
`;
function particleLayer(layer: Extract<Layer, { type: "particles" }>, mobile: boolean): LayerRuntime {
  const count = Math.min(layer.params.count, mobile ? 350 : 2000);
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
  const uniforms = { uTime: { value: 0 }, uBurst: { value: -100 }, uSpeed: { value: layer.params.speed }, uSize: { value: layer.params.size }, uReduced: { value: 0 } };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: particleVertex, fragmentShader: particleFragment, transparent: true, depthWrite: false, blending: blending(layer.blend) });
  const object = new THREE.Points(geometry, material);
  let wasOnset = false;
  return {
    object,
    update(s, time, _dt, reduced) {
      const onset = Math.max(s.kick, s.snare, s.hat) > 0.8;
      if (onset && !wasOnset) uniforms.uBurst.value = time;
      wasOnset = onset;
      uniforms.uTime.value = time; uniforms.uReduced.value = reduced ? 1 : 0;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

function spectrumLayer(layer: Extract<Layer, { type: "spectrum" }>): LayerRuntime {
  const { bars, radius } = layer.params;
  const geometry = new THREE.BoxGeometry(0.025, 1, 0.025);
  const material = new THREE.MeshBasicMaterial({ color: 0xb59cff, transparent: true, opacity: 0.42, depthWrite: false, blending: blending(layer.blend) });
  const object = new THREE.InstancedMesh(geometry, material, bars);
  const transform = new THREE.Object3D();
  object.position.z = -0.55;
  return {
    object,
    update(s, time, _dt, reduced) {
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
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

/** Registry is exhaustive: every validated layer type has a renderer. */
export const LAYER_FACTORIES = {
  geometry: (layer: Extract<Layer, { type: "geometry" }>, _mobile: boolean) => geometryLayer(layer),
  particles: (layer: Extract<Layer, { type: "particles" }>, mobile: boolean) => particleLayer(layer, mobile),
  spectrum: (layer: Extract<Layer, { type: "spectrum" }>, _mobile: boolean) => spectrumLayer(layer),
};
export function createLayer(layer: Layer, mobile: boolean): LayerRuntime {
  switch (layer.type) {
    case "geometry": return LAYER_FACTORIES.geometry(layer, mobile);
    case "particles": return LAYER_FACTORIES.particles(layer, mobile);
    case "spectrum": return LAYER_FACTORIES.spectrum(layer, mobile);
  }
}

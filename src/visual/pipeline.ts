import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import type { Performer } from "../perform/performer";
import type { QualityTier } from "./quality";
import type { ModulationEvaluator } from "./modulation";
import type { Preset } from "./preset";
import type { Signals } from "../audio/SignalSource";
import { resolveThumbnails } from "../presets/thumbnail";
import { FinalLimiter } from "./FinalLimiter";
import { WarpGrid } from "./warpField";

const vertexShader = `varying vec2 vUv; void main() { vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;
const copyShader = `varying vec2 vUv; uniform sampler2D tDiffuse; void main() {
  gl_FragColor=texture2D(tDiffuse,vUv);
  #include <colorspace_fragment>
}`;
const copyLinear = `varying vec2 vUv; uniform sampler2D tDiffuse; void main() { gl_FragColor=texture2D(tDiffuse,vUv); }`;
const feedbackShader = `
  varying vec2 vUv; uniform sampler2D tDiffuse, tHistory;
  uniform float uZoom, uRotate, uSwirl, uDecay, uOver, uEnabled;
  uniform vec2 uOffset, uCenter, uWarp[64], uAxisZoom, uAxisSwirl, uAxisRipple, uAxisTile, uAxisFold;
  uniform float uAxisTime;
  uniform vec3 uTint;
  vec2 warpField(vec2 uv) {
    vec2 xy = clamp(uv, 0.0, 1.0) * 7.0;
    ivec2 cell = ivec2(min(floor(xy), vec2(6.0)));
    vec2 t = xy - vec2(cell); int i = cell.y * 8 + cell.x;
    return mix(mix(uWarp[i], uWarp[i+1], t.x), mix(uWarp[i+8], uWarp[i+9], t.x), t.y);
  }
  void main() {
    vec4 current = texture2D(tDiffuse,vUv);
    vec2 p = (vUv - uCenter) * uZoom * uAxisZoom;
    float r=length(p); p += vec2(-p.y*uAxisSwirl.x,p.x*uAxisSwirl.y)*r;
    float a = uRotate + length(p) * uSwirl;
    p = mat2(cos(a),-sin(a),sin(a),cos(a))*p + uCenter + uOffset + warpField(vUv);
    p += sin(p.yx*16.0+uAxisTime)*uAxisRipple;
    if (uAxisTile.x>1.001) p.x=fract(p.x*uAxisTile.x);
    if (uAxisTile.y>1.001) p.y=fract(p.y*uAxisTile.y);
    p=mix(p,abs(2.0*p-1.0),uAxisFold);
    vec3 history = vec3(0.0);
    if (all(greaterThanEqual(p,vec2(0.0))) && all(lessThanEqual(p,vec2(1.0)))) history = texture2D(tHistory,p).rgb * uDecay * uTint;
    vec3 under = max(current.rgb,history);
    vec3 over = mix(current.rgb, history, 0.45);
    gl_FragColor = vec4(mix(current.rgb,mix(under,over,uOver),uEnabled), 1.0);
  }
`;
const kaleidoShader = `
  varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uSegments, uTurn;
  void main() {
    vec2 p=vUv-0.5; float r=length(p); float sector=6.28318530718/uSegments;
    float angle=atan(p.y,p.x)+uTurn;
    angle=abs(mod(angle,sector)-sector*0.5);
    vec2 uv=vec2(cos(angle),sin(angle))*r+0.5;
    gl_FragColor=texture2D(tDiffuse,clamp(uv,0.0,1.0));
  }
`;
const safeShader = `
  varying vec2 vUv; uniform sampler2D tDiffuse, tHistory;
  uniform float uLimit;
  void main() {
    vec3 desired=clamp(texture2D(tDiffuse,vUv).rgb,0.0,1.0);
    vec3 previous=texture2D(tHistory,vUv).rgb;
    gl_FragColor=vec4(previous+clamp(desired-previous,vec3(-uLimit),vec3(uLimit)),1.0);
  }
`;

function shader(fragmentShader: string, uniforms: Record<string, { value: any }>) {
  return new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
}

/** Feedback reads the prior safely-limited final frame, not a separate stale scene. */
class FeedbackPass extends Pass {
  private material: any;
  private quad: any;
  private warp = new WarpGrid();
  constructor(private history: History) {
    super();
    this.material = shader(feedbackShader, { tDiffuse: { value: null }, tHistory: { value: null }, uZoom: { value: 1 }, uRotate: { value: 0 }, uSwirl: { value: 0 }, uDecay: { value: 0 }, uOver: { value: 0 }, uEnabled: { value: 0 }, uTint: { value: new THREE.Color("#ffffff") }, uOffset: { value: new THREE.Vector2() }, uCenter: { value: new THREE.Vector2(.5, .5) }, uWarp: { value: this.warp.data }, uAxisZoom: { value: new THREE.Vector2(1, 1) }, uAxisSwirl: { value: new THREE.Vector2() }, uAxisRipple: { value: new THREE.Vector2() }, uAxisTile: { value: new THREE.Vector2(1, 1) }, uAxisFold: { value: new THREE.Vector2() }, uAxisTime: { value: 0 } });
    this.quad = new FullScreenQuad(this.material);
  }
  configure(preset: Preset, dt: number, reduced: boolean, mod: ModulationEvaluator, signals: Readonly<Signals>, time: number) {
    const f = preset.feedback, u = this.material.uniforms;
    u.uZoom.value = reduced ? 1 : Math.pow(mod.bind("feedback.zoom").value, dt * 60);
    u.uRotate.value = reduced ? 0 : mod.bind("feedback.rotate").value * dt * 60;
    u.uSwirl.value = reduced ? 0 : mod.bind("feedback.swirl").value * dt * 60;
    u.uDecay.value = Math.pow(mod.bind("feedback.decay").value, dt * 60);
    u.uOver.value = f.blend === "over" ? 1 : 0;
    u.uEnabled.value = f.enabled ? 1 : 0;
    u.uOffset.value.set(reduced ? 0 : -mod.bind("feedback.offsetX").value * dt * 60, reduced ? 0 : mod.bind("feedback.offsetY").value * dt * 60);
    u.uCenter.value.set(mod.bind("feedback.centerX").value, 1 - mod.bind("feedback.centerY").value);
    this.warp.configure(f.warpField); this.warp.update(signals, time, dt, reduced);
    u.uAxisZoom.value.set(reduced ? 1 : mod.bind("feedback.warpAxes.zoomX").value, reduced ? 1 : mod.bind("feedback.warpAxes.zoomY").value);
    u.uAxisSwirl.value.set(reduced ? 0 : mod.bind("feedback.warpAxes.swirlX").value, reduced ? 0 : mod.bind("feedback.warpAxes.swirlY").value);
    u.uAxisRipple.value.set(reduced ? 0 : mod.bind("feedback.warpAxes.rippleX").value, reduced ? 0 : mod.bind("feedback.warpAxes.rippleY").value);
    u.uAxisTile.value.set(reduced ? 1 : mod.bind("feedback.warpAxes.tileX").value, reduced ? 1 : mod.bind("feedback.warpAxes.tileY").value);
    u.uAxisFold.value.set(reduced ? 0 : mod.bind("feedback.warpAxes.foldX").value, reduced ? 0 : mod.bind("feedback.warpAxes.foldY").value); u.uAxisTime.value = reduced ? 0 : time;
    u.uTint.value.setRGB(mod.bind("feedback.tint.red").value, mod.bind("feedback.tint.green").value, mod.bind("feedback.tint.blue").value, THREE.SRGBColorSpace);
  }
  render(renderer: any, writeBuffer: any, readBuffer: any) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.tHistory.value = this.history.read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.quad.render(renderer);
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}

const performanceShader = `
  varying vec2 vUv; uniform sampler2D tDiffuse, tFrozen;
  uniform float uFreeze, uBlackout, uFlash, uBurst, uStrobe;
  void main() {
    vec3 base = mix(texture2D(tDiffuse,vUv).rgb, texture2D(tFrozen,vUv).rgb, uFreeze);
    vec3 burst = mix(base, base.bgr * vec3(1.1,0.85,1.2), uBurst * 0.65);
    vec3 lit = clamp(burst + (1.0-burst) * (uFlash * 0.18 + uStrobe * 0.20), 0.0, 1.0);
    gl_FragColor = vec4(lit * (1.0-uBlackout), 1.0);
  }
`;

/** Freeze captures one frame; the other pads still apply to that held image. */
class PerformancePass extends Pass {
  private material = shader(performanceShader, { tDiffuse: { value: null }, tFrozen: { value: null }, uFreeze: { value: 0 }, uBlackout: { value: 0 }, uFlash: { value: 0 }, uBurst: { value: 0 }, uStrobe: { value: 0 } });
  private copy = shader(copyLinear, { tDiffuse: { value: null } });
  private quad = new FullScreenQuad(this.material);
  private frozen: any = null; private wasFrozen = false; private freeze = false;
  constructor(private history: History) { super(); }
  configure(p: Performer, time: number, safe: boolean) {
    this.freeze = p.freeze || p.hold;
    const u = this.material.uniforms;
    u.uBlackout.value = p.blackout ? 1 : 0;
    u.uFlash.value = Math.exp(-Math.max(0, time - p.flashAt) * 2.5);
    u.uBurst.value = Math.exp(-Math.max(0, time - p.burstAt) * 1.5);
    // Two full cycles per second, and never enabled in safe mode.
    u.uStrobe.value = p.strobe && !safe && Math.floor(time * 4) % 2 === 0 ? 1 : 0;
  }
  render(renderer: any, writeBuffer: any, readBuffer: any) {
    if (this.freeze && (!this.frozen || this.frozen.width !== this.history.read.width || this.frozen.height !== this.history.read.height)) {
      const previous = this.frozen;
      this.frozen = new THREE.WebGLRenderTarget(this.history.read.width, this.history.read.height, { depthBuffer: false, type: this.history.read.texture.type });
      this.copy.uniforms.tDiffuse.value = (previous ?? this.history.read).texture;
      this.quad.material = this.copy; renderer.setRenderTarget(this.frozen); this.quad.render(renderer);
      previous?.dispose();
    }
    if (this.freeze && !this.wasFrozen) {
      this.copy.uniforms.tDiffuse.value = this.history.read.texture;
      this.quad.material = this.copy; renderer.setRenderTarget(this.frozen); this.quad.render(renderer);
    }
    this.wasFrozen = this.freeze;
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    this.material.uniforms.tFrozen.value = (this.frozen ?? this.history.read).texture;
    this.material.uniforms.uFreeze.value = this.freeze ? 1 : 0;
    this.quad.material = this.material;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
  }
  dispose() { this.frozen?.dispose(); this.material.dispose(); this.copy.dispose(); this.quad.dispose(); }
}

class History {
  read: any; write: any;
  readonly highPrecision: boolean;
  private readonly targetType: number;
  private valid = false;
  private copy = shader(copyLinear, { tDiffuse: { value: null } });
  private quad = new FullScreenQuad(this.copy);
  constructor(renderer: any) {
    this.highPrecision = renderer.extensions.has("EXT_color_buffer_float");
    this.targetType = this.highPrecision ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.read = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: this.targetType });
    this.write = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: this.targetType });
  }
  resize(renderer: any, width: number, height: number) {
    // Preserve the previous output across resize, so the safety pass does not jump to black.
    const nextRead = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, type: this.targetType });
    const nextWrite = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, type: this.targetType });
    const oldTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(nextRead);
    if (this.valid) { this.copy.uniforms.tDiffuse.value = this.read.texture; this.quad.render(renderer); }
    else renderer.clear();
    renderer.setRenderTarget(nextWrite); renderer.clear(); renderer.setRenderTarget(oldTarget);
    this.read.dispose(); this.write.dispose(); this.read = nextRead; this.write = nextWrite;
    this.valid = true;
  }
  swap() { const previous = this.read; this.read = this.write; this.write = previous; }
  dispose() { this.read.dispose(); this.write.dispose(); this.copy.dispose(); this.quad.dispose(); }
}

/** A bounded per-pixel slew on the final composite, after feedback and every post effect. */
class SafeOutputPass extends Pass {
  private safe: any; private copy: any; private linearCopy: any; private quad: any;
  private limit = 0;
  private readonly limiter: FinalLimiter;
  private shouldUpdate = true;
  constructor(private history: History) {
    super();
    this.limiter = new FinalLimiter(history.highPrecision);
    this.safe = shader(safeShader, { tDiffuse: { value: null }, tHistory: { value: null }, uLimit: { value: 0 } });
    this.copy = shader(copyShader, { tDiffuse: { value: null } });
    this.linearCopy = shader(copyLinear, { tDiffuse: { value: null } });
    this.quad = new FullScreenQuad(this.safe);
  }
  configure(dt: number, safe: boolean) {
    // RGBA8 cannot represent a sub-1/255 per-frame step at high refresh rates.
    // Accumulate time there and update at up to 30 Hz; half-float keeps full frame rate.
    const limit = this.limiter.advance(dt, safe);
    this.shouldUpdate = limit !== null;
    if (limit !== null) this.limit = limit;
  }
  render(renderer: any, writeBuffer: any, readBuffer: any) {
    this.safe.uniforms.tDiffuse.value = readBuffer.texture;
    this.safe.uniforms.tHistory.value = this.history.read.texture;
    this.safe.uniforms.uLimit.value = this.limit;
    if (this.shouldUpdate) {
      this.quad.material = this.safe;
      renderer.setRenderTarget(this.history.write); this.quad.render(renderer);
      this.history.swap();
    }
    const copy = this.renderToScreen ? this.copy : this.linearCopy;
    copy.uniforms.tDiffuse.value = this.history.read.texture;
    this.quad.material = copy;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
  }
  dispose() { this.safe.dispose(); this.copy.dispose(); this.linearCopy.dispose(); this.quad.dispose(); }
}

/** Stage owns the render loop; intercept only its scene render and restore it on teardown. */
export function createPipeline(renderer: any, scene: any, camera: any, preset: Preset, mod: ModulationEvaluator) {
  const originalRender = renderer.render;
  const history = new History(renderer);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: history.highPrecision ? THREE.HalfFloatType : THREE.UnsignedByteType });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(1);
  composer.addPass(new RenderPass(scene, camera));
  const feedback = new FeedbackPass(history); composer.addPass(feedback);
  const bloomConfig = preset.post.find((p) => p.type === "bloom")!;
  const kaleidoConfig = preset.post.find((p) => p.type === "kaleidoscope")!;
  if (bloomConfig.type !== "bloom" || kaleidoConfig.type !== "kaleidoscope") throw new Error("invalid post effects");
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), bloomConfig.params.strength, bloomConfig.params.radius, bloomConfig.params.threshold);
  // UnrealBloomPass defaults to half-float targets too; keep the fallback renderable.
  if (!history.highPrecision) {
    bloom.renderTargetBright.texture.type = THREE.UnsignedByteType;
    for (const target of [...bloom.renderTargetsHorizontal, ...bloom.renderTargetsVertical]) target.texture.type = THREE.UnsignedByteType;
  }
  const kaleido = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uSegments: { value: kaleidoConfig.params.segments }, uTurn: { value: 0 } }, vertexShader, fragmentShader: kaleidoShader });
  for (const effect of preset.post) composer.addPass(effect.type === "bloom" ? bloom : kaleido);
  const performance = new PerformancePass(history); composer.addPass(performance);
  const safety = new SafeOutputPass(history); composer.addPass(safety);
  const size = new THREE.Vector2(); let width = 0, height = 0, active = false, delta = 1 / 60;
  let firstEffect = preset.post[0].type;
  function renderHook(targetScene: any, targetCamera: any) {
    if (active || targetScene !== scene || targetCamera !== camera) return originalRender.call(renderer, targetScene, targetCamera);
    active = true;
    try { composer.render(delta); resolveThumbnails(renderer.domElement); } finally { active = false; }
  }
  renderer.render = renderHook;
  return {
    feedbackTexture() { return history.read.texture; },
    update(current: Preset, signals: Readonly<Signals>, time: number, dt: number, reduced: boolean, quality: QualityTier, safe: boolean, performer: Performer) {
      delta = Math.max(0, Math.min(dt, 0.1));
      renderer.getDrawingBufferSize(size);
      if (size.x !== width || size.y !== height) {
        width = size.x; height = size.y;
        composer.setSize(width, height); history.resize(renderer, width, height);
      }
      feedback.configure(current, delta, reduced, mod, signals, reduced ? 0 : time); performance.configure(performer, time, safe); safety.configure(delta, safe || performer.limited());
      if (current.post[0].type !== firstEffect) {
        firstEffect = current.post[0].type;
        composer.passes.splice(2, 2, firstEffect === "bloom" ? bloom : kaleido, firstEffect === "bloom" ? kaleido : bloom);
      }
      for (const effect of current.post) {
        if (effect.type === "bloom") { bloom.enabled = effect.enabled && quality.bloom; bloom.strength = mod.bind("post.bloom.params.strength").value * (0.8 + signals.bass * 0.2); bloom.radius = mod.bind("post.bloom.params.radius").value; bloom.threshold = mod.bind("post.bloom.params.threshold").value; }
        else { kaleido.enabled = effect.enabled && quality.kaleidoscope; kaleido.uniforms.uSegments.value = mod.bind("post.kaleidoscope.params.segments").value; kaleido.uniforms.uTurn.value = reduced ? 0 : time * 0.015; }
      }
    },
    dispose() {
      if (renderer.render === renderHook) renderer.render = originalRender;
      composer.dispose(); feedback.dispose(); performance.dispose(); safety.dispose(); bloom.dispose(); kaleido.dispose(); history.dispose();
    },
  };
}

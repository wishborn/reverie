import { useEffect, useRef, type RefObject } from "react";
import { Stage, useStage } from "@particle-academy/fancy-3d-three/react";
import * as THREE from "three";
import type { SignalSource } from "../audio/SignalSource";
import { createLayer, type LayerRuntime } from "./layers";
import { createPipeline } from "./pipeline";
import type { Performer } from "../perform/performer";
import type { QualityGovernor, Tier } from "./quality";
import { ModulationEvaluator } from "./modulation";
import type { Layer, Preset } from "./preset";
import { ShaderWatchdog } from "./shader";
import { protectExpressionOutput } from "./expression";
import { protectPresetOutput } from "./warpField";
import type { SceneAudioModulator } from "../audio/SceneAudioModulator";
import { layerVisible } from "../panel/layerControls";

type Props = { source: RefObject<SignalSource>; signalView: RefObject<Readonly<import("../audio/SignalSource").Signals> | null>; preset: Preset; weights?: Record<string, number>; governor: QualityGovernor; safe: boolean; soloId: string; previewId: string; onTier: (tier: Tier) => void; performer: Performer; audioGraph: SceneAudioModulator; onShaderDiagnostic: (id: string, message: string) => void; onShaderDisable: (ids: string[]) => void; onExpressionStatus: (target: string, failed: boolean) => void };
function LayerStack({ source, signalView, preset, weights, governor, safe, soloId, previewId, onTier, performer, audioGraph, onShaderDiagnostic, onShaderDisable, onExpressionStatus }: Props) {
  const { scene, camera, renderer, controls, canvas, onFrame } = useStage();
  const current = useRef(preset); current.current = preset;
  const currentWeights = useRef(weights); currentWeights.current = weights;
  const currentSafe = useRef(safe); currentSafe.current = safe;
  const solo = useRef(soloId); solo.current = soloId;
  const preview = useRef(previewId); preview.current = previewId;
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    // An explicit scene background is cleared in the render target's linear colour space.
    const previousBackground = scene.background;
    scene.background = new THREE.Color("#080919");
    const mobile = window.matchMedia("(max-width: 640px)").matches;
    let appliedTier = -1;
    function applyQuality() {
      appliedTier = governor.tier;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1 : 1.5) * governor.settings.scale);
      const bounds = canvas.getBoundingClientRect();
      renderer.setSize(Math.max(1, bounds.width), Math.max(1, bounds.height), false);
      onTier(governor.tier);
    }
    applyQuality();
    const mod = new ModulationEvaluator(onExpressionStatus); mod.configure(current.current);
    const pipeline = createPipeline(renderer, scene, camera, current.current, mod);
    const env = { renderer, feedback: pipeline.feedbackTexture, diagnostic: onShaderDiagnostic };
    const watchdog = new ShaderWatchdog();
    const suppressed = new Set<string>();
    const distance = mod.bind("camera.radius"), orbit = mod.bind("camera.orbitSpeed");
    let previousPreset = current.current;
    let previous: Layer[] | null = null;
    let layers: { id: string; signature: string; enabled: boolean; runtime: LayerRuntime }[] = [];
    function reconcile(definitions: Layer[]) {
      const remaining = new Map(layers.map((entry) => [entry.id, entry]));
      const next = definitions.map((definition, index) => {
        const signature = JSON.stringify([definition.type, definition.blend, definition.type === "spectrum" && definition.tintFromFeedback]);
        let entry = remaining.get(definition.id);
        if (entry && entry.signature !== signature) { scene.remove(entry.runtime.object); entry.runtime.dispose(); entry = undefined; }
        if (!entry) { entry = { id: definition.id, signature, enabled: definition.enabled, runtime: createLayer(definition, mobile, mod, governor.settings, env) }; scene.add(entry.runtime.object); }
        entry.enabled = definition.enabled;
        remaining.delete(definition.id);
        if (!definition.enabled) suppressed.delete(definition.id);
        entry.runtime.object.visible = definition.enabled && !suppressed.has(definition.id);
        if (definition.type === "shader") entry.runtime.setSource?.(definition.source);
        entry.runtime.object.renderOrder = index;
        return entry;
      });
      for (const entry of remaining.values()) { scene.remove(entry.runtime.object); entry.runtime.dispose(); }
      layers = next; previous = definitions;
    }
    reconcile(current.current.layers);
    controls.autoRotate = !reduced.matches; controls.autoRotateSpeed = 0.35;
    controls.enableZoom = false; controls.enablePan = false;
    let lastTime = performance.now() / 1000, lastCut = performer.cut;
    const cutAxis = new THREE.Vector3(0, 1, 0);
    const unsubscribe = onFrame(() => {
      const now = performance.now() / 1000, frame = now - lastTime; lastTime = now;
      if (document.hidden) { governor.reset(); watchdog.reset(); return; }
      governor.observe(frame * 1000);
      const hasShader = current.current.layers.some(layer => layer.type === "shader" && layer.enabled && (!solo.current || solo.current === layer.id || preview.current === layer.id) && !suppressed.has(layer.id));
      protectPresetOutput(current.current, performer);
      protectExpressionOutput(current.current.modulation, performer);
      if (hasShader) {
        performer.protect();
        const decision = watchdog.observe(frame * 1000, governor.tier, governor.targetFps);
        if (decision === "downshift") { governor.tier = 0; governor.reset(); }
        if (decision === "disable") {
          const ids = current.current.layers.filter(layer => layer.type === "shader" && layer.enabled && (!solo.current || solo.current === layer.id || preview.current === layer.id) && !suppressed.has(layer.id)).map(layer => layer.id);
          for (const entry of layers) if (ids.includes(entry.id)) { suppressed.add(entry.id); entry.runtime.object.visible = false; }
          onShaderDisable(ids);
        }
      } else watchdog.reset();
      if (appliedTier !== governor.tier) applyQuality();
      const dt = Math.max(0, Math.min(0.1, frame));
      const signals = source.current.read(now);
      signalView.current = signals;
      if (previousPreset !== current.current) { previousPreset = current.current; mod.configure(current.current); audioGraph.configure(current.current); }
      if (previous !== current.current.layers) reconcile(current.current.layers);
      mod.evaluate(signals, dt, reduced.matches ? 0 : now);
      audioGraph.evaluate(reduced.matches ? 0 : now, mod, signals);
      if (audioGraph.active) performer.protect();
      if (performer.cut !== lastCut) {
        lastCut = performer.cut;
        camera.position.sub(controls.target).applyAxisAngle(cutAxis, Math.PI / 2).add(controls.target);
        camera.lookAt(controls.target);
      }
      controls.autoRotateSpeed = orbit.value;
      camera.position.sub(controls.target).setLength(distance.value).add(controls.target);
      pipeline.update(current.current, signals, now, dt, reduced.matches, governor.settings, currentSafe.current || audioGraph.active || !!preview.current || !!solo.current, performer);
      let previewed = "";
      for (const layer of layers) if (layer.id === preview.current && layer.enabled) previewed = layer.id;
      for (const layer of layers) {
        const selected = previewed === layer.id;
        layer.runtime.object.visible = layerVisible(layer.id, layer.enabled, solo.current, previewed) && !suppressed.has(layer.id);
        const weight = (currentWeights.current?.[layer.id] ?? 1) * (previewed && !selected ? .16 : 1);
        layer.runtime.setOpacity(weight);
        if (layer.runtime.object.visible && weight > 0) layer.runtime.update(signals, now, dt, reduced.matches, governor.settings);
      }
      controls.autoRotate = !reduced.matches;
    });
    return () => {
      unsubscribe(); pipeline.dispose();
      for (const layer of layers) { scene.remove(layer.runtime.object); layer.runtime.dispose(); }
      controls.autoRotate = false;
      scene.background = previousBackground;
    };
  }, [scene, camera, renderer, controls, canvas, onFrame, source, signalView, governor, onTier, performer, audioGraph, onShaderDiagnostic, onShaderDisable, onExpressionStatus]);
  return null;
}

export function Orb(props: Props) {
  return <Stage cameraRadius={5.5} cameraTarget={[0, 0, 0]} clearColor="#080919" fullscreenButton={false} className="stage"><LayerStack {...props} /></Stage>;
}

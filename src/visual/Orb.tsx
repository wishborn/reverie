import { useEffect, useRef, type RefObject } from "react";
import { Stage, useStage } from "@particle-academy/fancy-3d-three/react";
import * as THREE from "three";
import type { SignalSource } from "../audio/SignalSource";
import { createLayer, type LayerRuntime } from "./layers";
import { createPipeline } from "./pipeline";
import { ModulationEvaluator } from "./modulation";
import type { Layer, Preset } from "./preset";

function LayerStack({ source, preset, weights }: { source: RefObject<SignalSource>; preset: Preset; weights?: Record<string, number> }) {
  const { scene, camera, renderer, controls, canvas, onFrame } = useStage();
  const current = useRef(preset); current.current = preset;
  const currentWeights = useRef(weights); currentWeights.current = weights;
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    // An explicit scene background is cleared in the render target's linear colour space.
    const previousBackground = scene.background;
    scene.background = new THREE.Color("#080919");
    const mobile = window.matchMedia("(max-width: 640px)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1 : 1.5));
    const bounds = canvas.getBoundingClientRect();
    renderer.setSize(Math.max(1, bounds.width), Math.max(1, bounds.height), false);
    const mod = new ModulationEvaluator(); mod.configure(current.current);
    const distance = mod.bind("camera.radius"), orbit = mod.bind("camera.orbitSpeed");
    let previousPreset = current.current;
    let previous: Layer[] | null = null;
    let layers: { id: string; signature: string; runtime: LayerRuntime }[] = [];
    function reconcile(definitions: Layer[]) {
      const remaining = new Map(layers.map((entry) => [entry.id, entry]));
      const next = definitions.map((definition, index) => {
        const signature = JSON.stringify([definition.type, definition.blend]);
        let entry = remaining.get(definition.id);
        if (entry && entry.signature !== signature) { scene.remove(entry.runtime.object); entry.runtime.dispose(); entry = undefined; }
        if (!entry) { entry = { id: definition.id, signature, runtime: createLayer(definition, mobile, mod) }; scene.add(entry.runtime.object); }
        remaining.delete(definition.id);
        entry.runtime.object.visible = definition.enabled;
        entry.runtime.object.renderOrder = index;
        return entry;
      });
      for (const entry of remaining.values()) { scene.remove(entry.runtime.object); entry.runtime.dispose(); }
      layers = next; previous = definitions;
    }
    reconcile(current.current.layers);
    const pipeline = createPipeline(renderer, scene, camera, current.current, mod);
    controls.autoRotate = !reduced.matches; controls.autoRotateSpeed = 0.35;
    controls.enableZoom = false; controls.enablePan = false;
    let lastTime = performance.now() / 1000;
    const unsubscribe = onFrame(() => {
      const now = performance.now() / 1000, dt = Math.max(0.001, Math.min(0.1, now - lastTime)); lastTime = now;
      const signals = source.current.read(now);
      if (previousPreset !== current.current) { previousPreset = current.current; mod.configure(current.current); }
      if (previous !== current.current.layers) reconcile(current.current.layers);
      mod.evaluate(signals, dt);
      controls.autoRotateSpeed = orbit.value;
      camera.position.sub(controls.target).setLength(distance.value).add(controls.target);
      for (const layer of layers) {
        const weight = currentWeights.current?.[layer.id] ?? 1;
        layer.runtime.setOpacity(weight);
        if (layer.runtime.object.visible && weight > 0) layer.runtime.update(signals, now, dt, reduced.matches);
      }
      pipeline.update(current.current, signals, now, dt, reduced.matches);
      controls.autoRotate = !reduced.matches;
    });
    return () => {
      unsubscribe(); pipeline.dispose();
      for (const layer of layers) { scene.remove(layer.runtime.object); layer.runtime.dispose(); }
      controls.autoRotate = false;
      scene.background = previousBackground;
    };
  }, [scene, camera, renderer, controls, canvas, onFrame, source]);
  return null;
}

export function Orb({ source, preset, weights }: { source: RefObject<SignalSource>; preset: Preset; weights?: Record<string, number> }) {
  return <Stage cameraRadius={5.5} cameraTarget={[0, 0, 0]} clearColor="#080919" fullscreenButton={false} className="stage"><LayerStack source={source} preset={preset} weights={weights} /></Stage>;
}

import { useEffect, type RefObject } from "react";
import { Stage, useStage } from "@particle-academy/fancy-3d-three/react";
import * as THREE from "three";
import type { SignalSource } from "../audio/SignalSource";
import { SafeGlow } from "./SafeGlow";

function OrbMesh({ source }: { source: RefObject<SignalSource> }) {
  const { scene, controls, onFrame } = useStage();
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const geometry = new THREE.IcosahedronGeometry(1.25, 5);
    const positions = geometry.attributes.position;
    const base = new Float32Array(positions.array);
    const material = new THREE.MeshStandardMaterial({ color: 0x4230a5, emissive: 0x5535df, emissiveIntensity: 0.32, roughness: 0.4, metalness: 0.25, flatShading: true });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    controls.autoRotate = !reduced.matches;
    controls.autoRotateSpeed = 0.35;
    controls.enableZoom = false;
    controls.enablePan = false;
    const safeGlow = new SafeGlow();
    let lastTime = performance.now() / 1000;
    const frame = () => {
      const now = performance.now() / 1000;
      const dt = Math.min(0.1, Math.max(0, now - lastTime)); lastTime = now;
      const s = source.current.read(now);
      const calm = reduced.matches;
      const motionTime = calm ? 0 : now;
      const deformation = calm ? 0.025 : 0.035 + s.bass * 0.18;
      for (let i = 0; i < base.length; i += 3) {
        const x = base[i], y = base[i + 1], z = base[i + 2];
        const wave = Math.sin(x * 3.4 + motionTime * 0.55) * Math.sin(y * 3.1 + z * 2.3 + motionTime * 0.4);
        const scale = 1 + deformation * wave;
        positions.array[i] = x * scale; positions.array[i + 1] = y * scale; positions.array[i + 2] = z * scale;
      }
      positions.needsUpdate = true;
      geometry.computeVertexNormals();
      const pulse = calm ? 1 : 1 + s.beat * 0.12;
      mesh.scale.setScalar(pulse);
      mesh.rotation.y += dt * (calm ? 0 : 0.08);
      // Limit both the range and rate of luminous changes; the background is constant.
      const glow = safeGlow.update(s.brightness, now, dt);
      material.emissiveIntensity = glow;
      material.emissive.setHSL(0.70 + (glow - 0.28) * (0.035 / 0.12), 0.65, 0.38);
      controls.autoRotate = !calm;
    };
    const unsubscribe = onFrame(frame);
    return () => { unsubscribe(); scene.remove(mesh); geometry.dispose(); material.dispose(); controls.autoRotate = false; };
  }, [controls, onFrame, scene, source]);
  return null;
}

export function Orb({ source }: { source: RefObject<SignalSource> }) {
  return <Stage cameraRadius={4.5} cameraTarget={[0, 0, 0]} clearColor="#080919" fullscreenButton={false} className="stage"><OrbMesh source={source} /></Stage>;
}

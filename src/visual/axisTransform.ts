import * as THREE from "three";
import type { Layer } from "./preset";
import type { LayerRuntime } from "./layers";
import type { ModulationEvaluator } from "./modulation";

const axisCode = `
uniform vec3 uAxisTwist, uAxisWave;
vec3 axisDeform(vec3 p) {
  float a=uAxisTwist.x*p.x, c=cos(a), s=sin(a); p.yz=mat2(c,-s,s,c)*p.yz;
  a=uAxisTwist.y*p.y; c=cos(a); s=sin(a); p.xz=mat2(c,-s,s,c)*p.xz;
  a=uAxisTwist.z*p.z; c=cos(a); s=sin(a); p.xy=mat2(c,-s,s,c)*p.xy;
  return p+uAxisWave*vec3(sin(p.y*3.0+p.z),sin(p.z*3.0+p.x),sin(p.x*3.0+p.y));
}`;
const projectVertex = `vec4 mvPosition=vec4(transformed,1.0);
#ifdef USE_BATCHING
  mvPosition=batchingMatrix*mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition=instanceMatrix*mvPosition;
#endif
mvPosition.xyz=axisDeform(mvPosition.xyz); mvPosition=modelViewMatrix*mvPosition; gl_Position=projectionMatrix*mvPosition;`;

/** Common per-layer affine and GPU vertex deformation, after the layer's own animation. */
export function withAxisTransform(layer: Layer, runtime: LayerRuntime, mod: ModulationEvaluator): LayerRuntime {
  if (layer.type === "shader") return runtime;
  const bind = (name: string) => mod.bind(`layers.${layer.id}.transform.${name}`);
  const scale = [bind("scaleX"), bind("scaleY"), bind("scaleZ")], shear = [bind("shearX"), bind("shearY"), bind("shearZ")], rotate = [bind("rotateX"), bind("rotateY"), bind("rotateZ")], twist = [bind("twistX"), bind("twistY"), bind("twistZ")], wave = [bind("waveX"), bind("waveY"), bind("waveZ")];
  const uniforms = { uAxisTwist: { value: new THREE.Vector3() }, uAxisWave: { value: new THREE.Vector3() } };
  const material = runtime.object.material;
  if (material) {
    material.onBeforeCompile = (shader: { uniforms: Record<string, unknown>; vertexShader: string }) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = axisCode + "\n" + shader.vertexShader
        .replace("#include <project_vertex>", projectVertex)
        .replace("/*apply-axis*/", "p=axisDeform(p);")
        .replace("vec4 mv = modelViewMatrix * vec4(p,1.0);", "p=axisDeform(p); vec4 mv = modelViewMatrix * vec4(p,1.0);");
    };
    material.customProgramCacheKey = () => "reverie-axis-v1";
    material.needsUpdate = true;
  }
  const group = new THREE.Group(); group.matrixAutoUpdate = false; group.add(runtime.object);
  const rotation = new THREE.Matrix4(), skew = new THREE.Matrix4(), scaling = new THREE.Matrix4(), angles = new THREE.Euler();
  const value = (binding: typeof scale[number], reduced: boolean) => reduced ? binding.base : binding.value;
  return { ...runtime, object: group, update(signals, time, dt, reduced, quality) {
    runtime.update(signals, time, dt, reduced, quality);
    angles.set(value(rotate[0], reduced), value(rotate[1], reduced), value(rotate[2], reduced)); rotation.makeRotationFromEuler(angles);
    skew.set(1, value(shear[0], reduced), 0, 0, 0, 1, value(shear[1], reduced), 0, value(shear[2], reduced), 0, 1, 0, 0, 0, 0, 1);
    scaling.makeScale(value(scale[0], reduced), value(scale[1], reduced), value(scale[2], reduced));
    group.matrix.copy(rotation).multiply(skew).multiply(scaling); group.matrixWorldNeedsUpdate = true;
    uniforms.uAxisTwist.value.set(value(twist[0], reduced), value(twist[1], reduced), value(twist[2], reduced));
    uniforms.uAxisWave.value.set(value(wave[0], reduced), value(wave[1], reduced), value(wave[2], reduced));
  } };
}

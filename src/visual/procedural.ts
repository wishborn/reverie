import * as THREE from "three";
import type { ProceduralLayer } from "./preset";
import type { ModulationEvaluator } from "./modulation";
import type { LayerRuntime } from "./layers";
import { TIERS } from "./quality";

/** Build bounded, deterministic geometry once; the GPU animates it. */
export function proceduralLayer(layer: ProceduralLayer, mobile: boolean, mod: ModulationEvaluator): LayerRuntime {
  const count = mod.bind(`layers.${layer.id}.params.count`), size = mod.bind(`layers.${layer.id}.params.size`), speed = mod.bind(`layers.${layer.id}.params.speed`), spread = mod.bind(`layers.${layer.id}.params.spread`), react = mod.bind(`layers.${layer.id}.params.react`);
  const hue = mod.bind("colour.hue"), saturation = mod.bind("colour.saturation"), lightness = mod.bind("colour.lightness");
  const values: number[] = []; let seed = 0x127fa31;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const point = (x: number, y: number, z: number) => { values.push(x, y, z); };
  const line = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => { point(ax, ay, az); point(bx, by, bz); };
  const points = layer.type === "fountain" || layer.type === "starfield", ribbons = layer.type === "ribbons";
  if (points) for (let i = 0; i < (mobile ? 1000 : 3000); i++) point(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
  else if (layer.type === "tunnel") {
    for (let ring = 0; ring < 24; ring++) for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24, b = (i + 1) * Math.PI / 24, z = -4 + ring * .25; line(Math.cos(a) * 1.5, Math.sin(a) * 1.5, z, Math.cos(b) * 1.5, Math.sin(b) * 1.5, z); }
  } else if (layer.type === "terrain" || layer.type === "grid") {
    // Coarse full-span lines come first, so lower tiers retain a complete grid.
    for (const gap of [9, 6, 3, 1]) for (let i = 0; i <= 36; i += gap) for (let j = 0; j < 36; j += 3) {
      const fixed = (i - 18) / 6, start = (j - 18) / 6, end = (j + 3 - 18) / 6;
      line(start, 0, fixed, end, 0, fixed); line(fixed, 0, start, fixed, 0, end);
    }
  } else if (ribbons) {
    for (let strand = 0; strand < 7; strand++) for (let i = 0; i < 120; i++) {
      const sample = (n: number, side: number): [number, number, number] => { const t = n / 120, a = t * Math.PI * 5 + strand * Math.PI * 2 / 7, radius = 1.2 + side * .09; return [Math.cos(a) * radius, (t - .5) * 4, Math.sin(a) * radius]; };
      const a = sample(i, -1), b = sample(i, 1), c = sample(i + 1, -1), d = sample(i + 1, 1);
      point(...a); point(...b); point(...c); point(...b); point(...d); point(...c);
    }
  } else if (layer.type === "branching") {
    const queue = [{ x: 0, y: -1.7, angle: 0, length: .95, depth: 9 }];
    for (let i = 0; i < queue.length; i++) { const { x, y, angle, length, depth } = queue[i]; if (!depth) continue; const nx = x + Math.sin(angle) * length, ny = y + Math.cos(angle) * length; line(x, y, 0, nx, ny, 0); queue.push({ x: nx, y: ny, angle: angle - .48, length: length * .72, depth: depth - 1 }, { x: nx, y: ny, angle: angle + .48, length: length * .72, depth: depth - 1 }); }
  } else if (layer.type === "cellular") {
    for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) for (let i = 0; i < 6; i++) { const cx = x * .48 + (y % 2) * .24, cy = y * .42, a = i * Math.PI / 3, b = (i + 1) * Math.PI / 3; line(cx + .27 * Math.cos(a), cy + .27 * Math.sin(a), 0, cx + .27 * Math.cos(b), cy + .27 * Math.sin(b), 0); }
  } else if (layer.type === "glyphs") {
    for (let y = -5; y <= 5; y++) for (let x = -8; x <= 8; x++) for (let s = 0; s < 5; s++) { const px = x * .32, py = y * .36; const ax = Math.round(rnd() * 2) * .1, ay = Math.round(rnd() * 2) * .12; line(px + ax, py + ay, 0, px + Math.round(rnd() * 2) * .1, py + Math.round(rnd() * 2) * .12, 0); }
  } else {
    for (let strand = 0; strand < 14; strand++) for (let i = 0; i < 160; i++) {
      const sample = (n: number): [number, number, number] => {
        const t = n / 159, a = t * Math.PI * 6 + strand * Math.PI / 7;
        if (layer.type === "oscilloscope") return [(t - .5) * 5, Math.sin(t * Math.PI * (4 + strand * .15) + strand) * (.2 + strand * .05), (strand - 7) * .055];
        if (layer.type === "lissajous") return [Math.sin(t * Math.PI * 4 + strand * .12) * 2, Math.sin(t * Math.PI * 6 + strand * .2) * 1.6, (strand - 7) * .06];
        const radius = .2 + t * 2.4; return [Math.cos(a) * radius, Math.sin(a) * radius, (strand - 7) * .09];
      };
      const a = sample(i), b = sample(i + 1); line(...a, ...b);
    }
  }
  if (!points && layer.type !== "terrain" && layer.type !== "grid" && layer.type !== "branching") {
    const stride = ribbons ? 18 : 6, groups = values.length / stride;
    for (let i = groups - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); for (let k = 0; k < stride; k++) { const a = i * stride + k, b = j * stride + k, v = values[a]; values[a] = values[b]; values[b] = v; } }
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute("position", new THREE.Float32BufferAttribute(values, 3));
  const kind = layer.type === "fountain" ? 1 : layer.type === "starfield" ? 2 : layer.type === "terrain" ? 3 : layer.type === "oscilloscope" ? 4 : layer.type === "tunnel" ? 5 : layer.type === "advection" ? 6 : 0;
  const uniforms = { uTime: { value: 0 }, uKind: { value: kind }, uSpeed: { value: 0 }, uSpread: { value: 1 }, uReact: { value: 0 }, uBass: { value: 0 }, uMid: { value: 0 }, uHit: { value: 0 }, uSize: { value: 4 }, uOpacity: { value: 1 }, uColor: { value: new THREE.Color() } };
  const vertexShader = `uniform float uTime,uKind,uSpeed,uSpread,uReact,uBass,uMid,uHit,uSize; varying float vAlpha;
    void main() { vec3 p=position;
      if (uKind==1.0) { float age=fract((position.z+1.0)*0.5+uTime*uSpeed*.04); float a=position.x*3.14159; float r=age*(.5+abs(position.y))*uSpread*(1.0+uHit*uReact*.08); p=vec3(cos(a)*r,-1.4+age*5.0-age*age*4.3,sin(a)*r); p.y+=(uBass*.05+uHit*.08)*uReact; }
      else if (uKind==2.0) { p.xy*=uSpread*3.0; p.z=mod(position.z*2.5+uTime*uSpeed,5.0)-2.5; }
      else if (uKind==3.0) { p.y=(sin(p.x*2.0+uTime*uSpeed)+cos(p.z*2.0-uTime*uSpeed))*(.18+uBass*uReact*.45); }
      else if (uKind==4.0) { p.y+=sin(p.x*4.0+uTime*uSpeed*2.0)*uMid*uReact*.5; }
      else if (uKind==5.0) { p.z=mod(p.z+uTime*uSpeed,6.0)-4.0; p.xy*=1.0+uBass*uReact*.2; }
      else if (uKind==6.0) { float a=uTime*uSpeed*.15+p.z; p.xy=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xy; }
      if (uKind!=1.0 && uKind!=2.0) p*=uSpread;
      /*apply-axis*/
      vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(uSize*1000.0/max(1.0,-mv.z),8.0,24.0); vAlpha=.8; }`;
  const fragmentShader = points ? `uniform vec3 uColor; uniform float uOpacity; varying float vAlpha; void main(){float d=length(gl_PointCoord-.5); gl_FragColor=vec4(uColor,(1.0-smoothstep(.1,.5,d))*uOpacity*vAlpha);}` : `uniform vec3 uColor; uniform float uOpacity; varying float vAlpha; void main(){gl_FragColor=vec4(uColor,uOpacity*vAlpha);}`;
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: layer.blend === "add" ? THREE.AdditiveBlending : THREE.NormalBlending });
  const object = points ? new THREE.Points(geometry, material) : ribbons ? new THREE.Mesh(geometry, material) : new THREE.LineSegments(geometry, material);
  if (layer.type === "terrain" || layer.type === "grid") { object.rotation.x = 1.0; object.position.y = -.6; }
  let weight = 1;
  return { object, update(s, time, _dt, reduced, tier = TIERS[3]) {
    const maximum = Math.min(geometry.attributes.position.count, count.value, tier.particles * (points ? 1 : 2));
    geometry.setDrawRange(0, points ? maximum : ribbons ? Math.floor(maximum / 6) * 6 : Math.floor(maximum / 2) * 2);
    uniforms.uTime.value = reduced ? 0 : time; uniforms.uSpeed.value = reduced ? 0 : speed.value;
    uniforms.uSpread.value = spread.value; uniforms.uReact.value = reduced ? 0 : react.value;
    uniforms.uBass.value = s.bass; uniforms.uMid.value = s.mid; uniforms.uHit.value = Math.max(s.kick, s.snare, s.hat); uniforms.uSize.value = size.value;
    uniforms.uColor.value.setHSL(hue.value, saturation.value, Math.min(.8, lightness.value + .18)); uniforms.uOpacity.value = weight * .7;
  }, setOpacity(v) { weight = v; }, dispose() { geometry.dispose(); material.dispose(); } };
}

/** Each look is ordinary, editable GLSL, with a single quality-bounded raymarch. */
const header = `
vec2 screen() { return (gl_FragCoord.xy - 0.5 * uResolution) / max(1.0, uResolution.y); }
`;
const solid = (field: string, shade: string) => `${header}
float field(vec3 p) { ${field} }
void main() {
  vec2 uv = screen();
  vec3 ro = vec3(0.0,0.0,3.5), rd = normalize(vec3(uv,-1.4));
  float t = 0.0, d = 0.0, hit = 0.0;
  for (int i = 0; i < 48; i++) {
    if (i >= uSteps) break;
    d = field(ro + rd*t);
    if (abs(d) < 0.008) { hit = 1.0; break; }
    t += max(abs(d)*0.7,0.01);
    if (t > 8.0) break;
  }
  vec3 p = ro + rd*t;
  ${shade}
  gl_FragColor = vec4(colour*uIntensity, hit * 0.85);
}`;

export const SHADER_LOOKS = {
  "SDF shapes": solid(`
    float a = uTime*uMotion*0.25; p.xz = mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz;
    p /= uScale;
    float sphere = length(p)-0.82;
    vec3 q = abs(p)-vec3(0.68); float box = length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0);
    return mix(sphere,box,0.45+0.2*sin(uTime*uMotion*0.3))*uScale;`, `
    vec3 colour = (0.25+0.75*abs(normalize(p+vec3(0.001)))) * vec3(0.45,0.32,0.9) * (0.8+uBass*0.4);`),
  Metaballs: solid(`
    p /= uScale; float spread = 0.72 - 0.5*uBeat;
    float a = length(p-vec3(spread,0.15*sin(uTime*uMotion),0.0))-0.58;
    float b = length(p+vec3(spread,0.15*sin(uTime*uMotion),0.0))-0.58;
    float h = max(0.35-abs(a-b),0.0)/0.35;
    return (min(a,b)-h*h*0.0875)*uScale;`, `
    vec3 colour = vec3(0.24,0.45,0.95)*(0.7+0.3*cos(p.y*3.0+uTime*uMotion))*(0.8+uBeat*0.4);`),
  Fractal: solid(`
    p /= uScale; p = abs(p)-0.62; p.xy = mat2(0.8,-0.6,0.6,0.8)*p.xy;
    p = abs(p)-0.34; p.yz = mat2(0.8,-0.6,0.6,0.8)*p.yz;
    p = abs(p)-0.18;
    return (length(p)-0.23)*uScale;`, `
    vec3 colour = vec3(0.85,0.28,0.72)*(0.65+0.35*cos(length(p)*8.0+uTime*uMotion+uTreble));`),
  "Volumetric fog": `${header}
void main() {
  vec2 uv = screen(); vec3 ray = normalize(vec3(uv,-1.4));
  float fog = 0.0, t = 0.0;
  for (int i = 0; i < 48; i++) {
    if (i >= uSteps) break;
    vec3 p = vec3(0.0,0.0,2.0)+ray*t;
    float cloud = exp(-dot(p.xy,p.xy)*2.0/uScale) * (0.5+0.5*sin(p.z*3.0+uTime*uMotion));
    float shaft = exp(-abs(p.x+0.3*sin(p.z))*5.0);
    fog += (cloud+shaft*0.18)*0.035; t += 0.12;
  }
  vec3 colour = vec3(0.19,0.35,0.85)*fog*(0.7+uBass*0.5)*uIntensity;
  gl_FragColor = vec4(colour,clamp(fog*0.7,0.0,0.8));
}`,
} as const;

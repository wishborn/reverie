import { FIRST_LIGHT, parsePreset, type Layer, type Preset } from "../visual/preset";
import { compileExpression, compileWarpExpression } from "../visual/expression";
import { defaultLink, parameters } from "../visual/modulation";
import { validateShaderSource } from "../visual/shader";

export const MAX_MILK_BYTES = 256 * 1024;
const MAX_LINES = 4096, MAX_LINE = 8192, MAX_REPORT = 1000;
type Entry = { key: string; value: string; line: number };
export type ImportReport = { exact: string[]; approximated: string[]; skipped: string[] };
export type MilkImport = { preset: Preset; report: ImportReport };
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const note = (list: string[], message: string) => { if (list.length < MAX_REPORT) list.push(message); else if (list.length === MAX_REPORT) list.push("Further report entries omitted."); };

/** Parse only the INI container. Values, including code, remain inert text. */
export function parseMilk(text: string): Entry[] {
  if (new TextEncoder().encode(text).length > MAX_MILK_BYTES) throw new Error("MilkDrop file exceeds 256 KiB");
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  if (lines.length > MAX_LINES) throw new Error("MilkDrop file has too many lines");
  const entries: Entry[] = []; let section = "", found = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]; if (raw.length > MAX_LINE) throw new Error(`Line ${i + 1} is too long`);
    const line = raw.trim(); if (!line || line.startsWith(";") || line.startsWith("//")) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      section = header[1].toLowerCase();
      if (/^preset\d*$/.test(section)) { if (found) throw new Error("MilkDrop file contains multiple preset sections"); found = true; }
      else if (!/^(?:wave|shape)_\d+$/.test(section)) entries.push({ key: `section.${section.slice(0, 80)}`, value: "", line: i + 1 });
      continue;
    }
    const pair = /^([A-Za-z_][\w.]*)\s*=(.*)$/.exec(line);
    if (!pair) throw new Error(`Malformed MilkDrop line ${i + 1}`);
    if (section && !/^preset\d*$/.test(section) && !/^(?:wave|shape)_\d+$/.test(section)) { entries.push({ key: `section.${section.slice(0, 80)}.${pair[1].toLowerCase()}`, value: "", line: i + 1 }); continue; }
    let key = pair[1].toLowerCase();
    const child = /^(wave|shape)_(\d+)$/.exec(section);
    if (child) key = `${child[1]}code_${child[2]}_${key}`;
    entries.push({ key, value: pair[2].trim(), line: i + 1 });
  }
  if (!found) throw new Error("Missing [preset00] section");
  if (!entries.length) throw new Error("MilkDrop preset is empty");
  return entries;
}

type Variables = Record<string, string>;
const aliases: Record<string, string> = { treb: "treble", treble: "treble", bass_att: "bass", mid_att: "mid", treb_att: "treble", bass: "bass", mid: "mid", time: "time", level: "level", beat: "beat", beatphase: "beatPhase", kick: "kick", snare: "snare", hat: "hat", brightness: "brightness", flux: "flux", bpm: "bpm", bpmconfidence: "bpmConfidence" };
const direct = new Set(["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "log", "log10", "abs", "floor", "min", "max", "clamp", "mix", "step", "smoothstep", "fract"]);
const binary: Record<string, string> = { above: ">", below: "<", equal: "==", band: "&&", bor: "||", pow: "^" };

/** Rewrites whitelisted syntax and substitutes earlier expressions; it never runs file text. */
export function translateMilkExpression(source: string, vars: Variables, pixel = false, depth = 0): string {
  if (depth > 32 || source.length > 512) throw new Error("equation is too complex");
  let result = "", cursor = 0;
  const names = /[A-Za-z_][A-Za-z_0-9]*/g; let match: RegExpExecArray | null;
  while ((match = names.exec(source))) {
    // Scientific notation belongs to a number, not an identifier.
    if (/^[eE]\d*$/.test(match[0]) && /[\d.]/.test(source[match.index - 1] ?? "")) continue;
    const name = match[0].toLowerCase(); result += source.slice(cursor, match.index);
    let after = names.lastIndex; while (/\s/.test(source[after] ?? "")) after++;
    if (source[after] === "(") {
      let level = 1, end = after + 1, start = end; const args: string[] = [];
      for (; end < source.length && level; end++) {
        if (source[end] === "(") level++;
        else if (source[end] === ")") { level--; if (!level) { args.push(source.slice(start, end)); break; } }
        else if (source[end] === "," && level === 1) { args.push(source.slice(start, end)); start = end + 1; }
      }
      if (level) throw new Error("unclosed function call");
      const a = args.map(arg => translateMilkExpression(arg, vars, pixel, depth + 1));
      if (direct.has(name)) result += `${name}(${a.join(",")})`;
      else if (Object.hasOwn(binary, name) && a.length === 2) result += `((${a[0]})${binary[name]}(${a[1]}))`;
      else if (name === "if" && a.length === 3) result += `((${a[0]})?(${a[1]}):(${a[2]}))`;
      else if (name === "sqr" && a.length === 1) result += `((${a[0]})^2)`;
      else if (name === "sqrt" && a.length === 1) result += `((${a[0]})^0.5)`;
      else if (name === "bnot" && a.length === 1) result += `(!(${a[0]}))`;
      else if (name === "sign" && a.length === 1) result += `(((${a[0]})>0)-((${a[0]})<0))`;
      else if (name === "int" && a.length === 1) result += `(((${a[0]})>=0)?floor(${a[0]}):-floor(-(${a[0]})))`;
      else throw new Error(`unsupported function ${name}`);
      cursor = end + 1; names.lastIndex = cursor;
    } else {
      if (Object.hasOwn(vars, name)) result += `(${vars[name]})`;
      else if (Object.hasOwn(aliases, name)) result += aliases[name];
      else if (pixel && ["x", "y", "rad", "ang"].includes(name)) result += name;
      else throw new Error(`unsupported variable ${name}`);
      cursor = names.lastIndex;
    }
    if (result.length > 512) throw new Error("expanded equation is too long");
  }
  result += source.slice(cursor);
  if (result.length > 512) throw new Error("expanded equation is too long");
  if (pixel) compileWarpExpression(result); else compileExpression(result);
  return result;
}

const staticNames: Record<string, string> = {
  fzoom: "zoom", zoom: "zoom", frot: "rot", rot: "rot", fwarp: "warp", warp: "warp", fdecay: "decay", decay: "decay",
  cx: "cx", cy: "cy", dx: "dx", dy: "dy", wave_r: "wave_r", wave_g: "wave_g", wave_b: "wave_b", fwavealpha: "wave_a", wave_a: "wave_a", fwavescale: "wave_scale", wave_scale: "wave_scale",
};
const targets: Record<string, { target: string; convert: (s: string) => string }> = {
  zoom: { target: "feedback.zoom", convert: s => `1/max(0.01,(${s}))` }, rot: { target: "feedback.rotate", convert: s => s },
  warp: { target: "feedback.swirl", convert: s => `(${s})*0.005` }, decay: { target: "feedback.decay", convert: s => s },
  cx: { target: "feedback.centerX", convert: s => s }, cy: { target: "feedback.centerY", convert: s => s },
  dx: { target: "feedback.offsetX", convert: s => s }, dy: { target: "feedback.offsetY", convert: s => s },
  wave_r: { target: "feedback.tint.red", convert: s => s }, wave_g: { target: "feedback.tint.green", convert: s => s }, wave_b: { target: "feedback.tint.blue", convert: s => s },
  wave_scale: { target: "layers.milk-wave.params.radius", convert: s => `1.4+(${s})*0.35` },
  wave_a: { target: "layers.milk-wave.params.opacity", convert: s => s },
};
const numbered = (entries: Entry[], pattern: RegExp) => entries.filter(e => pattern.test(e.key)).sort((a, b) => Number(a.key.match(/\d+$/)?.[0] ?? 0) - Number(b.key.match(/\d+$/)?.[0] ?? 0) || a.line - b.line);

function shaderLayer(lines: Entry[], kind: string, report: ImportReport): Layer | undefined {
  if (!lines.length) return;
  const text = lines.map(e => e.value.replace(/^`/, "")).join("\n").replace(/\/\/[^\n]*/g, " ").trim();
  const wrapped = /^(?:shader_body\s*)?\{([\s\S]*)\}$/i.exec(text);
  const body = wrapped ? wrapped[1].trim() : /[{}]|^shader_body\b/i.test(text) ? "" : text;
  const constant = /^ret\s*=\s*float3\s*\(\s*([-+\d.eE]+)\s*,\s*([-+\d.eE]+)\s*,\s*([-+\d.eE]+)\s*\)\s*;$/i.exec(body);
  const feedback = /^ret\s*=\s*tex2d\s*\(\s*sampler_main\s*,\s*uv\s*\)\s*\.\s*(?:rgb|xyz)\s*;$/i.test(body);
  let source: string | undefined;
  if (constant && constant.slice(1).every(s => Number.isFinite(Number(s)))) {
    const rgb = constant.slice(1).map(s => clamp(Number(s), 0, 1).toFixed(6));
    source = `void main(){ gl_FragColor=vec4(${rgb.join(",")},1.0); }`;
  } else if (feedback) source = "void main(){ gl_FragColor=texture2D(uFeedback,gl_FragCoord.xy/uResolution); }";
  if (!source || validateShaderSource(source)) { note(report.skipped, `${kind} shader: unsupported HLSL; no source executed`); return; }
  note(report.approximated, `${kind} shader: translated a simple colour or feedback sample into a shader layer`);
  return { id: `milk-${kind}`, type: "shader", enabled: true, blend: "normal", source, params: { intensity: 1, scale: 1, motion: 1 } };
}

export function importMilk(text: string, name = "MilkDrop import"): MilkImport {
  const entries = parseMilk(text), report: ImportReport = { exact: [], approximated: [], skipped: [] };
  const preset = structuredClone(FIRST_LIGHT); preset.name = name.replace(/\.milk$/i, "").trim().slice(0, 100) || "MilkDrop import";
  preset.tags = ["milkdrop"]; preset.alwaysLimit = true; preset.modulation = [];
  preset.layers = [{ id: "milk-wave", type: "spectrum", enabled: true, blend: "add", tintFromFeedback: true, params: { bars: 48, radius: 1.75, opacity: .42 } }];
  preset.feedback = { enabled: true, blend: "under", zoom: 1, rotate: 0, swirl: 0, decay: .98, tint: "#ffffff", offsetX: 0, offsetY: 0, centerX: .5, centerY: .5 };
  const vars: Variables = Object.assign(Object.create(null), { zoom: "1", rot: "0", warp: "0", decay: ".98", cx: ".5", cy: ".5", dx: "0", dy: "0", wave_r: "1", wave_g: "1", wave_b: "1", wave_a: ".42", wave_scale: "1" });
  const changed = new Set<string>(), seen = new Set<string>();
  for (const entry of entries) {
    if (!Object.hasOwn(staticNames, entry.key)) continue;
    const n = Number(entry.value); if (!Number.isFinite(n) || !entry.value) throw new Error(`Invalid numeric value on line ${entry.line}`);
    const key = staticNames[entry.key]; vars[key] = String(n); changed.add(key); seen.add(entry.key);
    note(report.approximated, `${entry.key}: mapped to bounded Reverie controls`);
  }
  const initial: Variables = { ...vars };
  function equations(lines: Entry[], values: Variables, pixel: boolean) {
    const updated = new Set<string>();
    for (const entry of lines) for (const statement of entry.value.replace(/\/\/.*$/, "").split(";")) {
      const part = statement.trim(); if (!part) continue;
      const assignment = /^([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.+)$/.exec(part);
      if (!assignment) { note(report.skipped, `line ${entry.line}: unsupported equation`); continue; }
      const key = assignment[1].toLowerCase();
      if (["constructor", "__proto__"].includes(key)) { note(report.skipped, `line ${entry.line}: forbidden variable ${key}`); continue; }
      if (Object.hasOwn(aliases, key) || ["x", "y", "rad", "ang"].includes(key)) { note(report.skipped, `line ${entry.line}: read-only variable ${key}`); continue; }
      try {
        values[key] = translateMilkExpression(assignment[2], values, pixel); updated.add(key);
        note(report.approximated, `line ${entry.line}: ${key} equation translated with bounded controls and available signals`);
      } catch (error) { delete values[key]; updated.delete(key); note(report.skipped, `line ${entry.line}: ${key}: ${error instanceof Error ? error.message : "unsupported equation"}`); }
    }
    return updated;
  }
  const frame = numbered(entries, /^per_frame_?\d+$/); const updated = equations(frame, vars, false);
  for (const key of updated) if (!Object.hasOwn(targets, key)) note(report.approximated, `${key}: substituted into later equations; persistent state is not retained`);
  for (const key of changed) {
    const n = Number(initial[key]); if (!Number.isFinite(n)) continue;
    if (key === "zoom") preset.feedback.zoom = clamp(1 / Math.max(.01, n), .98, 1.02);
    else if (key === "rot") preset.feedback.rotate = clamp(n, -.02, .02);
    else if (key === "warp") preset.feedback.swirl = clamp(n * .005, -.03, .03);
    else if (key === "decay") preset.feedback.decay = clamp(n, 0, .98);
    else if (key === "cx") preset.feedback.centerX = clamp(n, 0, 1);
    else if (key === "cy") preset.feedback.centerY = clamp(n, 0, 1);
    else if (key === "dx") preset.feedback.offsetX = clamp(n, -.1, .1);
    else if (key === "dy") preset.feedback.offsetY = clamp(n, -.1, .1);
    else if (key === "wave_scale" && preset.layers[0].type === "spectrum") preset.layers[0].params.radius = clamp(1.4 + n * .35, 1.4, 3);
    else if (key === "wave_a" && preset.layers[0].type === "spectrum") preset.layers[0].params.opacity = clamp(n, 0, 1);
  }
  const rgb = ["wave_r", "wave_g", "wave_b"].map(k => Math.round(clamp(Number(initial[k]) || 0, 0, 1) * 255).toString(16).padStart(2, "0"));
  preset.feedback.tint = `#${rgb.join("")}`;
  const descriptors = new Map(parameters(preset).map(p => [p.target, p]));
  for (const key of updated) {
    if (!Object.hasOwn(targets, key) || !Object.hasOwn(vars, key)) continue;
    const target = targets[key], parameter = descriptors.get(target.target); if (!parameter) continue;
    try { const expression = target.convert(vars[key]); compileExpression(expression); preset.modulation.push({ ...defaultLink(parameter), source: "expression", expression, amount: 1, smooth: 0 }); note(report.approximated, `${key}: drives ${target.target}, within Reverie's safety bounds`); }
    catch { note(report.skipped, `${key}: translated expression exceeds safe limits`); }
  }
  const pixelLines = numbered(entries, /^per_pixel_?\d+$/);
  if (pixelLines.length) {
    const pixelVars: Variables = Object.create(null);
    for (const key of Object.keys(vars)) if (Object.hasOwn(targets, key) || /^q\d+$/.test(key)) pixelVars[key] = vars[key];
    Object.assign(pixelVars, { dx: "0", dy: "0", zoom: "1", rot: "0" });
    const pixelUpdated = equations(pixelLines, pixelVars, true);
    if (["dx", "dy", "zoom", "rot"].some(k => pixelUpdated.has(k))) {
      preset.feedback.warpField = { dx: pixelVars.dx ?? "0", dy: pixelVars.dy ?? "0", zoom: pixelVars.zoom ?? "1", rot: pixelVars.rot ?? "0" };
      note(report.approximated, "per-pixel equations: bounded 8×8 interpolated feedback displacement field");
    }
    for (const key of pixelUpdated) if (!["dx", "dy", "zoom", "rot"].includes(key)) note(report.skipped, `per-pixel ${key}: no warp target`);
  }
  const enabled = entries.filter(e => {
    if (!/^(?:shape|wave)code_\d+_enabled$/.test(e.key)) return false;
    if (!e.value || !Number.isFinite(Number(e.value))) throw new Error(`Invalid numeric value on line ${e.line}`);
    if (Number(e.value) === 0) { note(report.exact, `${e.key}: disabled`); return false; }
    return true;
  });
  for (const entry of enabled) {
    if (preset.layers.length >= 10) { note(report.skipped, `${entry.key}: layer limit`); continue; }
    const isShape = entry.key.startsWith("shape"), id = `milk-${entry.key.replace(/_enabled$/, "")}`;
    if (isShape) preset.layers.push({ id, type: "geometry", enabled: true, blend: "normal", params: { detail: 12, bass: .08, pulse: .08 } });
    else preset.layers.push({ id, type: "spectrum", enabled: true, blend: "add", tintFromFeedback: true, params: { bars: 48, radius: 2, opacity: .42 } });
    note(report.approximated, `${entry.key}: ${isShape ? "geometry" : "spectrum"} layer; original form and styling differ`);
  }
  note(report.approximated, "main waveform: spectrum ring rather than the original waveform");
  for (const kind of ["warp", "comp"]) {
    const layer = shaderLayer(numbered(entries, new RegExp(`^${kind}_\\d+$`)), kind, report); if (layer && preset.layers.length < 12) preset.layers.push(layer);
    else if (layer) note(report.skipped, `${kind} shader: layer limit`);
  }
  for (const entry of entries) {
    if (seen.has(entry.key) || /^(?:per_frame_?\d+|per_pixel_?\d+|warp_\d+|comp_\d+|(?:shape|wave)code_\d+_enabled)$/.test(entry.key)) continue;
    if (["milkdrop_preset_version", "psversion"].includes(entry.key)) { note(report.exact, `${entry.key}: metadata read`); continue; }
    note(report.skipped, `${entry.key} (line ${entry.line}): not supported`);
  }
  return { preset: parsePreset(preset), report };
}

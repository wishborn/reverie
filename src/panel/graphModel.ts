import type { GraphNode, GraphOutput, ModulationGraph } from "@particle-academy/fancy-audio/modulate";
import type { FlowGraph, FlowNode } from "@particle-academy/fancy-flow";
import type { Preset } from "../visual/preset";
import { parameters, type Parameter } from "../visual/modulation";

export const NODE_TYPES = ["signal", "constant", "lfo", "envelope", "amount", "curve", "range", "smoothing", "combine", "gate"] as const;
export type NodeType = typeof NODE_TYPES[number];
export const EMPTY_SCENE_GRAPH: ModulationGraph = { version: 1, nodes: [], outputs: [] };
export const SIMPLE_CANVAS_LIMIT = 24;
// Pulsing signals require flashing: true even on non-colour controls in fancy-audio.
export function outputSettings(p: Parameter) { return { name: p.target, min: Math.max(-1000, p.min), max: Math.min(1000, p.max), flashing: true }; }

export function newNode(type: NodeType, id: string, input = ""): GraphNode {
  switch (type) {
    case "signal": return { id, type, signal: "band.low" };
    case "constant": return { id, type, value: .5 };
    case "lfo": return { id, type, shape: "sine", hz: .25 };
    case "envelope": return { id, type, trigger: "tempo.beat", decay: .3 };
    case "amount": return { id, type, input, amount: 1, offset: 0 };
    case "curve": return { id, type, input, shape: "smooth" };
    case "range": return { id, type, input, outMin: 0, outMax: 1 };
    case "smoothing": return { id, type, input, rise: .1, fall: .1 };
    case "combine": return { id, type, op: "add", inputs: input ? [input] : [] };
    case "gate": return { id, type, input, control: input, threshold: .5, hold: 0, release: 0 };
  }
}
export function newOutput(preset: Preset, graph: ModulationGraph): GraphOutput | null {
  const descriptor = parameters(preset).find(p => p.target.length <= 64 && !graph.outputs.some(output => output.name === p.target));
  return descriptor ? { ...outputSettings(descriptor), from: graph.nodes[0]?.id ?? "" } : null;
}

export function connectGraph(graph: ModulationGraph, source: string, target: string, targetHandle?: string | null): ModulationGraph {
  const next = structuredClone(graph);
  if (!next.nodes.some(node => node.id === source)) return next;
  if (target.startsWith("output:")) {
    const output = next.outputs[Number(target.slice(7))]; if (output) output.from = source;
  } else {
    const node = next.nodes.find(item => item.id === target);
    if (node?.type === "gate" && targetHandle === "control") node.control = source;
    else if (node && "input" in node) node.input = source;
    else if (node?.type === "combine" && !node.inputs.includes(source) && node.inputs.length < 8) node.inputs.push(source);
  }
  return next;
}

export function deleteNode(graph: ModulationGraph, id: string): ModulationGraph {
  const next = structuredClone(graph); next.nodes = next.nodes.filter(node => node.id !== id);
  for (const node of next.nodes) {
    if ("input" in node && node.input === id) node.input = "";
    if (node.type === "gate" && node.control === id) node.control = "";
    if (node.type === "combine") node.inputs = node.inputs.filter(input => input !== id);
  }
  for (const output of next.outputs) if (output.from === id) output.from = "";
  return next;
}

/** Display ordinary react-to links as their own editable paths alongside the graph. */
export function flowFor(graph: ModulationGraph, preset: Preset): FlowGraph {
  const nodes: FlowNode[] = [], edges: FlowGraph["edges"] = [];
  const add = (id: string, label: string, kind: "trigger" | "action" | "output", x: number, y: number, gate = false) => {
    nodes.push({ id, type: kind, position: { x, y }, data: { kind, label, ...(gate ? { inputs: [{ id: "input", label: "Signal" }, { id: "control", label: "Control" }] } : {}) } } as FlowNode);
  };
  graph.nodes.forEach((node, index) => {
    const source = ["signal", "constant", "lfo", "envelope"].includes(node.type);
    add(node.id, `${node.type} · ${node.id}`, source ? "trigger" : "action", source ? 0 : 210, index * 110, node.type === "gate");
    const inputs = node.type === "gate" ? [node.input, node.control] : "input" in node ? [node.input] : node.type === "combine" ? node.inputs : [];
    inputs.forEach((input, i) => { if (input) edges.push({ id: `graph:${input}:${node.id}:${i}`, source: input, target: node.id, ...(node.type === "gate" ? { targetHandle: i === 0 ? "input" : "control", label: i === 0 ? "Signal" : "Control" } : {}) }); });
  });
  graph.outputs.forEach((output, index) => {
    const id = `output:${index}`; add(id, `Output · ${output.name}`, "output", 420, index * 110);
    if (output.from) edges.push({ id: `graph:${output.from}:${id}`, source: output.from, target: id });
  });
  let simpleCount = 0;
  preset.modulation.forEach((link, index) => {
    if (link.source === "none") return;
    if (simpleCount++ >= SIMPLE_CANVAS_LIMIT) return;
    const a = `simple-source:${index}`, b = `simple-output:${index}`, y = Math.max(180, graph.nodes.length * 110) + (simpleCount - 1) * 110;
    add(a, `React to · ${link.source}`, "trigger", 0, y); add(b, `Simple · ${link.target}`, "output", 260, y);
    edges.push({ id: `simple:${index}`, source: a, target: b });
  });
  return { nodes, edges };
}

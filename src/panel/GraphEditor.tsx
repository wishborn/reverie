import { FlowCanvas } from "@particle-academy/fancy-flow";
import { Button } from "@particle-academy/react-fancy";
import { SIGNAL_NAMES } from "@particle-academy/fancy-audio/analysis";
import type { GraphNode, ModulationGraph } from "@particle-academy/fancy-audio/modulate";
import type { PendingAudioGraph } from "@particle-academy/agent-integrations/bridges/audio";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SceneAudioModulator } from "../audio/SceneAudioModulator";
import { flashingTarget, parameters, SOURCES, type ModulationEntry } from "../visual/modulation";
import { validateSceneGraph } from "../visual/graph";
import type { Preset } from "../visual/preset";
import { connectGraph, deleteNode, EMPTY_SCENE_GRAPH, flowFor, newNode, newOutput, NODE_TYPES, outputSettings, SIMPLE_CANVAS_LIMIT, type NodeType } from "./graphModel";

type Props = {
  preset: Preset; setPreset: React.Dispatch<React.SetStateAction<Preset>>; modulator: SceneAudioModulator;
  proposal: PendingAudioGraph | null; accept: () => void; reject: () => void;
};

/** Valid changes preview immediately; incomplete or invalid drafts never replace the scene. */
export function GraphEditor({ preset, setPreset, modulator, proposal, accept, reject }: Props) {
  const [draft, setDraft] = useState<ModulationGraph>(() => structuredClone(preset.audioGraph ?? EMPTY_SCENE_GRAPH));
  const lastApplied = useRef(JSON.stringify(preset.audioGraph ?? EMPTY_SCENE_GRAPH));
  const [selected, setSelected] = useState("");
  const [kind, setKind] = useState<NodeType>("signal");
  const [errors, setErrors] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, number>>({});
  useEffect(() => {
    const graph = preset.audioGraph ?? EMPTY_SCENE_GRAPH, key = JSON.stringify(graph);
    if (key !== lastApplied.current) { lastApplied.current = key; setDraft(structuredClone(graph)); setErrors([]); }
  }, [preset.audioGraph]);
  useEffect(() => { const timer = window.setInterval(() => setValues(modulator.snapshot()), 200); return () => window.clearInterval(timer); }, [modulator]);
  const proposed = proposal ? validateSceneGraph(proposal.graph, preset) : null;
  const shown = proposed?.ok ? proposed.graph : draft, locked = !!proposal;
  const flow = useMemo(() => flowFor(shown, preset), [shown, preset]);
  const extraSimple = preset.modulation.map((link, index) => ({ link, index })).filter(item => item.link.source !== "none").slice(SIMPLE_CANVAS_LIMIT);
  const descriptors = parameters(preset).filter(p => p.target.length <= 64);
  const chosen = shown.nodes.find(node => node.id === selected);
  const outputIndex = selected.startsWith("output:") ? Number(selected.slice(7)) : -1;
  const output = shown.outputs[outputIndex];
  const simpleIndex = selected.startsWith("simple-source:") ? Number(selected.slice(14)) : selected.startsWith("simple-output:") ? Number(selected.slice(14)) : -1;
  const simple = preset.modulation[simpleIndex];
  function change(next: ModulationGraph) {
    if (locked) return;
    setDraft(next);
    const result = validateSceneGraph(next, preset);
    if (!result.ok) { setErrors(result.errors.map(error => `${error.path}: ${error.message}`)); return; }
    const applied = modulator.replace(result.graph);
    if (!applied.ok) { setErrors(applied.errors.map(error => `${error.path}: ${error.message}`)); return; }
    lastApplied.current = JSON.stringify(applied.graph); setErrors([]);
  }
  function updateNode(update: Partial<GraphNode>) {
    if (!chosen) return;
    change({ ...draft, nodes: draft.nodes.map(node => node.id === chosen.id ? { ...node, ...update } as GraphNode : node) });
  }
  function addNode() {
    if (draft.nodes.length >= 64) return;
    let n = 1; while (draft.nodes.some(node => node.id === `node${n}`)) n++;
    const node = newNode(kind, `node${n}`, draft.nodes[0]?.id ?? "");
    change({ ...draft, nodes: [...draft.nodes, node] }); setSelected(node.id);
  }
  function addOutput() {
    const next = newOutput(preset, draft); if (!next || draft.outputs.length >= 16) return;
    change({ ...draft, outputs: [...draft.outputs, next] }); setSelected(`output:${draft.outputs.length}`);
  }
  function updateOutput(changes: Partial<ModulationGraph["outputs"][number]>) {
    change({ ...draft, outputs: draft.outputs.map((item, index) => index === outputIndex ? { ...item, ...changes } : item) });
  }
  function updateSimple(changes: Partial<ModulationEntry>) {
    setPreset(value => ({ ...value, modulation: value.modulation.map((item, index) => index === simpleIndex ? { ...item, ...changes } : item) }));
  }
  const choices = draft.nodes.filter(node => node.id !== chosen?.id);
  const inputSelect = (value: string, update: (value: string) => void, label = "Input") => <label>{label}<select aria-label={label} disabled={locked} value={value} onChange={event => update(event.target.value)}><option value="">Choose a node</option>{choices.map(node => <option key={node.id} value={node.id}>{node.type} · {node.id}</option>)}</select></label>;
  const numberField = (label: string, value: number | undefined, update: (number: number) => void) => <label>{label}<input aria-label={label} disabled={locked} type="number" step="any" value={value ?? 0} onChange={event => { const value = event.currentTarget.valueAsNumber; if (Number.isFinite(value)) update(value); }} /></label>;
  return <section className="graph-editor" aria-label="Modulation graph editor">
    <h2>Sound graph</h2>
    <p className="hint">Add sound and math nodes, then connect them to an output. Valid changes preview live; incomplete connections leave the current scene unchanged. Graph outputs override simple links to the same control.</p>
    {proposal && <div className="safe-confirm" role="region" aria-label="Agent graph proposal"><p>Your agent proposes this graph. Review it before accepting.</p>{proposed && !proposed.ok && <p role="alert">This proposal no longer fits the scene.</p>}<Button disabled={!proposed?.ok} onClick={accept}>Accept audio graph</Button><Button onClick={reject}>Reject audio graph</Button></div>}
    {!locked && <div className="graph-toolbar"><label>New node<select value={kind} onChange={event => setKind(event.target.value as NodeType)}>{NODE_TYPES.map(type => <option key={type} value={type}>{type === "amount" ? "Scale / offset" : type === "smoothing" ? "Smooth" : type}</option>)}</select></label><Button disabled={draft.nodes.length >= 64} onClick={addNode}>Add node</Button><Button disabled={draft.outputs.length >= 16 || !newOutput(preset, draft)} onClick={addOutput}>Add output</Button></div>}
    <div className="graph-canvas"><FlowCanvas key={`${flow.nodes.length}:${shown.outputs.length}`} nodes={flow.nodes} edges={flow.edges} height={300} fitView fitViewOptions={{ padding: .2, maxZoom: 1 }} nodesDraggable={false} nodesConnectable={!locked} zoomOnWheel={false} onNodeClick={(_event: unknown, node: { id: string }) => setSelected(node.id)} onConnect={(connection: { source: string | null; target: string | null; targetHandle?: string | null }) => { if (!locked && connection.source && connection.target && !connection.source.startsWith("simple-") && !connection.target.startsWith("simple-")) change(connectGraph(draft, connection.source, connection.target, connection.targetHandle)); }} /></div>
    <p className="hint">Select a node below to edit it, or connect ports on the canvas. The list also works with keyboard and touch.</p>
    <div className="graph-node-list" aria-label="Graph nodes">{flow.nodes.map(node => <Button key={node.id} aria-pressed={selected === node.id} onClick={() => setSelected(node.id)}>{node.data.label}</Button>)}{extraSimple.map(({ link, index }) => <Button key={`simple-extra:${index}`} aria-pressed={selected === `simple-output:${index}`} onClick={() => setSelected(`simple-output:${index}`)}>Simple · {link.target}</Button>)}</div>
    {extraSimple.length > 0 && <p className="hint">Additional react-to links are in the list to keep the canvas responsive.</p>}
    {errors.length > 0 && <div role="alert" className="graph-errors"><strong>Not applied yet</strong><ul>{errors.slice(0, 6).map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
    {simple && <div className="graph-fields"><h3>Simple link · {simple.target}</h3><p className="hint">This is the same react-to link shown on the control. Adjust it here or there.{simple.source === "expression" ? " Edit the expression on its control." : ""}</p><label>React to<select disabled={locked} value={simple.source} onChange={event => updateSimple({ source: event.target.value as ModulationEntry["source"] })}>{SOURCES.filter(source => source !== "expression" || simple.source === "expression").map(source => <option key={source} value={source}>{source}</option>)}</select></label>{numberField("Response amount", simple.amount, amount => { if (!locked && amount >= -1 && amount <= 1) updateSimple({ amount }); })}</div>}
    {chosen && <div className="graph-fields"><h3>{chosen.type} · {chosen.id}</h3>
      {chosen.type === "signal" && <label>Signal<select disabled={locked} value={chosen.signal} onChange={event => updateNode({ signal: event.target.value } as Partial<GraphNode>)}>{SIGNAL_NAMES.map(name => <option key={name} value={name}>{name}</option>)}</select></label>}
      {chosen.type === "constant" && numberField("Value", chosen.value, value => updateNode({ value } as Partial<GraphNode>))}
      {chosen.type === "lfo" && <><label>Wave<select disabled={locked} value={chosen.shape} onChange={event => updateNode({ shape: event.target.value } as Partial<GraphNode>)}>{["sine", "triangle", "square", "saw"].map(value => <option key={value}>{value}</option>)}</select></label>{numberField("Frequency (Hz)", chosen.hz, hz => updateNode({ hz } as Partial<GraphNode>))}{numberField("Phase", chosen.phase, phase => updateNode({ phase } as Partial<GraphNode>))}</>}
      {chosen.type === "envelope" && <><label>Trigger<select disabled={locked} value={chosen.trigger} onChange={event => updateNode({ trigger: event.target.value } as Partial<GraphNode>)}>{SIGNAL_NAMES.filter(name => name === "tempo.beat" || name.startsWith("onset")).map(name => <option key={name}>{name}</option>)}</select></label>{numberField("Attack (seconds)", chosen.attack, attack => updateNode({ attack } as Partial<GraphNode>))}{numberField("Decay (seconds)", chosen.decay, decay => updateNode({ decay } as Partial<GraphNode>))}</>}
      {"input" in chosen && inputSelect(chosen.input, input => updateNode({ input } as Partial<GraphNode>))}
      {chosen.type === "amount" && <>{numberField("Scale", chosen.amount, amount => updateNode({ amount } as Partial<GraphNode>))}{numberField("Offset", chosen.offset, offset => updateNode({ offset } as Partial<GraphNode>))}</>}
      {chosen.type === "curve" && <><label>Curve<select disabled={locked} value={chosen.shape} onChange={event => updateNode({ shape: event.target.value } as Partial<GraphNode>)}>{["smooth", "power", "invert"].map(value => <option key={value}>{value}</option>)}</select></label>{chosen.shape === "power" && numberField("Exponent", chosen.exponent ?? 1, exponent => updateNode({ exponent } as Partial<GraphNode>))}</>}
      {chosen.type === "range" && <>{numberField("Input minimum", chosen.inMin, inMin => updateNode({ inMin } as Partial<GraphNode>))}{numberField("Input maximum", chosen.inMax ?? 1, inMax => updateNode({ inMax } as Partial<GraphNode>))}{numberField("Output minimum", chosen.outMin, outMin => updateNode({ outMin } as Partial<GraphNode>))}{numberField("Output maximum", chosen.outMax, outMax => updateNode({ outMax } as Partial<GraphNode>))}</>}
      {chosen.type === "smoothing" && <>{numberField("Rise (seconds)", chosen.rise, rise => updateNode({ rise } as Partial<GraphNode>))}{numberField("Fall (seconds)", chosen.fall, fall => updateNode({ fall } as Partial<GraphNode>))}</>}
      {chosen.type === "gate" && <>{inputSelect(chosen.control, control => updateNode({ control } as Partial<GraphNode>), "Gate control")}{numberField("Threshold", chosen.threshold, threshold => updateNode({ threshold } as Partial<GraphNode>))}{numberField("Hold (seconds)", chosen.hold, hold => updateNode({ hold } as Partial<GraphNode>))}{numberField("Release (seconds)", chosen.release, release => updateNode({ release } as Partial<GraphNode>))}<p className="hint">The signal passes while control is at or above the threshold; hold and release soften its close.</p></>}
      {chosen.type === "combine" && <><label>Operation<select disabled={locked} value={chosen.op} onChange={event => updateNode({ op: event.target.value } as Partial<GraphNode>)}>{["add", "multiply", "min", "max", "mix"].map(value => <option key={value}>{value}</option>)}</select></label>{chosen.op === "mix" && numberField("Mix", chosen.mix ?? .5, mix => updateNode({ mix } as Partial<GraphNode>))}<p>Inputs: {chosen.inputs.join(", ") || "none"}</p>{chosen.inputs.map(input => <Button key={input} disabled={locked} onClick={() => updateNode({ inputs: chosen.inputs.filter(item => item !== input) } as Partial<GraphNode>)}>Remove {input}</Button>)}{inputSelect("", input => { if (input && !chosen.inputs.includes(input)) updateNode({ inputs: [...chosen.inputs, input] } as Partial<GraphNode>); }, "Add input")}</>}
      {!locked && <Button onClick={() => { change(deleteNode(draft, chosen.id)); setSelected(""); }}>Delete node</Button>}
    </div>}
    {output && <div className="graph-fields"><h3>Output</h3><label>Control<select aria-label="Control" disabled={locked} value={output.name} onChange={event => { const p = descriptors.find(item => item.target === event.target.value); if (p) updateOutput(outputSettings(p)); }}>{descriptors.map(p => <option key={p.target} value={p.target}>{p.target}</option>)}</select></label>{inputSelect(output.from, from => updateOutput({ from }))}{numberField("Minimum", output.min, min => updateOutput({ min }))}{numberField("Maximum", output.max ?? 1, max => updateOutput({ max }))}<p className="hint">{flashingTarget(output.name) ? "Light-changing output: flash limiting is always on." : "Output is clamped to the control's range."} Current value: {Number.isFinite(values[output.name]) ? values[output.name].toFixed(3) : "—"}</p>{!locked && <Button onClick={() => { change({ ...draft, outputs: draft.outputs.filter((_, index) => index !== outputIndex) }); setSelected(""); }}>Delete output</Button>}</div>}
  </section>;
}

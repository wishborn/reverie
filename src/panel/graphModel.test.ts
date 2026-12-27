import { describe, expect, it } from "vitest";
import { parseGraph } from "@particle-academy/fancy-audio/modulate";
import { FIRST_LIGHT, parsePreset } from "../visual/preset";
import { validateSceneGraph } from "../visual/graph";
import { connectGraph, deleteNode, EMPTY_SCENE_GRAPH, flowFor, newNode, newOutput, outputSettings } from "./graphModel";
import { parameters } from "../visual/modulation";

describe("graph editor model", () => {
  it("creates and connects supported nodes to scene outputs", () => {
    const preset = parsePreset(FIRST_LIGHT);
    let graph = { ...EMPTY_SCENE_GRAPH, nodes: [newNode("signal", "a"), newNode("amount", "b", "a")] };
    graph = { ...graph, outputs: [newOutput(preset, graph)!] };
    graph = connectGraph(graph, "b", "output:0");
    expect(validateSceneGraph(graph, preset).ok).toBe(true);
    expect(graph.outputs[0].flashing).toBe(true);
    expect(flowFor(graph, preset).edges).toHaveLength(2);
    expect(parseGraph(deleteNode(graph, "a")).ok).toBe(false);
    expect(graph.nodes).toHaveLength(2);
  });
  it("rejects cycles, unknown targets and unsafe light outputs", () => {
    const preset = parsePreset(FIRST_LIGHT);
    const cycle = { version: 1, nodes: [newNode("amount", "a", "b"), newNode("amount", "b", "a")], outputs: [] };
    expect(validateSceneGraph(cycle, preset).ok).toBe(false);
    const graph = { version: 1, nodes: [newNode("signal", "a")], outputs: [{ name: "colour.hue", from: "a", flashing: false }] };
    expect(validateSceneGraph(graph, preset).ok).toBe(false);
    expect(validateSceneGraph({ ...graph, outputs: [{ name: "bad.target", from: "a", flashing: true }] }, preset).ok).toBe(false);
  });
  it("connects both gate inputs and validates control cycles", () => {
    const preset = parsePreset(FIRST_LIGHT);
    let graph = { ...EMPTY_SCENE_GRAPH, nodes: [newNode("signal", "a"), newNode("signal", "b"), newNode("gate", "g", "a")] };
    graph = connectGraph(graph, "b", "g", "control");
    expect(validateSceneGraph(graph, preset).ok).toBe(true);
    expect(flowFor(graph, preset).edges.filter(edge => edge.target === "g").map(edge => edge.targetHandle)).toEqual(["input", "control"]);
    expect(parseGraph(deleteNode(graph, "b")).ok).toBe(false);
    graph = connectGraph(graph, "g", "g", "control");
    expect(validateSceneGraph(graph, preset).ok).toBe(false);
  });
  it("renders ordinary react-to links as paths in the same surface", () => {
    const preset = parsePreset(FIRST_LIGHT);
    preset.modulation = [{ target: "colour.hue", source: "bass", amount: .5, curve: "linear", min: 0, max: 1, smooth: .1 }];
    const flow = flowFor(EMPTY_SCENE_GRAPH, preset);
    expect(flow.nodes.map(node => node.id)).toEqual(["simple-source:0", "simple-output:0"]);
    expect(flow.edges[0]).toMatchObject({ source: "simple-source:0", target: "simple-output:0" });
  });
  it("bounds output defaults to fancy-audio's graph limit", () => {
    const preset = parsePreset(FIRST_LIGHT), count = parameters(preset).find(item => item.target === "layers.swarm.params.count")!;
    expect(count.max).toBeGreaterThan(1000);
    expect(outputSettings(count)).toMatchObject({ min: count.min, max: 1000, flashing: true });
    const camera = parameters(preset).find(item => item.target === "camera.radius")!;
    const beat = { version: 1, nodes: [{ id: "b", type: "signal", signal: "tempo.beat" }], outputs: [{ ...outputSettings(camera), from: "b" }] };
    expect(validateSceneGraph(beat, preset).ok).toBe(true);
  });
});

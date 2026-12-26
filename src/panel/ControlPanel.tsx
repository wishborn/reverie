import { Accordion, Button, ColorPicker, Drawer, Select, Tabs } from "@particle-academy/react-fancy";
import { useState, type ReactNode, type RefObject } from "react";
import { defaultLink, parameters, setParameter, type ModulationEntry } from "../visual/modulation";
import { newProceduralLayer, PROCEDURAL_TYPES, type Layer, type PostEffect, type Preset, type ProceduralType } from "../visual/preset";
import { PerformancePanel, type PerformanceProps } from "./PerformancePanel";
import { PresetsPanel, type PresetDeviceActions } from "./PresetsPanel";
import type { PresetPlayer } from "../presets/usePresetPlayer";
import { ParameterControl } from "./ParameterControl";
import { ShaderEditor } from "./ShaderEditor";
import { SHADER_LOOKS } from "../visual/shaderSources";

export const TABS = ["Audio", "Layers", "Camera", "Colour", "Effects", "Modulation", "Presets", "Performance", "Agent"];
export function ControlPanel({ open, close, small, tab, setTab, preset, setPreset, audio, capture, player, performance, shaderDiagnostics, onShaderRetry, expressionErrors, agent, presetDeviceActions, libraryRevision }: {
  open: boolean; close: () => void; small: boolean; tab: string; setTab: (v: string) => void;
  preset: Preset; setPreset: React.Dispatch<React.SetStateAction<Preset>>; audio: ReactNode; capture: ReactNode; player: PresetPlayer;
  performance: PerformanceProps;
  shaderDiagnostics: Record<string, string>;
  onShaderRetry: (id: string) => void;
  expressionErrors: Record<string, boolean>;
  agent: ReactNode;
  presetDeviceActions: RefObject<PresetDeviceActions | null>;
  libraryRevision: number;
}) {
  const [newType, setNewType] = useState<ProceduralType>("fountain");
  const descriptors = parameters(preset);
  function updateLink(target: string, changes: Partial<ModulationEntry>) {
    setPreset(value => {
      const p = parameters(value).find(item => item.target === target)!;
      const existing = value.modulation.find(item => item.target === target) ?? defaultLink(p);
      const index = value.modulation.findIndex(item => item.target === target);
      const modulation = value.modulation.slice();
      if (index < 0) modulation.push({ ...existing, ...changes }); else modulation[index] = { ...existing, ...changes };
      return { ...value, modulation };
    });
  }
  const controls = (group: string) => descriptors.filter(p => p.group === group).map(p =>
    <ParameterControl key={p.target} parameter={p} preset={preset} expressionFailed={!!expressionErrors[p.target]} setValue={(target, number) => setPreset(value => setParameter(value, target, number))} setLink={updateLink} setLock={target => setPreset(value => ({ ...value, locks: value.locks.includes(target) ? value.locks.filter(lock => lock !== target) : [...value.locks, target] }))} />);
  function toggleLayer(id: string) {
    setPreset(value => ({ ...value, layers: value.layers.map(layer => layer.id === id ? { ...layer, enabled: !layer.enabled } as Layer : layer) }));
  }
  function toggleEffect(type: PostEffect["type"]) {
    setPreset(value => ({ ...value, post: value.post.map(effect => effect.type === type ? { ...effect, enabled: !effect.enabled } : effect) }));
  }
  return <Drawer open={open} onClose={close} backdrop={false} keepMounted side={small ? "bottom" : "end"} size="xl" className="control-drawer" aria-label="Reverie controls">
    <Drawer.Body className="drawer-body">
      {capture && <div className="in-panel-capture">{capture}</div>}
      <div className="drawer-heading"><div><div className="section-kicker">REVERIE / 01</div><h1>Shape the moment.</h1><p>Choose a sound and let the light follow.</p></div><Button onClick={close} aria-label="Close controls">×</Button></div>
      <Tabs activeTab={tab} onTabChange={setTab} variant="underline">
        <Tabs.List className="panel-tabs">{TABS.map(name => <Tabs.Tab key={name} value={name}>{name}</Tabs.Tab>)}</Tabs.List>
        <Tabs.Panels>
          <Tabs.Panel value="Audio"><div className="panel-section">{audio}</div></Tabs.Panel>
          <Tabs.Panel value="Layers"><div className="panel-section"><Select label="New layer" value={newType} list={PROCEDURAL_TYPES.map(type => ({ value: type, label: type[0].toUpperCase() + type.slice(1) }))} onValueChange={value => setNewType(value as ProceduralType)} /><Button disabled={preset.layers.length >= 12} onClick={() => setPreset(value => {
            if (value.layers.length >= 12) return value;
            const ids = new Set(value.layers.map(layer => layer.id)); let n = 1; while (ids.has(`${newType}-${n}`)) n++;
            return { ...value, layers: [...value.layers, newProceduralLayer(newType, `${newType}-${n}`)] };
          })}>Add layer</Button><Button disabled={preset.layers.length >= 12} onClick={() => setPreset(value => {
            if (value.layers.length >= 12) return value;
            const ids = new Set(value.layers.map(layer => layer.id)); let n = 1; while (ids.has(`shader-${n}`)) n++;
            return { ...value, layers: [...value.layers, { id: `shader-${n}`, type: "shader", enabled: true, blend: "normal", source: SHADER_LOOKS["SDF shapes"], params: { intensity: .8, scale: 1, motion: 1 } }] };
          })}>Add shader layer</Button><Accordion type="multiple">{preset.layers.map(layer => <Accordion.Item key={layer.id} value={layer.id}>
            <Accordion.Trigger>{layer.type === "spectrum" ? "Spectrum ring" : layer.type} · {layer.enabled ? "on" : "off"}</Accordion.Trigger><Accordion.Content>
              <Button aria-pressed={layer.enabled} onClick={() => { if (layer.type === "shader" && !layer.enabled) onShaderRetry(layer.id); toggleLayer(layer.id); }}>{layer.enabled ? "Disable" : "Enable"} {layer.type}</Button>
              <Select label="Blend" list={["normal", "add"]} value={layer.blend} onValueChange={blend => setPreset(value => ({ ...value, layers: value.layers.map(l => l.id === layer.id ? { ...l, blend } as Layer : l) }))} />
              {controls(layer.id)}
              {layer.type === "shader" && <ShaderEditor key={layer.id} layer={layer} diagnostic={shaderDiagnostics[layer.id]} apply={source => setPreset(value => ({ ...value, layers: value.layers.map(l => l.id === layer.id && l.type === "shader" ? { ...l, source } : l) }))} />}
              <Button onClick={() => setPreset(value => ({ ...value, layers: value.layers.filter(l => l.id !== layer.id), modulation: value.modulation.filter(m => !m.target.startsWith(`layers.${layer.id}.`)), locks: value.locks.filter(target => !target.startsWith(`layers.${layer.id}.`)) }))}>Remove layer</Button>
            </Accordion.Content></Accordion.Item>)}</Accordion></div></Tabs.Panel>
          <Tabs.Panel value="Camera"><div className="panel-section">{controls("camera")}</div></Tabs.Panel>
          <Tabs.Panel value="Colour"><div className="panel-section">{controls("colour")}<ColorPicker label="Feedback tint" value={preset.feedback.tint} onChange={tint => setPreset(value => ({ ...value, feedback: { ...value.feedback, tint } }))} /><p className="hint">Tint channels can also be adjusted with sliders in Effects.</p></div></Tabs.Panel>
          <Tabs.Panel value="Effects"><div className="panel-section"><Accordion type="multiple">
            <Accordion.Item value="feedback"><Accordion.Trigger>Feedback · {preset.feedback.enabled ? "on" : "off"}</Accordion.Trigger><Accordion.Content>
              <Button aria-pressed={preset.feedback.enabled} onClick={() => setPreset(value => ({ ...value, feedback: { ...value.feedback, enabled: !value.feedback.enabled } }))}>{preset.feedback.enabled ? "Disable" : "Enable"} feedback</Button>
              <Select label="Feedback placement" list={["under", "over"]} value={preset.feedback.blend} onValueChange={blend => setPreset(value => ({ ...value, feedback: { ...value.feedback, blend: blend as "under" | "over" } }))} />{controls("feedback")}
            </Accordion.Content></Accordion.Item>
            {preset.post.map(effect => <Accordion.Item key={effect.type} value={effect.type}><Accordion.Trigger>{effect.type} · {effect.enabled ? "on" : "off"}</Accordion.Trigger><Accordion.Content>
              <Button aria-pressed={effect.enabled} onClick={() => toggleEffect(effect.type)}>{effect.enabled ? "Disable" : "Enable"} {effect.type}</Button>{controls(effect.type)}
            </Accordion.Content></Accordion.Item>)}
          </Accordion></div></Tabs.Panel>
          <Tabs.Panel value="Modulation"><div className="panel-section"><p className="hint">Choose a signal and amount on any control. Advanced settings shape its response and output range.</p><Accordion type="multiple">{[...new Set(descriptors.map(p => p.group))].map(group => <Accordion.Item key={group} value={group}><Accordion.Trigger>{group}</Accordion.Trigger><Accordion.Content>{controls(group)}</Accordion.Content></Accordion.Item>)}</Accordion></div></Tabs.Panel>
          <Tabs.Panel value="Presets" keepMounted><PresetsPanel preset={preset} player={player} deviceActions={presetDeviceActions} libraryRevision={libraryRevision} /></Tabs.Panel>
          <Tabs.Panel value="Performance"><PerformancePanel {...performance} /></Tabs.Panel>
          <Tabs.Panel value="Agent"><div className="panel-section" data-agent-target="agent">{agent}</div></Tabs.Panel>
        </Tabs.Panels>
      </Tabs>
      <div className="drawer-bottom"><p>D-pad to move and adjust · A select · B close · LB/RB tabs · H hide</p></div>
    </Drawer.Body>
  </Drawer>;
}

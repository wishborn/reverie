import { Accordion, Button, ColorPicker, Drawer, Select, Slider, Tabs } from "@particle-academy/react-fancy";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { defaultLink, parameters, setParameter, SOURCES, type ModulationEntry, type Parameter } from "../visual/modulation";
import { FIRST_LIGHT, newProceduralLayer, PROCEDURAL_TYPES, type Layer, type PostEffect, type Preset, type ProceduralType } from "../visual/preset";
import type { Signals } from "../audio/SignalSource";
import { PerformancePanel, type PerformanceProps } from "./PerformancePanel";
import { PresetsPanel, type PresetDeviceActions } from "./PresetsPanel";
import type { PresetPlayer } from "../presets/usePresetPlayer";
import { ParameterControl } from "./ParameterControl";
import { ShaderEditor } from "./ShaderEditor";
import { SHADER_LOOKS } from "../visual/shaderSources";
import { describeParameter, LAYER_ICONS, LAYER_NAMES, macroTargets, moveLayer } from "./layerControls";
import { removeGraphTargets } from "../visual/graph";

export const TABS = ["Audio", "Layers", "Camera", "Colour", "Effects", "Modulation", "Presets", "Performance", "Agent"];
const ADD_TYPES = ["geometry", "particles", "spectrum", ...PROCEDURAL_TYPES, "shader"] as const;
const AXIS_GROUPS = [["scale", "Stretch"], ["shear", "Slant"], ["rotate", "Rotate"], ["twist", "Twist"], ["wave", "Wave"]] as const;

export function ControlPanel({ open, close, small, tab, setTab, preset, setPreset, viewMode, setViewMode, soloId, setSoloId, setPreviewId, signalView, audio, capture, player, surpriseMe, surpriseNotice, surprisePulse, performance, shaderDiagnostics, onShaderRetry, expressionErrors, agent, graph, presetDeviceActions, libraryRevision }: {
  open: boolean; close: () => void; small: boolean; tab: string; setTab: (v: string) => void;
  preset: Preset; setPreset: React.Dispatch<React.SetStateAction<Preset>>; viewMode: "simple" | "advanced"; setViewMode: (v: "simple" | "advanced") => void;
  soloId: string; setSoloId: (id: string) => void; setPreviewId: (id: string) => void; signalView: RefObject<Readonly<Signals> | null>;
  audio: ReactNode; capture: ReactNode; player: PresetPlayer; surpriseMe: () => void; surpriseNotice: string; surprisePulse: number; performance: PerformanceProps;
  shaderDiagnostics: Record<string, string>; onShaderRetry: (id: string) => void; expressionErrors: Record<string, boolean>; agent: ReactNode; graph: ReactNode;
  presetDeviceActions: RefObject<PresetDeviceActions | null>; libraryRevision: number;
}) {
  const [newType, setNewType] = useState<Layer["type"]>("fountain");
  const descriptors = parameters(preset), simple = viewMode === "simple";
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      const values = signalView.current; if (!values) return;
      for (const meter of document.querySelectorAll<HTMLMeterElement>("[data-signal-meter]")) {
        const name = meter.dataset.signalMeter as keyof Signals;
        if (meter.getClientRects().length && Object.hasOwn(values, name)) meter.value = Math.max(0, Math.min(1, values[name]));
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [open, signalView]);
  function updateLink(target: string, changes: Partial<ModulationEntry>) {
    setPreset(value => {
      const p = parameters(value).find(item => item.target === target); if (!p) return value;
      const existing = value.modulation.find(item => item.target === target) ?? defaultLink(p);
      const index = value.modulation.findIndex(item => item.target === target), modulation = value.modulation.slice();
      if (index < 0) modulation.push({ ...existing, ...changes }); else modulation[index] = { ...existing, ...changes };
      return { ...value, modulation };
    });
  }
  const control = (p: Parameter, compact = simple) => <ParameterControl key={p.target} parameter={p} preset={preset} simple={compact} expressionFailed={!!expressionErrors[p.target]} setValue={(target, number) => setPreset(value => setParameter(value, target, number))} setLink={updateLink} setLock={target => setPreset(value => ({ ...value, locks: value.locks.includes(target) ? value.locks.filter(lock => lock !== target) : [...value.locks, target] }))} />;
  const controls = (group: string) => descriptors.filter(p => p.group === group).map(p => control(p));
  function toggleLayer(id: string) {
    setPreset(value => ({ ...value, layers: value.layers.map(layer => layer.id === id ? { ...layer, enabled: !layer.enabled } as Layer : layer) }));
  }
  function toggleEffect(type: PostEffect["type"]) {
    setPreset(value => ({ ...value, post: value.post.map(effect => effect.type === type ? { ...effect, enabled: !effect.enabled } : effect) }));
  }
  function addLayer() {
    setPreset(value => {
      if (value.layers.length >= 12) return value;
      const ids = new Set(value.layers.map(layer => layer.id)); let n = 1; while (ids.has(`${newType}-${n}`)) n++;
      const id = `${newType}-${n}`;
      let layer: Layer;
      if (newType === "shader") layer = { id, type: "shader", enabled: true, blend: "normal", source: SHADER_LOOKS["SDF shapes"], params: { intensity: .8, scale: 1, motion: 1 } };
      else if (newType === "geometry" || newType === "particles" || newType === "spectrum") layer = { ...structuredClone(FIRST_LIGHT.layers.find(item => item.type === newType)!), id, enabled: true } as Layer;
      else layer = newProceduralLayer(newType as ProceduralType, id);
      return { ...value, layers: [...value.layers, layer] };
    });
  }
  function macroSlider(label: string, target: string, hint: string, uniform = false) {
    const p = descriptors.find(item => item.target === target); if (!p) return null;
    return <div className="macro-control" key={label} data-agent-target={target}><Slider label={label} description={hint} min={p.min} max={p.max} step={p.step} value={p.value} showValue onValueChange={number => setPreset(value => {
      if (!uniform) return setParameter(value, target, number);
      let next = value; for (const axis of ["X", "Y", "Z"]) next = setParameter(next, target.slice(0, -1) + axis, number); return next;
    })} /></div>;
  }
  function macros(layer: Layer) {
    const m = macroTargets(layer), p = descriptors.find(item => item.target === m.response)!;
    const link = preset.modulation.find(item => item.target === m.response) ?? defaultLink(p);
    return <div className="macro-grid">
      {macroSlider("Size", m.size, "Makes this layer larger or smaller.", m.uniformScale)}
      {m.motion ? macroSlider("Motion", m.motion, "Changes how this layer moves.") : <div className="macro-control"><Slider label="Motion" description="Makes the ring size move with the beat." min={-1} max={1} step={.01} value={link.amount} showValue onValueChange={amount => updateLink(m.response, { amount, source: link.source === "none" ? "beat" : link.source })} /></div>}
      {macroSlider("Energy", m.energy, "Changes the layer's strength or density.")}
      {layer.type === "spectrum" && layer.tintFromFeedback ? <div className="macro-control"><ColorPicker label="Colour" value={preset.feedback.tint} onChange={tint => setPreset(value => ({ ...value, feedback: { ...value.feedback, tint } }))} /><p className="hint">This ring shares its colour with the trail.</p></div> : layer.type !== "shader" ? macroSlider("Colour", "colour.hue", "Changes the shared colour of the scene.") : <p className="hint">Shader colour is set in its source in Advanced view.</p>}
      <div className="macro-control"><Select label="React to" description="Choose the sound that moves this layer." list={SOURCES.filter(source => source !== "expression" || link.source === "expression").map(source => ({ value: source, label: source === "none" ? "No sound" : source === "expression" ? "Expression (edit in Advanced)" : source }))} value={link.source} onValueChange={source => updateLink(m.response, { source: source as ModulationEntry["source"] })} />
        <Slider label="Response amount" description="Sets how strongly the chosen sound changes this layer." min={-1} max={1} step={.01} value={link.amount} showValue onValueChange={amount => updateLink(m.response, { amount })} />
        {link.source !== "none" && link.source !== "expression" && <div className="signal-link"><span>Following {link.source}</span><meter min={0} max={1} value={0} data-signal-meter={link.source} aria-label={`Current ${link.source} signal`} /></div>}
      </div>
    </div>;
  }
  function axes(layer: Layer) {
    if (layer.type === "shader") return null;
    return <Accordion type="multiple">{AXIS_GROUPS.map(([key, label]) => {
      const items = ["X", "Y", "Z"].map(axis => descriptors.find(p => p.target === `layers.${layer.id}.transform.${key}${axis}`)!).filter(Boolean);
      return <Accordion.Item key={key} value={key}><Accordion.Trigger>{label} · XYZ</Accordion.Trigger><Accordion.Content>
        <fieldset className="xyz-widget"><legend>{label} by axis</legend><p className="hint">Adjust X, Y and Z independently; open sound response for modulation.</p><div className="xyz-grid">{items.map(p => <Slider key={p.target} label={p.label.slice(-1)} description={describeParameter(p).hint} min={p.min} max={p.max} step={p.step} value={p.value} showValue onValueChange={number => setPreset(value => setParameter(value, p.target, number))} />)}</div></fieldset>
        <Accordion><Accordion.Item value="sound"><Accordion.Trigger>Sound response · {label}</Accordion.Trigger><Accordion.Content>{items.map(p => control(p, false))}</Accordion.Content></Accordion.Item></Accordion>
      </Accordion.Content></Accordion.Item>;
    })}</Accordion>;
  }
  return <Drawer open={open} onClose={close} backdrop={false} keepMounted side={small ? "bottom" : "end"} size="xl" className="control-drawer" aria-label="Reverie controls">
    <Drawer.Body className="drawer-body">
      {capture && <div className="in-panel-capture">{capture}</div>}
      <div className="drawer-heading"><div><div className="section-kicker">REVERIE / 01</div><h1>Shape the moment.</h1><p>Choose a sound and let the light follow.</p></div><Button onClick={close} aria-label="Close controls">×</Button></div>
      <div className="view-mode" role="group" aria-label="Control detail"><Button aria-pressed={simple} onClick={() => setViewMode("simple")}>Simple</Button><Button aria-pressed={!simple} onClick={() => setViewMode("advanced")}>Advanced</Button><p className="hint">{simple ? "A few controls for each layer." : "All controls, sound links and axis settings."}</p></div>
      <Tabs activeTab={tab} onTabChange={setTab} variant="underline"><Tabs.List className="panel-tabs">{TABS.map(name => <Tabs.Tab key={name} value={name}>{name}</Tabs.Tab>)}</Tabs.List><Tabs.Panels>
        <Tabs.Panel value="Audio"><div className="panel-section">{audio}</div></Tabs.Panel>
        <Tabs.Panel value="Layers"><div className="panel-section">
          <h2>Scene layers</h2><p className="hint">Layers combine from top to bottom. Focus or hover a visible layer to preview it; solo isolates it. Muted layers stay muted.</p>
          <Select label="New layer" description="Choose a visual to add to the scene." value={newType} list={ADD_TYPES.map(type => ({ value: type, label: LAYER_NAMES[type] }))} onValueChange={value => setNewType(value as Layer["type"])} />
          <Button disabled={preset.layers.length >= 12} onClick={addLayer}>Add layer</Button>
          <Accordion type="multiple">{preset.layers.map((layer, index) => <Accordion.Item key={layer.id} value={layer.id}>
            <div className="layer-row" data-agent-target={layer.id} onMouseEnter={() => setPreviewId(layer.id)} onMouseLeave={event => { if (!event.currentTarget.contains(document.activeElement)) setPreviewId(""); }} onFocus={() => setPreviewId(layer.id)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null) && !event.currentTarget.matches(":hover")) setPreviewId(""); }}>
              <span className="layer-icon" aria-hidden="true">{LAYER_ICONS[layer.type]}</span><Accordion.Trigger>{LAYER_NAMES[layer.type]} · {layer.id} · {layer.enabled ? "visible" : "muted"}</Accordion.Trigger>
              <div className="layer-actions"><Button aria-label={`Move ${LAYER_NAMES[layer.type]} ${layer.id} up`} disabled={index === 0} onClick={() => setPreset(value => moveLayer(value, layer.id, -1))}>↑</Button><Button aria-label={`Move ${LAYER_NAMES[layer.type]} ${layer.id} down`} disabled={index === preset.layers.length - 1} onClick={() => setPreset(value => moveLayer(value, layer.id, 1))}>↓</Button><Button aria-label={`${soloId === layer.id ? "End solo for" : "Solo"} ${LAYER_NAMES[layer.type]} ${layer.id}`} aria-pressed={soloId === layer.id} onClick={() => setSoloId(soloId === layer.id ? "" : layer.id)}>{soloId === layer.id ? "End solo" : "Solo"}</Button><Button aria-label={`${layer.enabled ? "Mute" : "Unmute"} ${LAYER_NAMES[layer.type]} ${layer.id}`} aria-pressed={!layer.enabled} onClick={() => { if (layer.type === "shader" && !layer.enabled) onShaderRetry(layer.id); toggleLayer(layer.id); }}>{layer.enabled ? "Mute" : "Unmute"}</Button></div>
            </div>
            <Accordion.Content><p className="hint">Layer id: {layer.id}. {simple ? "Adjust the main controls below." : "Adjust every setting and its sound response."}</p>
              {simple ? macros(layer) : <><Select label="Blend" description="Choose how this layer combines with the layers below." list={[{value:"normal",label:"Normal"},{value:"add",label:"Add light"}]} value={layer.blend} onValueChange={blend => setPreset(value => ({ ...value, layers: value.layers.map(l => l.id === layer.id ? { ...l, blend } as Layer : l) }))} />{descriptors.filter(p => p.group === layer.id && p.target.includes(".params.")).map(p => control(p, false))}{axes(layer)}
                {layer.type === "shader" && <ShaderEditor key={layer.id} layer={layer} diagnostic={shaderDiagnostics[layer.id]} apply={source => setPreset(value => ({ ...value, layers: value.layers.map(l => l.id === layer.id && l.type === "shader" ? { ...l, source } : l) }))} />}</>}
              <Button onClick={() => setPreset(value => removeGraphTargets({ ...value, layers: value.layers.filter(l => l.id !== layer.id), modulation: value.modulation.filter(m => !m.target.startsWith(`layers.${layer.id}.`)), locks: value.locks.filter(target => !target.startsWith(`layers.${layer.id}.`)) }, `layers.${layer.id}.`))}>Remove layer</Button>
            </Accordion.Content>
          </Accordion.Item>)}</Accordion>
        </div></Tabs.Panel>
        <Tabs.Panel value="Camera"><div className="panel-section"><p className="hint">Position and move the viewpoint around your scene.</p>{controls("camera")}</div></Tabs.Panel>
        <Tabs.Panel value="Colour"><div className="panel-section"><p className="hint">Change the colours shared by the scene and its trails.</p>{controls("colour")}<ColorPicker label="Trail tint" value={preset.feedback.tint} onChange={tint => setPreset(value => ({ ...value, feedback: { ...value.feedback, tint } }))} /><p className="hint">Choose the colour used by the feedback trail.</p></div></Tabs.Panel>
        <Tabs.Panel value="Effects"><div className="panel-section"><p className="hint">Add trails, glow and mirrored patterns.</p><Accordion type="multiple">
          <Accordion.Item value="feedback"><Accordion.Trigger>Trails · {preset.feedback.enabled ? "on" : "off"}</Accordion.Trigger><Accordion.Content><p className="hint">Blend earlier frames into the current picture.</p>
            <Button aria-pressed={preset.feedback.enabled} onClick={() => setPreset(value => ({ ...value, feedback: { ...value.feedback, enabled: !value.feedback.enabled } }))}>{preset.feedback.enabled ? "Turn off trails" : "Turn on trails"}</Button>
            {!simple && <Select label="Trail placement" description="Place trails behind or over the current picture." list={[{value:"under",label:"Behind"},{value:"over",label:"Over"}]} value={preset.feedback.blend} onValueChange={blend => setPreset(value => ({ ...value, feedback: { ...value.feedback, blend: blend as "under" | "over" } }))} />}{descriptors.filter(p => p.group === "feedback" && (!simple || ["feedback.decay", "feedback.zoom", "feedback.swirl"].includes(p.target))).map(p => control(p))}
          </Accordion.Content></Accordion.Item>
          {preset.post.map(effect => <Accordion.Item key={effect.type} value={effect.type}><Accordion.Trigger>{effect.type === "bloom" ? "Glow" : "Mirrors"} · {effect.enabled ? "on" : "off"}</Accordion.Trigger><Accordion.Content><p className="hint">{effect.type === "bloom" ? "Add a soft glow around bright areas." : "Repeat the picture in mirrored wedges."}</p><Button aria-pressed={effect.enabled} onClick={() => toggleEffect(effect.type)}>{effect.enabled ? "Turn off" : "Turn on"} {effect.type === "bloom" ? "glow" : "mirrors"}</Button>{controls(effect.type)}</Accordion.Content></Accordion.Item>)}
        </Accordion></div></Tabs.Panel>
        <Tabs.Panel value="Modulation"><div className="panel-section">{!simple && graph}<p className="hint">Choose a sound and response amount on any control. Advanced settings shape its range and smoothness.</p><Accordion type="multiple">{[...new Set(descriptors.map(p => p.group))].map(group => <Accordion.Item key={group} value={group}><Accordion.Trigger>{preset.layers.find(layer => layer.id === group) ? LAYER_NAMES[preset.layers.find(layer => layer.id === group)!.type] : group}</Accordion.Trigger><Accordion.Content>{controls(group)}</Accordion.Content></Accordion.Item>)}</Accordion></div></Tabs.Panel>
        <Tabs.Panel value="Presets" keepMounted><PresetsPanel preset={preset} player={player} surpriseMe={surpriseMe} surpriseNotice={surpriseNotice} surprisePulse={surprisePulse} deviceActions={presetDeviceActions} libraryRevision={libraryRevision} /></Tabs.Panel>
        <Tabs.Panel value="Performance"><PerformancePanel {...performance} /></Tabs.Panel>
        <Tabs.Panel value="Agent"><div className="panel-section" data-agent-target="agent">{agent}</div></Tabs.Panel>
      </Tabs.Panels></Tabs>
      <div className="drawer-bottom"><p>D-pad to move and adjust · A select · B close · LB/RB tabs · H hide</p></div>
    </Drawer.Body>
  </Drawer>;
}

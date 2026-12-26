import { useEffect, useState } from "react";
import { Accordion, Button, Select, Slider } from "@particle-academy/react-fancy";
import { TIERS, type GpuCheck, type QualityMode, type Tier } from "../visual/quality";
import { parameters } from "../visual/modulation";
import type { Preset } from "../visual/preset";
import { STARTERS } from "../presets/starters";
import { listSaved } from "../presets/store";
import { PADS, type Pad, type Performer } from "../perform/performer";
import type { Crossfader, CrossfadeChoice } from "../perform/useCrossfader";
import type { MidiController } from "../perform/useMidi";
import type { Outputs } from "../perform/useOutputs";

export interface PerformanceProps {
  mode: QualityMode; setMode: (mode: QualityMode) => void; tier: Tier; gpu: GpuCheck;
  safe: boolean; setSafe: (safe: boolean) => void; wake: string;
  fullscreen: boolean; toggleFullscreen: () => void; hideUI: () => void; install?: () => void;
  performer: Performer; fader: Crossfader; midi: MidiController; outputs: Outputs;
  tap: () => void; clearTap: () => void; bpm: number; preset: Preset;
}
export function PerformancePanel({ mode, setMode, tier, gpu, safe, setSafe, wake, fullscreen, toggleFullscreen, hideUI, install, performer, fader, midi, outputs, tap, clearTap, bpm, preset }: PerformanceProps) {
  const [confirmOff, setConfirmOff] = useState(false), [midiTarget, setMidiTarget] = useState("pad:flash");
  const [saved, setSaved] = useState<CrossfadeChoice[]>([]);
  useEffect(() => { let active = true; void listSaved().then(items => { if (active) setSaved(items.map(item => ({ id: item.id, preset: item.preset }))); }).catch(() => {}); return () => { active = false; }; }, []);
  const settings = TIERS[tier];
  const choices: CrossfadeChoice[] = [...STARTERS.map(p => ({ id: `starter:${p.name}`, preset: p })), ...saved];
  for (const entry of [fader.left, fader.right]) if (!choices.some(item => item.id === entry.id)) choices.push(entry);
  const optionList = choices.map(item => ({ value: item.id, label: item.preset.name }));
  const descriptors = parameters(preset);
  const midiOptions = [
    ...PADS.map(pad => ({ value: `pad:${pad}`, label: `Pad · ${pad}` })),
    { value: "action:tap", label: "Tap tempo" },
    { value: "slider:tempo", label: "Slider · tempo" }, { value: "slider:crossfader", label: "Slider · crossfader" },
    { value: "slider:beats", label: "Slider · crossfade beats" }, { value: "slider:bars", label: "Slider · playlist bars" },
    ...descriptors.flatMap(p => [
      { value: `slider:base:${p.target}`, label: `Slider · ${p.group} · ${p.label}` },
      ...["amount", "min", "max", "smooth"].map(field => ({ value: `slider:mod:${field}:${p.target}`, label: `Slider · ${p.group} · ${p.label} · ${field}` })),
    ]),
  ];
  function padButton(pad: Pad) {
    const label = pad === "cut" ? "Camera cut" : pad === "burst" ? "Effect burst" : pad.charAt(0).toUpperCase() + pad.slice(1);
    const active = pad === "strobe" ? performer.strobe : pad === "freeze" ? performer.freeze : pad === "hold" ? performer.hold : pad === "blackout" ? performer.blackout : undefined;
    if (pad === "hold") return <Button key={pad} className="performance-pad" aria-pressed={active}
      onPointerDown={event => { try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ } performer.act("hold", true); }}
      onPointerUp={() => performer.act("hold", false)} onPointerCancel={() => performer.act("hold", false)} onLostPointerCapture={() => performer.act("hold", false)}
      onClick={event => { if (event.detail === 0) performer.act("hold", !performer.hold); }}>{label}</Button>;
    return <Button key={pad} className="performance-pad" disabled={pad === "strobe" && safe} aria-pressed={active} onClick={() => performer.act(pad)}>{label}</Button>;
  }
  return <div className="panel-section">
    <section aria-labelledby="pads-heading"><h2 id="pads-heading">Performance pads</h2><div className="performance-pads">{PADS.slice(0, 5).map(padButton)}</div>
      <p className="hint" role="status">Performer flash cap: {safe || performer.guarded || preset.alwaysLimit || preset.feedback.warpField || preset.modulation.some(link => link.source === "expression") || preset.layers.some(layer => layer.type === "shader" && layer.enabled) ? "on" : "off until a performance action"}.</p>
      <p className="hint">All performer actions retain the final flash limit. After a performance action, the cap stays on until effects settle and safe mode is turned on and deliberately off again. Strobe runs at two cycles per second and is unavailable in safe mode.</p>
      <div className="performance-pads">{PADS.slice(5).map(padButton)}</div>
      <p className="hint">Hold is momentary by touch or LT; activate it again to release when using A or a keyboard. Freeze is a toggle.</p>
      <p className="hint">Gamepad: X flash · Y burst · L3 cut · R3 freeze · LT hold · RT strobe · Menu blackout · View tap tempo · left stick crossfader.</p>
      <p className="hint">Keyboard: 1–5 pads · Space hold · K blackout · T tap tempo (outside text fields).</p>
    </section>
    <section aria-labelledby="tempo-heading"><h2 id="tempo-heading">Tempo · {bpm} BPM</h2><div className="performance-actions"><Button onClick={tap}>Tap tempo</Button><Button onClick={clearTap}>Clear tempo override</Button></div><p className="hint">Tap at least twice. This overrides the current stand-in beat clock.</p></section>
    <section aria-labelledby="crossfade-heading"><h2 id="crossfade-heading">Preset crossfader</h2>
      <Select label="Preset A" list={optionList} value={fader.left.id} onValueChange={id => { const item = choices.find(choice => choice.id === id); if (item) fader.setLeft(item); }} />
      <Select label="Preset B" list={optionList} value={fader.right.id} onValueChange={id => { const item = choices.find(choice => choice.id === id); if (item) fader.setRight(item); }} />
      <Slider label="Crossfader A to B" min={0} max={1} step={0.01} value={fader.value} showValue onValueChange={fader.setValue} />
    </section>
    <Accordion type="multiple"><Accordion.Item value="midi"><Accordion.Trigger>MIDI learn</Accordion.Trigger><Accordion.Content>
      <p className="hint">Connect a MIDI device, choose any slider or pad, then move its knob or press its key. Mappings stay on this device; no MIDI is sent out.</p>
      <Button onClick={midi.connect}>Connect MIDI</Button>
      <Select label="MIDI learn target" list={midiOptions} value={midiTarget} onValueChange={setMidiTarget} />
      <div className="performance-actions"><Button onClick={() => midi.learn(midiTarget)}>Learn selected control</Button>{midi.learning && <Button onClick={() => midi.learn("")}>Cancel learn</Button>}</div>
      <p className="hint" role="status">{midi.learning ? `Waiting for MIDI input for ${midi.learning}.` : midi.status}</p>
      {midi.mappings.map(mapping => <div key={mapping.target} className="midi-map"><span>{mapping.target} · {mapping.kind} {mapping.number}, channel {mapping.channel + 1}</span><Button onClick={() => midi.remove(mapping.target)} aria-label={`Remove MIDI mapping ${mapping.target}`}>Remove</Button></div>)}
    </Accordion.Content></Accordion.Item>
    <Accordion.Item value="outputs"><Accordion.Trigger>Output and recording</Accordion.Trigger><Accordion.Content>
      <div className="performance-actions"><Button onClick={outputs.openOutput}>Open second-screen output</Button><Button onClick={outputs.screenshot}>Save PNG screenshot</Button>{outputs.recording ? <Button onClick={outputs.stop}>Stop and save recording</Button> : <Button onClick={outputs.start}>Record clip</Button>}</div>
      <p className="hint">Recording includes selected local-file audio when available. Clips stop at five minutes or 256 MB. The output window mirrors the visual only.</p>
      {outputs.status && <p className="hint" role="status">{outputs.status}</p>}
    </Accordion.Content></Accordion.Item></Accordion>
    <section aria-labelledby="quality-heading"><h2 id="quality-heading">Quality and safety</h2>
      <Select label="Quality preset" list={[{ value: "battery", label: "Battery saver" }, { value: "balanced", label: "Balanced" }, { value: "max", label: "Max" }]} value={mode} onValueChange={value => setMode(value as QualityMode)} />
      <p className="hint">The preset sets the maximum tier. Quality increases after sustained headroom and decreases after sustained slow frames.</p>
      <p className="hint" role="status">Quality tier {tier + 1} of 4 · {Math.round(settings.scale * 100)}% render scale · up to {settings.particles} particles · detail {settings.detail} · target {gpu.mobile && gpu.weak ? 30 : 60} fps. Quality adapts to sustained frame drops, including thermal throttling.</p>
      <p className="hint">Effects available at this tier: {settings.bloom ? "bloom" : "no bloom"}, {settings.kaleidoscope ? "kaleidoscope" : "no kaleidoscope"}. Your scene settings stay intact.</p>
      <p className="hint">GPU check: {gpu.webgl2 ? `WebGL 2 available (texture limit ${gpu.maxTexture})` : "WebGL 2 unavailable"}. Wake lock: {wake}.</p>
      <h3 id="safe-heading">Photosensitivity safe mode: {safe ? "on" : "off"}</h3>
      <p className="hint">Safe mode limits final-image brightness change to 0.12 per channel per second and keeps flashes below three per second. It starts on each time you open Reverie.</p>
      {safe ? <Button onClick={() => setConfirmOff(true)}>Turn off safe mode</Button> : <Button onClick={() => { setSafe(true); setConfirmOff(false); }}>Turn on safe mode</Button>}
      {safe && confirmOff && <div role="group" aria-label="Confirm turning off safe mode" className="safe-confirm"><p role="alert">Turning this off removes the general brightness and flash limit. Visuals may flash rapidly. Performer actions stay capped. Are you sure?</p><Button onClick={() => setConfirmOff(false)}>Keep safe mode on</Button><Button onClick={() => { setSafe(false); setConfirmOff(false); }}>Confirm turn off safe mode</Button></div>}
    </section>
    <div className="performance-actions"><Button onClick={toggleFullscreen}>{fullscreen ? "Exit fullscreen" : "Enter fullscreen"}</Button><Button onClick={hideUI}>Hide UI</Button>{install && <Button onClick={install}>Install Reverie</Button>}</div>
    {!install && <p className="hint">To install, use your browser's install or Add to Home Screen command when available.</p>}
    <p className="hint">Press U to hide or show the interface; tap the visual or press A to bring it back. Press F for fullscreen.</p>
  </div>;
}

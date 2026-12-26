import { useState } from "react";
import { Button, Select } from "@particle-academy/react-fancy";
import { TIERS, type GpuCheck, type QualityMode, type Tier } from "../visual/quality";
export function PerformancePanel({ mode, setMode, tier, gpu, safe, setSafe, wake, fullscreen, toggleFullscreen, hideUI, install }: {
  mode: QualityMode; setMode: (mode: QualityMode) => void; tier: Tier; gpu: GpuCheck;
  safe: boolean; setSafe: (safe: boolean) => void; wake: string;
  fullscreen: boolean; toggleFullscreen: () => void; hideUI: () => void; install?: () => void;
}) {
  const [confirmOff, setConfirmOff] = useState(false);
  const settings = TIERS[tier];
  return <div className="panel-section">
    <Select label="Quality preset" list={[{ value: "battery", label: "Battery saver" }, { value: "balanced", label: "Balanced" }, { value: "max", label: "Max" }]} value={mode} onValueChange={value => setMode(value as QualityMode)} />
    <p className="hint">The preset sets the maximum tier. Quality increases after sustained headroom and decreases after sustained slow frames.</p>
    <p className="hint" role="status">Quality tier {tier + 1} of 4 · {Math.round(settings.scale * 100)}% render scale · up to {settings.particles} particles · detail {settings.detail} · target {gpu.mobile && gpu.weak ? 30 : 60} fps. Quality adapts to sustained frame drops, including thermal throttling.</p>
    <p className="hint">Effects available at this tier: {settings.bloom ? "bloom" : "no bloom"}, {settings.kaleidoscope ? "kaleidoscope" : "no kaleidoscope"}. Your scene settings stay intact.</p>
    <p className="hint">GPU check: {gpu.webgl2 ? `WebGL 2 available (texture limit ${gpu.maxTexture})` : "WebGL 2 unavailable"}. Wake lock: {wake}.</p>
    <section aria-labelledby="safe-heading"><h2 id="safe-heading">Photosensitivity safe mode: {safe ? "on" : "off"}</h2>
      <p className="hint">Safe mode limits final-image brightness change to 0.12 per channel per second and keeps flashes below three per second. It starts on each time you open Reverie.</p>
      {safe ? <Button onClick={() => setConfirmOff(true)}>Turn off safe mode</Button> : <Button onClick={() => { setSafe(true); setConfirmOff(false); }}>Turn on safe mode</Button>}
      {safe && confirmOff && <div role="group" aria-label="Confirm turning off safe mode" className="safe-confirm">
        <p role="alert">Turning this off removes the final brightness and flash limit. Visuals may flash rapidly. Are you sure?</p>
        <Button onClick={() => setConfirmOff(false)}>Keep safe mode on</Button>
        <Button onClick={() => { setSafe(false); setConfirmOff(false); }}>Confirm turn off safe mode</Button>
      </div>}
    </section>
    <div className="performance-actions"><Button onClick={toggleFullscreen}>{fullscreen ? "Exit fullscreen" : "Enter fullscreen"}</Button><Button onClick={hideUI}>Hide UI</Button>{install && <Button onClick={install}>Install Reverie</Button>}</div>
    {!install && <p className="hint">To install, use your browser's install or Add to Home Screen command when available.</p>}
    <p className="hint">Press U to hide or show the interface; tap the visual or press A to bring it back. Press F for fullscreen.</p>
  </div>;
}

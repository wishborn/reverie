import { Component, useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Button, Select, Slider } from "@particle-academy/react-fancy";
import { ControlPanel, TABS } from "./panel/ControlPanel";
import { FakeSource } from "./audio/FakeSource";
import { FileSource } from "./audio/FileSource";
import { SilentSource } from "./audio/SilentSource";
import type { SignalSource } from "./audio/SignalSource";
import { Performer, PADS, type Pad } from "./perform/performer";
import { TapTempo } from "./perform/tapTempo";
import { useCrossfader } from "./perform/useCrossfader";
import { usePerformerGamepad } from "./perform/usePerformerGamepad";
import { useMidi } from "./perform/useMidi";
import { useOutputs } from "./perform/useOutputs";
import { defaultLink, parameters, setParameter } from "./visual/modulation";
import { useWakeLock } from "./useWakeLock";
import { checkGpu, QualityGovernor, type QualityMode } from "./visual/quality";
import { useGamepad } from "./useGamepad";
import { Orb } from "./visual/Orb";
import { decodePreset } from "./presets/share";
import { usePresetPlayer } from "./presets/usePresetPlayer";
import { FIRST_LIGHT, parsePreset } from "./visual/preset";

class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="stage-fallback" role="status">Your browser couldn't start the 3D stage. Audio controls are still available.</div> : this.props.children; }
}

export default function App() {
  const source = useRef<SignalSource>(null!);
  if (!source.current) source.current = new FakeSource();
  const input = useRef<HTMLInputElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const serial = useRef(0);
  const [open, setOpen] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [appMessage, setAppMessage] = useState("");
  const [installEvent, setInstallEvent] = useState<(Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null>(null);
  const [gpu] = useState(checkGpu);
  const [governor] = useState(() => new QualityGovernor(gpu.initial, gpu.mobile && gpu.weak));
  const [tier, setTier] = useState(governor.tier);
  const [qualityMode, setQualityMode] = useState<QualityMode>("balanced");
  const [safe, setSafeState] = useState(true);
  const [performer] = useState(() => new Performer());
  const [, setPerformerRevision] = useState(0);
  useEffect(() => performer.subscribe(() => setPerformerRevision(value => value + 1)), [performer]);
  const setSafe = useCallback((next: boolean) => { performer.setSafe(next); setSafeState(next); }, [performer]);
  const overrideTempo = useRef<number | null>(null), previousTempo = useRef(110), tapClock = useRef(new TapTempo());
  const wake = useWakeLock(gpu.webgl2);
  const changeOpen = useCallback((next: boolean) => { if (next) setUiHidden(false); setOpen(next); }, []);
  const changeMode = useCallback((mode: QualityMode) => { governor.setMode(mode); setQualityMode(mode); setTier(governor.tier); }, [governor]);
  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement && !document.documentElement.requestFullscreen) { setAppMessage("Fullscreen is unavailable in this browser or window."); return; }
    setAppMessage("");
    const action = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    void action.catch(() => setAppMessage("Fullscreen is unavailable in this browser or window."));
  }, []);
  useEffect(() => {
    const change = () => setFullscreen(!!document.fullscreenElement);
    const install = (event: Event) => { event.preventDefault(); setInstallEvent(() => event as typeof installEvent); };
    document.addEventListener("fullscreenchange", change); window.addEventListener("beforeinstallprompt", install);
    return () => { document.removeEventListener("fullscreenchange", change); window.removeEventListener("beforeinstallprompt", install); };
  }, []);
  const install = installEvent ? () => { void installEvent.prompt().then(() => installEvent.userChoice).then(() => setInstallEvent(null)).catch(() => setInstallEvent(null)); } : undefined;
  const [tab, setTab] = useState("Audio");
  const [kind, setKind] = useState<"fake" | "file">("fake");
  const [bpm, setBpm] = useState(110);
  const [fileName, setFileName] = useState("");
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState("");
  const [preset, setPreset] = useState(() => parsePreset(FIRST_LIGHT));
  const [shaderDiagnostics, setShaderDiagnostics] = useState<Record<string, string>>({});
  const [expressionErrors, setExpressionErrors] = useState<Record<string, boolean>>({});
  const onExpressionStatus = useCallback((target: string, failed: boolean) => setExpressionErrors(value => value[target] === failed ? value : { ...value, [target]: failed }), []);
  const onShaderDiagnostic = useCallback((id: string, message: string) => setShaderDiagnostics(value => value[id] === message ? value : { ...value, [id]: message }), []);
  const onShaderRetry = useCallback((id: string) => setShaderDiagnostics(value => value[id]?.startsWith("Disabled after") ? { ...value, [id]: "" } : value), []);
  const player = usePresetPlayer(source, `${kind}:${fileName}`, preset, setPreset);
  const onShaderDisable = useCallback((ids: string[]) => {
    player.stopTransition();
    setShaderDiagnostics(value => { const next = { ...value }; for (const id of ids) next[id] = "Disabled after sustained slow frames. Enable the layer to retry."; return next; });
    setPreset(value => ({ ...value, layers: value.layers.map(layer => ids.includes(layer.id) && layer.type === "shader" ? { ...layer, enabled: false } : layer) }));
  }, [player.stopTransition]);
  const fader = useCrossfader(player, performer);
  const outputs = useOutputs(source);
  useEffect(() => {
    const match = /^#preset=([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (match) decodePreset(match[1]).then(setPreset).catch(() => setAppMessage("This preset link is invalid or unsupported."));
  }, []);
  const [small, setSmall] = useState(() => window.matchMedia("(max-width: 640px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const change = () => setSmall(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  useEffect(() => () => { serial.current++; source.current.dispose(); }, []);
  const tempo = useCallback((value: number) => {
    const next = Math.max(40, Math.min(200, value));
    setBpm(next);
    if (source.current instanceof FakeSource) source.current.setBpm(next);
  }, []);
  const setPerformanceTempo = useCallback((next: number) => {
    performer.protect();
    if (overrideTempo.current === null) previousTempo.current = bpm;
    overrideTempo.current = next; tempo(next);
    if (source.current instanceof FileSource) source.current.setTempoOverride(next);
  }, [performer, bpm, tempo]);
  const tap = useCallback(() => { const value = tapClock.current.tap(window.performance.now()); if (value !== null) setPerformanceTempo(value); }, [setPerformanceTempo]);
  const clearTap = useCallback(() => {
    tapClock.current.reset();
    if (overrideTempo.current === null) return;
    overrideTempo.current = null; tempo(previousTempo.current);
    if (source.current instanceof FileSource) source.current.setTempoOverride(null);
  }, [tempo]);
  usePerformerGamepad(performer, tap, fader.setValue);
  useEffect(() => {
    const keys: Record<string, Pad> = { Digit1: "flash", Digit2: "strobe", Digit3: "cut", Digit4: "burst", Digit5: "freeze", KeyK: "blackout" };
    const down = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (event.code === "Space" && event.target instanceof HTMLButtonElement) return;
      if (event.code === "Space") { event.preventDefault(); performer.act("hold", true); }
      else if (event.code === "KeyT") tap(); else if (keys[event.code]) performer.act(keys[event.code]);
    };
    const up = (event: KeyboardEvent) => { if (event.code === "Space") performer.act("hold", false); };
    const blur = () => performer.act("hold", false);
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, [performer, tap]);
  const dispatchMidi = useCallback((target: string, amount: number, pressed: boolean) => {
    if (target === "action:tap") { if (pressed) tap(); return; }
    if (target.startsWith("pad:")) {
      const pad = target.slice(4) as Pad;
      if (PADS.includes(pad)) performer.act(pad, pressed);
      return;
    }
    performer.protect();
    if (target === "slider:tempo") { setPerformanceTempo(Math.round(40 + amount * 160)); return; }
    if (target === "slider:beats") { player.setBeats(Math.round(1 + amount * 31)); return; }
    if (target === "slider:bars") { player.setBars(Math.round(1 + amount * 31)); return; }
    if (target === "slider:crossfader") { fader.setValue(amount); return; }
    if (target.startsWith("slider:base:")) { const key = target.slice(12); setPreset(value => { const p = parameters(value).find(item => item.target === key); return p ? setParameter(value, key, p.min + amount * (p.max - p.min)) : value; }); return; }
    if (target.startsWith("slider:mod:")) {
      const [, , field, ...parts] = target.split(":"), key = parts.join(":");
      setPreset(value => {
        const p = parameters(value).find(item => item.target === key); if (!p) return value;
        const index = value.modulation.findIndex(item => item.target === key), link = index < 0 ? defaultLink(p) : value.modulation[index];
        const next = { ...link };
        if (field === "amount") next.amount = -1 + amount * 2;
        else if (field === "smooth") next.smooth = amount * 5;
        else if (field === "min") next.min = Math.min(next.max, p.min + amount * (p.max - p.min));
        else if (field === "max") next.max = Math.max(next.min, p.min + amount * (p.max - p.min));
        else return value;
        const modulation = value.modulation.slice(); if (index < 0) modulation.push(next); else modulation[index] = next;
        return { ...value, modulation };
      });
    }
  }, [performer, tap, setPerformanceTempo, player.setBeats, player.setBars, fader.setValue]);
  const midi = useMidi(dispatchMidi);
  const switchTab = useCallback((direction: number) => {
    setTab(current => TABS[(TABS.indexOf(current) + direction + TABS.length) % TABS.length]);
    requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-react-fancy-drawer] [role=tab][aria-selected=true]")?.focus());
  }, []);
  useGamepad(open, changeOpen, switchTab, launcher);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if (key === "h") { setUiHidden(false); setOpen(value => !value); }
      if (key === "u") { setOpen(false); setUiHidden(value => !value); }
      if (key === "f") toggleFullscreen();
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [toggleFullscreen]);
  function choose(next: "fake" | "file") {
    if (next === kind) return;
    serial.current++; source.current.dispose();
    source.current = next === "fake" ? new FakeSource(bpm) : new SilentSource();
    setKind(next); setPlaying(false); setFileName(""); setMessage("");
  }
  async function load(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const token = ++serial.current;
    try {
      const next = new FileSource(file);
      if (overrideTempo.current !== null) next.setTempoOverride(overrideTempo.current);
      source.current.dispose(); source.current = next;
      setFileName(file.name); setMessage(""); setPlaying(false);
      next.audio.addEventListener("ended", () => { if (serial.current === token) setPlaying(false); });
      await next.play();
      if (serial.current === token) setPlaying(true);
    } catch {
      if (serial.current === token) setMessage("Couldn't play that file. Try another audio file or press Play.");
    }
  }
  async function togglePlayback() {
    if (!(source.current instanceof FileSource)) return;
    const current = source.current, token = serial.current;
    if (playing) { current.pause(); setPlaying(false); return; }
    try { await current.play(); if (serial.current === token) { setPlaying(true); setMessage(""); } }
    catch { if (serial.current === token) setMessage("Playback couldn't start. Check the file and try again."); }
  }
  const hideUI = () => { setOpen(false); setUiHidden(true); };
  const performance = { mode: qualityMode, setMode: changeMode, tier, gpu, safe, setSafe, wake, fullscreen, toggleFullscreen, hideUI, install, performer, fader, midi, outputs, tap, clearTap, bpm, preset };
  return <main className="experience" onClick={event => { if (uiHidden && !(event.target as HTMLElement).closest("button")) setUiHidden(false); }}>
    {gpu.webgl2 ? <StageBoundary><Orb source={source} preset={preset} weights={player.weights} governor={governor} safe={safe} onTier={setTier} performer={performer} onShaderDiagnostic={onShaderDiagnostic} onShaderDisable={onShaderDisable} onExpressionStatus={onExpressionStatus} /></StageBoundary> : <div className="stage-fallback" role="status">WebGL 2 is unavailable. Update your browser or enable hardware acceleration to view the visuals; the controls remain available.</div>}
    <div className="ambient-ring" aria-hidden="true" />
    <header className="masthead" hidden={uiHidden}><div className="mark" aria-hidden="true">✳</div><div><div className="brand">REVERIE</div><div className="eyebrow">A SPACE FOR SOUND</div></div></header>
    <button ref={launcher} className="controls-trigger" hidden={open || uiHidden} onClick={() => setOpen(true)} aria-label="Open controls" aria-expanded={open}>☰ <span>Controls</span></button>
    <div className="caption" hidden={uiHidden} aria-hidden="true"><span className="caption-line" /> <div><span className="caption-title">{preset.name.toUpperCase()}</span><span className="caption-sub">{kind === "fake" ? `SYNTHETIC PULSE · ${bpm} BPM` : fileName || "SELECT AN AUDIO FILE"}</span></div></div>
    {appMessage && <div className="global-error" role="alert" hidden={uiHidden}>{appMessage} <button onClick={() => setAppMessage("")}>Dismiss</button></div>}
    <div className="sr-only" role="status" aria-live="polite">Preset: {preset.name}. Source: {kind === "fake" ? `synthetic pulse, ${bpm} beats per minute` : fileName || "file, none selected"}. Safe mode {safe ? "on" : "off"}.</div>
    <div className="safety-note" hidden={uiHidden}>{safe ? "SAFE MODE ON · LIMITED BRIGHTNESS" : preset.alwaysLimit || preset.feedback.warpField ? "PRESET FLASH LIMITER ON" : preset.layers.some(layer => layer.type === "shader" && layer.enabled) ? "SHADER FLASH LIMITER ON" : preset.modulation.some(link => link.source === "expression") ? "EXPRESSION FLASH LIMITER ON" : "SAFE MODE OFF"}</div>
    {uiHidden && <button className="show-ui" onClick={() => setUiHidden(false)}>Show UI</button>}
    <ControlPanel open={open} close={() => setOpen(false)} small={small} tab={tab} setTab={setTab} preset={preset} setPreset={setPreset} player={player} performance={performance} shaderDiagnostics={shaderDiagnostics} onShaderRetry={onShaderRetry} expressionErrors={expressionErrors} audio={<>
      <Select label="Sound source" list={[{value:"fake",label:"Fake"},{value:"file",label:"File"}]} value={kind} onValueChange={v => choose(v as "fake" | "file")} />
      {kind === "fake" ? <><Slider label="Tempo (BPM)" min={40} max={200} step={1} value={bpm} showValue onValueChange={tempo} /><p className="hint">A quiet rhythm, made for exploring.</p></> : <>
        <input ref={input} className="file-input" type="file" accept="audio/*" onChange={load} tabIndex={-1} aria-label="Choose an audio file" />
        <Button onClick={() => input.current?.click()}>Choose a file</Button><p className="hint filename">{fileName || "Your file stays on this device."}</p>
        {fileName && <Button onClick={togglePlayback}>{playing ? "Pause" : "Play"}</Button>}{message && <p role="alert" className="error">{message}</p>}
      </>}
    </>} />
  </main>;
}

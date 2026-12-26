import { Component, useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Button, Select, Slider } from "@particle-academy/react-fancy";
import { ControlPanel, TABS } from "./panel/ControlPanel";
import { FakeSource } from "./audio/FakeSource";
import { FileSource } from "./audio/FileSource";
import { SilentSource } from "./audio/SilentSource";
import type { SignalSource } from "./audio/SignalSource";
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
  const [safe, setSafe] = useState(true);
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
  const player = usePresetPlayer(source, `${kind}:${fileName}`, preset, setPreset);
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
  const performance = { mode: qualityMode, setMode: changeMode, tier, gpu, safe, setSafe, wake, fullscreen, toggleFullscreen, hideUI, install };
  return <main className="experience" onClick={event => { if (uiHidden && !(event.target as HTMLElement).closest("button")) setUiHidden(false); }}>
    {gpu.webgl2 ? <StageBoundary><Orb source={source} preset={preset} weights={player.weights} governor={governor} safe={safe} onTier={setTier} /></StageBoundary> : <div className="stage-fallback" role="status">WebGL 2 is unavailable. Update your browser or enable hardware acceleration to view the visuals; the controls remain available.</div>}
    <div className="ambient-ring" aria-hidden="true" />
    <header className="masthead" hidden={uiHidden}><div className="mark" aria-hidden="true">✳</div><div><div className="brand">REVERIE</div><div className="eyebrow">A SPACE FOR SOUND</div></div></header>
    <button ref={launcher} className="controls-trigger" hidden={open || uiHidden} onClick={() => setOpen(true)} aria-label="Open controls" aria-expanded={open}>☰ <span>Controls</span></button>
    <div className="caption" hidden={uiHidden} aria-hidden="true"><span className="caption-line" /> <div><span className="caption-title">{preset.name.toUpperCase()}</span><span className="caption-sub">{kind === "fake" ? `SYNTHETIC PULSE · ${bpm} BPM` : fileName || "SELECT AN AUDIO FILE"}</span></div></div>
    {appMessage && <div className="global-error" role="alert" hidden={uiHidden}>{appMessage} <button onClick={() => setAppMessage("")}>Dismiss</button></div>}
    <div className="sr-only" role="status" aria-live="polite">Preset: {preset.name}. Source: {kind === "fake" ? `synthetic pulse, ${bpm} beats per minute` : fileName || "file, none selected"}. Safe mode {safe ? "on" : "off"}.</div>
    <div className="safety-note" hidden={uiHidden}>{safe ? "SAFE MODE ON · LIMITED BRIGHTNESS" : "SAFE MODE OFF"}</div>
    {uiHidden && <button className="show-ui" onClick={() => setUiHidden(false)}>Show UI</button>}
    <ControlPanel open={open} close={() => setOpen(false)} small={small} tab={tab} setTab={setTab} preset={preset} setPreset={setPreset} player={player} performance={performance} audio={<>
      <Select label="Sound source" list={[{value:"fake",label:"Fake"},{value:"file",label:"File"}]} value={kind} onValueChange={v => choose(v as "fake" | "file")} />
      {kind === "fake" ? <><Slider label="Tempo (BPM)" min={40} max={200} step={1} value={bpm} showValue onValueChange={tempo} /><p className="hint">A quiet rhythm, made for exploring.</p></> : <>
        <input ref={input} className="file-input" type="file" accept="audio/*" onChange={load} tabIndex={-1} aria-label="Choose an audio file" />
        <Button onClick={() => input.current?.click()}>Choose a file</Button><p className="hint filename">{fileName || "Your file stays on this device."}</p>
        {fileName && <Button onClick={togglePlayback}>{playing ? "Pause" : "Play"}</Button>}{message && <p role="alert" className="error">{message}</p>}
      </>}
    </>} />
  </main>;
}

import { Component, useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Drawer } from "@particle-academy/react-fancy";
import { FakeSource } from "./audio/FakeSource";
import { FileSource } from "./audio/FileSource";
import { SilentSource } from "./audio/SilentSource";
import type { SignalSource } from "./audio/SignalSource";
import { useGamepad } from "./useGamepad";
import { Orb } from "./visual/Orb";
import { FIRST_LIGHT, parsePreset, type Layer, type PostEffect } from "./visual/preset";

class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="stage-fallback" role="status">Your browser couldn't start the 3D stage. Audio controls are still available.</div> : this.props.children; }
}

export default function App() {
  const source = useRef<SignalSource>(new FakeSource());
  const input = useRef<HTMLInputElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const serial = useRef(0);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"fake" | "file">("fake");
  const [bpm, setBpm] = useState(110);
  const [fileName, setFileName] = useState("");
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState("");
  const [preset, setPreset] = useState(() => parsePreset(FIRST_LIGHT));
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
  const changeTempo = useCallback((delta: number) => setBpm((value) => {
    const next = Math.max(40, Math.min(200, value + delta));
    if (source.current instanceof FakeSource) source.current.setBpm(next);
    return next;
  }), []);
  useGamepad(open, setOpen, changeTempo, launcher);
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
  function toggleLayer(id: string) {
    setPreset((value) => ({ ...value, layers: value.layers.map((layer) => layer.id === id ? { ...layer, enabled: !layer.enabled } as Layer : layer) }));
  }
  function toggleEffect(type: PostEffect["type"]) {
    setPreset((value) => ({ ...value, post: value.post.map((effect) => effect.type === type ? { ...effect, enabled: !effect.enabled } : effect) }));
  }
  return <main className="experience">
    <StageBoundary><Orb source={source} preset={preset} /></StageBoundary>
    <div className="ambient-ring" aria-hidden="true" />
    <header className="masthead"><div className="mark" aria-hidden="true">✳</div><div><div className="brand">REVERIE</div><div className="eyebrow">A SPACE FOR SOUND</div></div></header>
    <button ref={launcher} className="controls-trigger" onClick={() => setOpen(true)} aria-label="Open audio controls" aria-expanded={open}>☰ <span>Controls</span></button>
    <div className="caption"><span className="caption-line" /> <div><span className="caption-title">FIRST LIGHT</span><span className="caption-sub">{kind === "fake" ? `SYNTHETIC PULSE · ${bpm} BPM` : fileName || "SELECT AN AUDIO FILE"}</span></div></div>
    <div className="safety-note">GENTLE MOTION · NO FULL-SCREEN FLASHES</div>
    <Drawer open={open} onClose={() => setOpen(false)} side={small ? "bottom" : "end"} size="xl" className="control-drawer" aria-label="Audio controls">
      <Drawer.Body className="drawer-body">
        <div className="drawer-heading"><div><div className="section-kicker">REVERIE / 01</div><h1>Shape the moment.</h1><p>Choose a sound and let the light follow.</p></div><button data-pad-control className="close-button" onClick={() => setOpen(false)} aria-label="Close controls">×</button></div>
        <div className="control-group"><div className="control-label"><span>01</span> SOUND SOURCE</div><div className="source-grid" role="group" aria-label="Sound source">
          <button data-pad-control aria-pressed={kind === "fake"} className={`source-card ${kind === "fake" ? "active" : ""}`} onClick={() => choose("fake")}><span className="source-icon">◉</span><strong>Fake</strong><small>A rhythm to begin</small></button>
          <button data-pad-control aria-pressed={kind === "file"} className={`source-card ${kind === "file" ? "active" : ""}`} onClick={() => choose("file")}><span className="source-icon">♫</span><strong>File</strong><small>Play your own audio</small></button>
        </div></div>
        {kind === "fake" ? <div className="control-group"><div className="control-label"><span>02</span> TEMPO <output className="tempo-value" htmlFor="bpm">{bpm} <small>BPM</small></output></div><input data-pad-control data-tempo id="bpm" type="range" min="40" max="200" step="1" value={bpm} onChange={(event) => tempo(Number(event.currentTarget.value))} aria-label="Tempo in beats per minute" /><div className="range-labels"><span>40</span><span>200</span></div><p className="hint">A quiet rhythm, made for exploring.</p></div> : <div className="control-group"><div className="control-label"><span>02</span> YOUR AUDIO</div><input ref={input} className="file-input" type="file" accept="audio/*" onChange={load} tabIndex={-1} aria-label="Choose an audio file" /><button data-pad-control className="file-button" onClick={() => input.current?.click()}>Choose a file <span>↗</span></button><p className="hint filename">{fileName || "Your file stays on this device."}</p>{fileName && <button data-pad-control className="play-button" onClick={togglePlayback}>{playing ? "Pause" : "Play"}</button>}{message && <p role="alert" className="error">{message}</p>}</div>}
        <div className="control-group"><div className="control-label"><span>03</span> LAYERS</div><div className="effect-list" role="group" aria-label="Visual layers">
          {preset.layers.map((layer) => <button key={layer.id} data-pad-control className="effect-toggle" aria-pressed={layer.enabled} onClick={() => toggleLayer(layer.id)}><span>{layer.type === "geometry" ? "Geometry" : layer.type === "particles" ? "Particles" : "Spectrum ring"}</span><span className="effect-state">{layer.enabled ? "ON" : "OFF"}</span></button>)}
        </div></div>
        <div className="control-group"><div className="control-label"><span>04</span> EFFECTS</div><div className="effect-list" role="group" aria-label="Post effects">
          {preset.post.map((effect) => <button key={effect.type} data-pad-control className="effect-toggle" aria-pressed={effect.enabled} onClick={() => toggleEffect(effect.type)}><span>{effect.type === "bloom" ? "Bloom" : "Kaleidoscope"}</span><span className="effect-state">{effect.enabled ? "ON" : "OFF"}</span></button>)}
        </div></div>
        <div className="drawer-bottom"><span className="status-dot" /> {kind === "fake" ? "FAKE SOURCE ACTIVE" : playing ? "FILE PLAYING" : "FILE SOURCE"}<p>D-pad to move · A to select · B to close</p></div>
      </Drawer.Body>
    </Drawer>
  </main>;
}

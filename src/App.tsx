import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Button, Select, Slider, Switch } from "@particle-academy/react-fancy";
import { ControlPanel, TABS } from "./panel/ControlPanel";
import { LAYER_NAMES } from "./panel/layerControls";
import { FakeSource } from "./audio/FakeSource";
import { FileSource } from "./audio/FileSource";
import { FancySource } from "./audio/FancySource";
import { tabAudioError, tabAudioHint } from "./audio/tabAudio";
import { SharedAudio } from "./audio/SharedAudio";
import { SceneAudioModulator } from "./audio/SceneAudioModulator";
import { CaptureIndicator, useAudioAnalyser } from "@particle-academy/fancy-audio/react";
import workletUrl from "@particle-academy/fancy-audio/worklet?url";
import "@particle-academy/fancy-audio/styles.css";
import type { Signals, SignalSource } from "./audio/SignalSource";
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
import { parsePreset } from "./visual/preset";
import { compileShader } from "./visual/shader";
import { compose, STARTERS } from "./presets/starters";
import { initialScene, saveLastScene } from "./presets/lastScene";
import { blendPresets } from "./presets/blend";
import { captureThumbnail } from "./presets/thumbnail";
import { deleteSaved, listSaved, newSaved, putSaved, type SavedPreset } from "./presets/store";
import { snapshotChange, type Change, type ReverieAdapter, type SavedChoice } from "./agent/bridge";
import { useAgentSession } from "./agent/useAgentSession";
import { AgentSurface } from "./agent/AgentSurface";
import { AgentHighlight } from "./agent/AgentHighlight";
import type { PresetDeviceActions } from "./panel/PresetsPanel";
import type { JsonValue } from "@particle-academy/agent-integrations";

const GraphEditor = lazy(() => import("./panel/GraphEditor").then(module => ({ default: module.GraphEditor })));

class StageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="stage-fallback" role="status">Your browser couldn't start the 3D stage. Audio controls are still available.</div> : this.props.children; }
}

export default function App() {
  const [tempoRange, setTempoRange] = useState("wide");
  const tempoRangeValue = useRef(tempoRange); tempoRangeValue.current = tempoRange;
  const preferredRange: [number, number] = tempoRange === "slow" ? [60, 100] : tempoRange === "fast" ? [120, 180] : [60, 180];
  const audio = useAudioAnalyser({ source: null, options: { workletUrl, analysis: { preferredRange } } });
  const latestAudio = useRef(audio.input); latestAudio.current = audio.input;
  const [sharedAudio] = useState(() => new SharedAudio(audio.input));
  const [audioSharing, setAudioSharing] = useState(false);
  useEffect(() => sharedAudio.on("state", () => setAudioSharing(sharedAudio.enabled)), [sharedAudio]);
  useEffect(() => { sharedAudio.bind(audio.input); return () => sharedAudio.detach(); }, [audio.input, sharedAudio]);
  const source = useRef<SignalSource>(null!);
  if (!source.current) source.current = new FakeSource();
  const input = useRef<HTMLInputElement>(null);
  const experience = useRef<HTMLElement>(null);
  const presetDeviceActions = useRef<PresetDeviceActions | null>(null);
  const selectedFile = useRef<File | null>(null);
  const fileElement = useRef<HTMLAudioElement | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const surprise = useRef<HTMLButtonElement>(null);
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
  const [viewMode, setViewMode] = useState<"simple" | "advanced">("simple");
  const [soloId, setSoloId] = useState("");
  const [previewId, setPreviewId] = useState("");
  const signalView = useRef<Readonly<Signals> | null>(null);
  const changeSolo = useCallback((id: string) => { performer.protect(); setSoloId(id); }, [performer]);
  const changePreview = useCallback((id: string) => { if (id) performer.protect(); setPreviewId(id); }, [performer]);
  const [kind, setKind] = useState<"fake" | "file" | "microphone" | "tab" | "stream">("fake");
  const [streamUrl, setStreamUrl] = useState("");
  const streamUrlValue = useRef(streamUrl); streamUrlValue.current = streamUrl;
  const [bpm, setBpm] = useState(110);
  const sourceMode = useRef(kind), bpmValue = useRef(bpm);
  sourceMode.current = kind; bpmValue.current = bpm;
  const [fileName, setFileName] = useState("");
  const [sourceRevision, setSourceRevision] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState("");
  const [preset, setPreset] = useState(() => initialScene());
  const initialPreset = useRef(JSON.stringify(preset));
  const hasSceneChange = useRef(false);
  const lastScene = useRef(preset); lastScene.current = preset;
  useEffect(() => {
    if (!hasSceneChange.current && JSON.stringify(preset) === initialPreset.current) return;
    hasSceneChange.current = true;
    const timer = window.setTimeout(() => saveLastScene(preset), 750);
    return () => window.clearTimeout(timer);
  }, [preset]);
  useEffect(() => {
    const flush = () => { if (hasSceneChange.current || JSON.stringify(lastScene.current) !== initialPreset.current) saveLastScene(lastScene.current); };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);
  useEffect(() => { if (soloId && !preset.layers.some(layer => layer.id === soloId)) setSoloId(""); if (previewId && !preset.layers.some(layer => layer.id === previewId)) setPreviewId(""); }, [preset.layers, soloId, previewId]);
  useEffect(() => { if (!open) setPreviewId(""); }, [open]);
  const currentPreset = useRef(preset); currentPreset.current = preset;
  const [audioGraph] = useState(() => new SceneAudioModulator(() => latestAudio.current, () => currentPreset.current, graph => { performer.protect(); setPreset(value => ({ ...value, audioGraph: graph })); }));
  const [shaderDiagnostics, setShaderDiagnostics] = useState<Record<string, string>>({});
  const [expressionErrors, setExpressionErrors] = useState<Record<string, boolean>>({});
  const onExpressionStatus = useCallback((target: string, failed: boolean) => setExpressionErrors(value => value[target] === failed ? value : { ...value, [target]: failed }), []);
  const onShaderDiagnostic = useCallback((id: string, message: string) => setShaderDiagnostics(value => value[id] === message ? value : { ...value, [id]: message }), []);
  const onShaderRetry = useCallback((id: string) => setShaderDiagnostics(value => value[id]?.startsWith("Disabled after") ? { ...value, [id]: "" } : value), []);
  const player = usePresetPlayer(source, `${kind}:${fileName}:${sourceRevision}`, preset, setPreset);
  const [surpriseNotice, setSurpriseNotice] = useState("");
  const [surprisePulse, setSurprisePulse] = useState(0);
  const surpriseTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(surpriseTimer.current), []);
  function surpriseMe() {
    const next = compose(currentPreset.current);
    next.name = `Surprise · ${next.layers.map(layer => LAYER_NAMES[layer.type]).join(" + ") || "Quiet"}`.slice(0, 100);
    performer.protect(); setSurprisePulse(value => value + 1); setSurpriseNotice(`New look: ${next.name}`);
    window.clearTimeout(surpriseTimer.current); surpriseTimer.current = window.setTimeout(() => setSurpriseNotice(""), 3500);
    void player.load(next);
  }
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
  useEffect(() => () => { serial.current++; latestAudio.current.stop(); source.current.dispose(); }, []);
  const tempo = useCallback((value: number) => {
    const next = Math.max(40, Math.min(200, value));
    bpmValue.current = next;
    setBpm(next);
    if (source.current instanceof FakeSource) source.current.setBpm(next);
    if (source.current instanceof FancySource) source.current.setBpm(next);
  }, []);
  const setPerformanceTempo = useCallback((next: number) => {
    performer.protect();
    if (overrideTempo.current === null) previousTempo.current = bpmValue.current;
    overrideTempo.current = next; tempo(next);
    if (source.current instanceof FancySource) source.current.setTempoOverride(next);
  }, [performer, tempo]);
  const tap = useCallback(() => { const value = tapClock.current.tap(window.performance.now()); if (value !== null) setPerformanceTempo(value); }, [setPerformanceTempo]);
  const clearTap = useCallback(() => {
    tapClock.current.reset();
    if (overrideTempo.current === null) return;
    overrideTempo.current = null; tempo(previousTempo.current);
    if (source.current instanceof FancySource) source.current.setTempoOverride(null);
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
  const toggleSharingFromGamepad = useCallback(() => { sharedAudio.setSharing(!sharedAudio.enabled, true); }, [sharedAudio]);
  useGamepad(open, changeOpen, switchTab, launcher, surprise, toggleSharingFromGamepad);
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
  function choose(next: typeof kind) {
    if (next === sourceMode.current) return;
    audio.input.stop();
    serial.current++; source.current.dispose();
    const nextSource = next === "fake" ? new FakeSource(bpmValue.current) : next === "file" && selectedFile.current ? new FileSource(selectedFile.current, audio.input, fileElement.current ??= new Audio()) : new FancySource(audio.input);
    if (nextSource instanceof FancySource) { nextSource.setBpm(bpmValue.current); if (overrideTempo.current !== null) nextSource.setTempoOverride(overrideTempo.current); }
    if (nextSource instanceof FileSource) nextSource.onEnded(() => { if (source.current === nextSource) { sharedAudio.setSharing(false, true); setPlaying(false); } });
    source.current = nextSource; setSourceRevision(value => value + 1);
    sourceMode.current = next; setKind(next); setPlaying(false); setFileName(next === "file" ? selectedFile.current?.name ?? "" : ""); setMessage("");
  }
  async function load(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const token = ++serial.current;
    try {
      audio.input.stop();
      source.current.dispose();
      const next = new FileSource(file, audio.input, fileElement.current ??= new Audio());
      selectedFile.current = file;
      if (overrideTempo.current !== null) next.setTempoOverride(overrideTempo.current);
      source.current = next; setSourceRevision(value => value + 1);
      setFileName(file.name); setMessage(""); setPlaying(false);
      next.onEnded(() => { if (source.current === next) { sharedAudio.setSharing(false, true); setPlaying(false); } });
      await next.play();
      if (serial.current === token) setPlaying(true);
    } catch {
      if (serial.current === token) setMessage("Couldn't play that file. Try another audio file or press Play.");
    }
  }
  async function togglePlayback() {
    if (!(source.current instanceof FileSource)) return;
    const current = source.current, token = serial.current;
    if (playing) { sharedAudio.setSharing(false, true); current.pause(); setPlaying(false); return; }
    try { await current.play(); if (serial.current === token) { setPlaying(true); setMessage(""); } }
    catch { if (serial.current === token) setMessage("Playback couldn't start. Check the file and try again."); }
  }
  function startLive() {
    setMessage("");
    if (kind === "microphone" || kind === "tab") void audio.input.start({ kind });
    else if (kind === "stream") {
      try {
        const url = new URL(streamUrlValue.current);
        if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
        void audio.input.start({ kind: "stream", url: url.href });
      } catch { setMessage("Enter a valid http or https audio stream URL."); }
    }
  }
  function changeTempoRange(value: string) {
    if (value === tempoRangeValue.current) return;
    choose("fake"); tempoRangeValue.current = value; setTempoRange(value); setMessage("Tempo range changed. Select your audio source to start again.");
  }
  const [libraryRevision, setLibraryRevision] = useState(0);
  const controls = useRef({ preset, kind, bpm, fileName, playing, streamUrl, tempoRange, qualityMode, open, tab, viewMode, soloId, uiHidden, playlist: player.playlist, playlistPlaying: player.playing, playlistBeats: player.beats, playlistBars: player.bars, playlistRandom: player.random, left: fader.left, right: fader.right, crossfader: fader.value, midiLearning: midi.learning, midiMappings: midi.mappings });
  controls.current = { preset, kind, bpm, fileName, playing, streamUrl, tempoRange, qualityMode, open, tab, viewMode, soloId, uiHidden, playlist: player.playlist, playlistPlaying: player.playing, playlistBeats: player.beats, playlistBars: player.bars, playlistRandom: player.random, left: fader.left, right: fader.right, crossfader: fader.value, midiLearning: midi.learning, midiMappings: midi.mappings };
  const refreshLibrary = () => setLibraryRevision(value => value + 1);
  const applyScene = (next: typeof preset) => {
    const valid = parsePreset(next); performer.protect(); player.cancelTransition(); controls.current.preset = valid; setPreset(valid);
  };
  const libraryChoices = async (): Promise<SavedChoice[]> => [
    ...STARTERS.map(p => ({ id: `starter:${p.name}`, preset: parsePreset(p) })),
    ...(await listSaved()).map(entry => ({ id: entry.id, preset: entry.preset, favourite: entry.favourite })),
  ];
  const savedChange = (before: SavedPreset | null, after: SavedPreset | null, alive?: () => boolean): Change => {
    const id = (after ?? before)!.id;
    const swap = async (expected: SavedPreset | null, replacement: SavedPreset | null) => {
      const current = (await listSaved()).find(item => item.id === id) ?? null;
      if (alive && !alive()) throw new Error("Session ended");
      if (JSON.stringify(current) !== JSON.stringify(expected)) throw new Error("Preset was changed by the person");
      if (replacement) await putSaved(replacement); else await deleteSaved(id);
      refreshLibrary();
    };
    return { undo: () => swap(after, before), redo: () => swap(before, after) };
  };
  const saveLibrary = async (name: string, alive?: () => boolean): Promise<Change> => {
    const scene = parsePreset({ ...controls.current.preset, name: name.trim() });
    const thumbnail = await captureThumbnail(); if (!thumbnail) throw new Error("Could not capture the preset thumbnail");
    if (alive && !alive()) throw new Error("Session ended");
    const entry = newSaved(scene, thumbnail), change = savedChange(null, entry, alive); await putSaved(entry);
    if (alive && !alive()) { const rollback = savedChange(null, entry); await rollback.undo(); throw new Error("Session ended"); }
    refreshLibrary(); return change;
  };
  const manageLibrary = async (action: string, id: string, name?: string, tags?: string[], favourite?: boolean, alive?: () => boolean): Promise<Change> => {
    const saved = await listSaved(), original = saved.find(entry => entry.id === id) ?? null;
    let before = original, after: SavedPreset | null;
    if (action === "duplicate") {
      const sourcePreset = original?.preset ?? STARTERS.find(p => `starter:${p.name}` === id); if (!sourcePreset) throw new Error("Unknown preset");
      const scene = parsePreset({ ...sourcePreset, name: name?.trim() || `${sourcePreset.name.slice(0, 90)} copy`, tags: tags ?? sourcePreset.tags });
      after = newSaved(scene, original?.thumbnail ?? ""); before = null;
    } else {
      if (!original) throw new Error("Only saved presets can be changed");
      if (action === "delete") after = null;
      else if (action === "rename") after = { ...original, preset: parsePreset({ ...original.preset, name: name?.trim() ?? original.preset.name, tags: tags ?? original.preset.tags }), updated: Date.now() };
      else if (action === "favourite") after = { ...original, favourite: favourite!, updated: Date.now() };
      else throw new Error("Unknown library action");
    }
    if (alive && !alive()) throw new Error("Session ended");
    const change = savedChange(before, after, alive);
    if (after) await putSaved(after); else await deleteSaved(id);
    if (alive && !alive()) { const rollback = savedChange(before, after); await rollback.undo(); throw new Error("Session ended"); }
    refreshLibrary(); return change;
  };
  const midiTargets = () => new Set(["", "action:tap", ...PADS.map(pad => `pad:${pad}`), "slider:tempo", "slider:crossfader", "slider:beats", "slider:bars", ...parameters(controls.current.preset).flatMap(p => [`slider:base:${p.target}`, ...["amount", "min", "max", "smooth"].map(field => `slider:mod:${field}:${p.target}`)])]);
  function writeControl(control: string, value: JsonValue) {
    performer.protect(); const c = controls.current;
    switch (control) {
      case "bpm": setPerformanceTempo(value as number); c.bpm = bpmValue.current; break;
      case "source": if (value !== sourceMode.current) { choose(value as typeof kind); c.kind = sourceMode.current; c.playing = false; c.fileName = c.kind === "file" ? selectedFile.current?.name ?? "" : ""; } break;
      case "streamUrl": c.streamUrl = value as string; streamUrlValue.current = c.streamUrl; setStreamUrl(c.streamUrl); break;
      case "tempoRange": changeTempoRange(value as string); c.tempoRange = value as string; c.kind = sourceMode.current; c.playing = false; break;
      case "playback": {
        if (!(source.current instanceof FileSource)) throw new Error("No file is selected");
        const current = source.current, play = value as boolean; c.playing = play; setPlaying(play);
        if (play) void current.play().catch(() => { if (source.current === current) { controls.current.playing = false; setPlaying(false); setMessage("Playback couldn't start. Check the file and try again."); } });
        else { sharedAudio.setSharing(false, true); current.pause(); }
        break;
      }
      case "quality": c.qualityMode = value as QualityMode; changeMode(c.qualityMode); break;
      case "crossfader": {
        c.crossfader = value as number; fader.setValue(c.crossfader);
        c.preset = blendPresets(c.left.preset, c.right.preset, c.crossfader).preset; break;
      }
      case "playlistBeats": c.playlistBeats = value as number; player.setBeats(c.playlistBeats); break;
      case "playlistBars": c.playlistBars = value as number; player.setBars(c.playlistBars); break;
      case "playlistRandom": c.playlistRandom = value as boolean; player.setRandom(c.playlistRandom); break;
      case "playlistPlaying": c.playlistPlaying = value as boolean; player.setPlaying(c.playlistPlaying); break;
      case "panelOpen": c.open = value as boolean; if (c.open) c.uiHidden = false; changeOpen(c.open); break;
      case "panelTab": c.tab = value as string; setTab(c.tab); break;
      case "viewMode": c.viewMode = value as "simple" | "advanced"; setViewMode(c.viewMode); break;
      case "soloLayer": if (value && !c.preset.layers.some(layer => layer.id === value)) throw new Error("Unknown layer"); c.soloId = value as string; changeSolo(c.soloId); break;
      case "uiHidden": c.uiHidden = value as boolean; setUiHidden(c.uiHidden); if (c.uiHidden) { c.open = false; setOpen(false); } break;
      case "midiLearn": if (!midiTargets().has(value as string)) throw new Error("Unknown MIDI target"); c.midiLearning = value as string; midi.learn(c.midiLearning); break;
      default: throw new Error("Unknown or protected control");
    }
  }
  function changeAgentControl(control: string, value: JsonValue): Change {
    const c = controls.current;
    if (control === "bpm") {
      const read = () => ({ bpm: bpmValue.current, override: overrideTempo.current, previous: previousTempo.current });
      const before = read(); writeControl(control, value); const after = read();
      return snapshotChange(before, after, read, next => { performer.protect(); overrideTempo.current = next.override; previousTempo.current = next.previous; tempo(next.bpm); controls.current.bpm = next.bpm; if (source.current instanceof FancySource) source.current.setTempoOverride(next.override); });
    }
    if (control === "midiRemove") {
      const target = value as string, before = structuredClone(c.midiMappings);
      if (!before.some(mapping => mapping.target === target)) throw new Error("Unknown MIDI mapping");
      const after = before.filter(mapping => mapping.target !== target);
      const write = (next: typeof before) => { performer.protect(); controls.current.midiMappings = next; midi.replaceMappings(next); };
      write(after); return snapshotChange(before, after, () => controls.current.midiMappings, write);
    }
    if (control === "crossfader") {
      const read = () => ({ value: controls.current.crossfader, scene: controls.current.preset });
      const before = structuredClone(read()); writeControl(control, value); const after = structuredClone(read());
      return snapshotChange(before, after, read, next => { writeControl(control, next.value); controls.current.preset = parsePreset(next.scene); setPreset(controls.current.preset); });
    }
    if (control === "source") {
      const read = () => ({ source: controls.current.kind, playing: controls.current.playing, position: source.current instanceof FileSource ? source.current.audio.currentTime : 0 });
      const before = read(); writeControl(control, value); const after = read();
      return snapshotChange(before, after, read, next => { if (next.playing) throw new Error("Resuming audio needs the person's gesture; select the source and press Play"); writeControl("source", next.source); if (source.current instanceof FileSource) { try { source.current.audio.currentTime = next.position; } catch { /* The browser may wait for media metadata. */ } } });
    }
    if (control === "playback") {
      const read = () => controls.current.playing;
      const before = read(); writeControl(control, value); const after = read();
      return snapshotChange(before, after, read, next => { if (next) throw new Error("Resuming audio needs the person's gesture; press Play"); writeControl(control, false); });
    }
    if (control === "uiHidden" || control === "panelOpen") {
      const read = () => ({ hidden: controls.current.uiHidden, open: controls.current.open });
      const before = read(); writeControl(control, value); const after = read();
      return snapshotChange(before, after, read, next => { performer.protect(); controls.current.uiHidden = next.hidden; controls.current.open = next.open; setUiHidden(next.hidden); setOpen(next.open); });
    }
    const key: Record<string, keyof typeof c> = { bpm: "bpm", playback: "playing", streamUrl: "streamUrl", tempoRange: "tempoRange", quality: "qualityMode", playlistBeats: "playlistBeats", playlistBars: "playlistBars", playlistRandom: "playlistRandom", playlistPlaying: "playlistPlaying", panelOpen: "open", panelTab: "tab", viewMode: "viewMode", soloLayer: "soloId", uiHidden: "uiHidden", midiLearn: "midiLearning" };
    const field = key[control]; if (!field) throw new Error("Unknown or protected control");
    const read = () => controls.current[field] as JsonValue;
    const before = read(); writeControl(control, value); const after = read();
    return snapshotChange(before, after, read, next => writeControl(control, next));
  }
  function performAgentAction(action: string, pressed: boolean): Change {
    if (![...PADS, "tap", "clear_tempo"].includes(action as Pad)) throw new Error("Unknown performer action");
    if (action === "strobe" && performer.safe) throw new Error("Strobe is unavailable in safe mode");
    const read = () => ({ performer: performer.snapshot(), bpm: bpmValue.current, override: overrideTempo.current, previous: previousTempo.current, tap: tapClock.current.snapshot() });
    const before = read();
    if (action === "tap") { if (pressed) tap(); }
    else if (action === "clear_tempo") { if (pressed) clearTap(); }
    else performer.act(action as Pad, pressed);
    controls.current.bpm = bpmValue.current; const after = read();
    return snapshotChange(before, after, read, next => { tapClock.current.restore(next.tap); overrideTempo.current = next.override; previousTempo.current = next.previous; tempo(next.bpm); controls.current.bpm = next.bpm; if (source.current instanceof FancySource) source.current.setTempoOverride(next.override); performer.restore(next.performer); });
  }
  const agentAdapter: Omit<ReverieAdapter, "stage"> = {
    getScene: () => parsePreset(controls.current.preset), setScene: applyScene, validateShader: compileShader,
    getState: () => ({ audio: { source: controls.current.kind, name: controls.current.kind === "file" ? controls.current.fileName : controls.current.kind, bpm: controls.current.bpm, tempoRange: controls.current.tempoRange, playing: controls.current.playing }, quality: controls.current.qualityMode, safe: performer.safe, crossfader: { value: controls.current.crossfader, left: controls.current.left.id, right: controls.current.right.id }, playlist: { ids: controls.current.playlist.map(item => item.id), playing: controls.current.playlistPlaying, beats: controls.current.playlistBeats, bars: controls.current.playlistBars, random: controls.current.playlistRandom }, ui: { panelOpen: controls.current.open, tab: controls.current.tab, viewMode: controls.current.viewMode, soloLayer: controls.current.soloId, hidden: controls.current.uiHidden }, pads: { strobe: performer.strobe, freeze: performer.freeze, hold: performer.hold, blackout: performer.blackout }, midi: { learning: controls.current.midiLearning, targets: controls.current.midiMappings.map(item => item.target) }, recording: outputs.recording }),
    changeControl: changeAgentControl, perform: performAgentAction, listPresets: libraryChoices, savePreset: saveLibrary, managePreset: manageLibrary,
    setPlaylist: async (ids, play, alive) => {
      const choices = await libraryChoices(), entries = ids.map(id => { const item = choices.find(choice => choice.id === id); if (!item) throw new Error("Preset no longer exists"); return { id: item.id, preset: item.preset }; });
      if (alive && !alive()) throw new Error("Session ended");
      const read = () => ({ entries: controls.current.playlist, playing: controls.current.playlistPlaying });
      const before = structuredClone(read()), after = { entries, playing: play };
      const write = (next: typeof after) => { performer.protect(); controls.current.playlist = next.entries; controls.current.playlistPlaying = next.playing; player.replacePlaylist(next.entries, next.playing); };
      write(after); return snapshotChange(before, after, read, write);
    },
    setFaderPreset: (side, choice) => {
      const read = () => ({ choice: side === "left" ? controls.current.left : controls.current.right, scene: controls.current.preset });
      const before = structuredClone(read()); performer.protect();
      if (side === "left") { controls.current.left = choice; fader.setLeft(choice); } else { controls.current.right = choice; fader.setRight(choice); }
      controls.current.preset = blendPresets(controls.current.left.preset, controls.current.right.preset, controls.current.crossfader).preset;
      const after = structuredClone(read());
      return snapshotChange(before, after, read, next => { performer.protect(); if (side === "left") { controls.current.left = next.choice; fader.setLeft(next.choice); } else { controls.current.right = next.choice; fader.setRight(next.choice); } controls.current.preset = parsePreset(next.scene); setPreset(controls.current.preset); });
    },
    deviceAction: action => {
      performer.protect();
      if (action === "choose_file") { choose("file"); setTab("Audio"); changeOpen(true); input.current?.click(); }
      else if (action === "start_audio") { if (sourceMode.current === "fake") throw new Error("Choose an audio source first"); if (sourceMode.current === "file") { if (!(source.current instanceof FileSource)) throw new Error("Choose a file first"); if (!controls.current.playing) void togglePlayback(); } else startLive(); }
      else if (action === "stop_audio") { if (source.current instanceof FileSource) { sharedAudio.setSharing(false, true); source.current.pause(); setPlaying(false); } else audio.input.stop(); }
      else if (action === "import_preset") { setTab("Presets"); presetDeviceActions.current?.importPreset(); }
      else if (action === "import_milk") { setTab("Presets"); presetDeviceActions.current?.importMilk(); }
      else if (action === "export_preset") { setTab("Presets"); presetDeviceActions.current?.exportPreset(); }
      else if (action === "share_preset") { setTab("Presets"); presetDeviceActions.current?.sharePreset(); }
      else if (action === "fullscreen") toggleFullscreen();
      else if (action === "output") outputs.openOutput();
      else if (action === "screenshot") outputs.screenshot();
      else if (action === "start_recording") outputs.start();
      else if (action === "stop_recording") outputs.stop();
      else if (action === "connect_midi") void midi.connect();
      else if (action === "install" && install) install();
      else throw new Error("This browser action is unavailable");
    },
  };
  const agent = useAgentSession(agentAdapter, { input: sharedAudio, modulator: audioGraph });
  const reviewProposal = () => { setUiHidden(false); if (agent.audioPending) { setViewMode("advanced"); setTab("Modulation"); } else setTab("Agent"); setOpen(true); };
  const hideUI = () => { setOpen(false); setUiHidden(true); };
  const performance = { mode: qualityMode, setMode: changeMode, tier, gpu, safe, setSafe, wake, fullscreen, toggleFullscreen, hideUI, install, performer, fader, midi, outputs, tap, clearTap, bpm, preset };
  const captureControls = (audio.state.capturing || audio.state.status === "requesting" || audio.state.status === "needs-gesture" || audio.state.status === "running") && <>
    {(audio.state.capturing || audio.state.status === "requesting" || audio.state.status === "needs-gesture" || (audio.state.status === "running" && audio.state.sharing !== "not-live")) && <CaptureIndicator state={audio.state} onStop={() => audio.input.stop()} onResume={audio.resume} onSharingChange={() => sharedAudio.setSharing(false, true)} />}
    {audio.state.status === "running" && <Switch label="Let my agent hear" data-audio-sharing-switch checked={audioSharing} onClick={event => { if ((event.target as HTMLElement).closest('button[role="switch"]')) sharedAudio.setSharing(!sharedAudio.enabled, event.nativeEvent.isTrusted); }} />}
    {audio.state.status === "running" && !audioSharing && <p>Press A, click, tap, or use Enter or Space. Some browsers may require a click or tap for live capture.</p>}
    {audioSharing && <p>Audio measurements are available to your connected agent.</p>}
  </>;
  return <main ref={experience} className="experience" onClick={event => { if (uiHidden && !(event.target as HTMLElement).closest("button")) setUiHidden(false); }}>
    {gpu.webgl2 ? <StageBoundary><Orb source={source} signalView={signalView} preset={preset} weights={player.weights} governor={governor} safe={safe || kind !== "fake"} soloId={soloId} previewId={previewId} onTier={setTier} performer={performer} audioGraph={audioGraph} onShaderDiagnostic={onShaderDiagnostic} onShaderDisable={onShaderDisable} onExpressionStatus={onExpressionStatus} /></StageBoundary> : <div className="stage-fallback" role="status">WebGL 2 is unavailable. Update your browser or enable hardware acceleration to view the visuals; the controls remain available.</div>}
    <div className="ambient-ring" aria-hidden="true" />
    {!open && captureControls && <div className="capture-indicator">{captureControls}</div>}
    <AgentHighlight event={agent.latest} container={experience} />
    <input ref={input} className="file-input" type="file" accept="audio/*" onChange={load} tabIndex={-1} aria-label="Choose an audio file" />
    <header className="masthead" hidden={uiHidden}><div className="mark" aria-hidden="true">✳</div><div><div className="brand">REVERIE</div><div className="eyebrow">A SPACE FOR SOUND</div></div></header>
    <button ref={launcher} className="controls-trigger" hidden={open || uiHidden} onClick={() => setOpen(true)} aria-label="Open controls" aria-expanded={open}>☰ <span>Controls</span></button>
    <button ref={surprise} className="surprise-trigger" hidden={open || uiHidden} onClick={surpriseMe}><span key={surprisePulse} className={surprisePulse ? "surprise-icon is-spinning" : "surprise-icon"} aria-hidden="true">✧</span> <span>Surprise me</span></button>
    {surpriseNotice && !open && <div key={surprisePulse} className="surprise-notice" hidden={uiHidden} role="status">{surpriseNotice}</div>}
    <div className="caption" hidden={uiHidden} aria-hidden="true"><span className="caption-line" /> <div><span className="caption-title">{preset.name.toUpperCase()}</span><span className="caption-sub">{kind === "fake" ? `SYNTHETIC PULSE · ${bpm} BPM` : kind === "file" ? fileName || "SELECT AN AUDIO FILE" : kind === "microphone" ? "MICROPHONE" : kind === "tab" ? "TAB AUDIO" : "STREAM"}</span></div></div>
    {appMessage && <div className="global-error" role="alert" hidden={uiHidden}>{appMessage} <button onClick={() => setAppMessage("")}>Dismiss</button></div>}
    {(agent.pending || agent.audioPending) && !open && <div className="agent-proposal-notice" role="status">Your agent has a proposal. <Button onClick={reviewProposal}>Review proposal</Button></div>}
    <div className="sr-only" role="status" aria-live="polite">Preset: {preset.name}. Source: {kind === "fake" ? `synthetic pulse, ${bpm} beats per minute` : kind === "file" ? fileName || "file, none selected" : kind}. Safe mode {safe ? "on" : "off"}.</div>
    <div className="safety-note" hidden={uiHidden}>{safe ? "SAFE MODE ON · LIMITED BRIGHTNESS" : kind !== "fake" ? "AUDIO FLASH LIMITER ON" : preset.alwaysLimit || preset.feedback.warpField ? "PRESET FLASH LIMITER ON" : preset.layers.some(layer => layer.type === "shader" && layer.enabled) ? "SHADER FLASH LIMITER ON" : preset.modulation.some(link => link.source === "expression") ? "EXPRESSION FLASH LIMITER ON" : "SAFE MODE OFF"}</div>
    {uiHidden && <button className="show-ui" onClick={() => setUiHidden(false)}>Show UI</button>}
    <ControlPanel open={open} close={() => setOpen(false)} small={small} tab={tab} setTab={setTab} preset={preset} setPreset={setPreset} viewMode={viewMode} setViewMode={setViewMode} soloId={soloId} setSoloId={changeSolo} setPreviewId={changePreview} signalView={signalView} capture={open && (captureControls || ((agent.pending || agent.audioPending) && tab !== "Agent" && !(agent.audioPending && tab === "Modulation" && viewMode === "advanced"))) ? <>{captureControls}{(agent.pending || agent.audioPending) && tab !== "Agent" && !(agent.audioPending && tab === "Modulation" && viewMode === "advanced") && <div role="status">Your agent has a proposal. <Button onClick={reviewProposal}>Review proposal</Button></div>}</> : null} player={player} surpriseMe={surpriseMe} surpriseNotice={surpriseNotice} surprisePulse={surprisePulse} performance={performance} shaderDiagnostics={shaderDiagnostics} onShaderRetry={onShaderRetry} expressionErrors={expressionErrors} agent={<AgentSurface agent={agent} reviewAudio={reviewProposal} />} graph={<Suspense fallback={<p>Loading sound graph…</p>}><GraphEditor preset={preset} setPreset={setPreset} modulator={audioGraph} proposal={agent.audioPending} accept={agent.acceptAudio} reject={agent.rejectAudio} /></Suspense>} presetDeviceActions={presetDeviceActions} libraryRevision={libraryRevision} audio={<>
      <Select label="Sound source" description="Choose what the visuals listen to." list={[{value:"fake",label:"Synthetic pulse"},{value:"file",label:"File"},{value:"microphone",label:"Microphone"},{value:"tab",label:"Tab / system audio"},{value:"stream",label:"Stream URL"}]} value={kind} onValueChange={v => choose(v as typeof kind)} />
      <Select label="Expected tempo range" description="Helps the beat detector choose a likely speed; changing it stops the current source." list={[{value:"wide",label:"60–180 BPM"},{value:"slow",label:"60–100 BPM"},{value:"fast",label:"120–180 BPM"}]} value={tempoRange} onValueChange={changeTempoRange} />
      {kind === "fake" ? <><Slider label="Tempo (BPM)" description="Sets the speed of the silent practice beat." min={40} max={200} step={1} value={bpm} showValue onValueChange={tempo} /><p className="hint">A quiet rhythm, made for exploring.</p></> : kind === "file" ? <>
        <Button onClick={() => input.current?.click()}>Choose a file</Button><p className="hint filename">{fileName || "Your file stays on this device."}</p>
        {fileName && <Button onClick={togglePlayback}>{playing ? "Pause" : "Play"}</Button>}
      </> : <>
        {kind === "stream" && <label>Audio stream URL <input type="url" value={streamUrl} onChange={event => setStreamUrl(event.target.value)} placeholder="https://…" /></label>}
        {kind === "tab" && <p className="hint">{tabAudioHint(navigator.userAgent, typeof navigator.mediaDevices?.getDisplayMedia === "function")}</p>}
        {kind === "stream" && <p className="hint">The stream server must allow cross-origin access.</p>}
        <Button onClick={startLive}>Start {kind === "microphone" ? "microphone" : kind === "tab" ? "tab audio" : "stream"}</Button>
        {audio.state.status === "running" && <Button onClick={() => audio.input.stop()}>Stop audio</Button>}
      </>}
      {audio.state.status !== "idle" && audio.state.status !== "running" && audio.state.status !== "stopped" && <p role="status" className="hint">{audio.state.status === "cors-blocked" ? "The stream server does not allow cross-origin access. Try a different stream." : (kind === "tab" ? tabAudioError(audio.state.error?.code, audio.state.error?.message) : audio.state.error?.message) || `Audio: ${audio.state.status}. The synthetic pulse remains available.`}</p>}
      {message && <p role="alert" className="error">{message}</p>}
    </>} />
  </main>;
}

import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { SignalSource } from "../audio/SignalSource";
import { crossfadePresets } from "../perform/crossfade";
import { blendPresets, nextIndex } from "./blend";
import { parsePreset, type Preset } from "../visual/preset";
export interface PlaylistEntry { id: string; preset: Preset }
interface Transition { from: Preset; to: Preset; startBeat: number; requested: number; beats: number; progress: number; done: (completed: boolean) => void }
interface Clock { count: number; last: number; interval: number }
function restorePlaylist(): PlaylistEntry[] {
  try { const raw = JSON.parse(localStorage.getItem("reverie.playlist") ?? "[]"); return Array.isArray(raw) ? raw.slice(0, 100).map(item => ({ id: String(item.id), preset: parsePreset(item.preset) })) : []; }
  catch { return []; }
}
export function usePresetPlayer(source: RefObject<SignalSource>, sourceKey: string, preset: Preset, setPreset: Dispatch<SetStateAction<Preset>>) {
  const current = useRef(preset); current.current = preset;
  const clock = useRef<Clock>({ count: 0, last: 0, interval: 60 / 110 });
  const transition = useRef<Transition | null>(null);
  const [weights, setWeights] = useState<Record<string, number>>();
  const [beats, setBeats] = useState(4), [bars, setBars] = useState(4), [random, setRandom] = useState(false), [playing, setPlaying] = useState(false);
  const [playlist, setPlaylist] = useState<PlaylistEntry[]>(restorePlaylist);
  const state = useRef({ beats, bars, random, playing, playlist }); state.current = { beats, bars, random, playing, playlist };
  const playlistIndex = useRef(-1), nextBeat = useRef(0);
  useEffect(() => { try { localStorage.setItem("reverie.playlist", JSON.stringify(playlist)); } catch { /* library remains usable if quota is full */ } }, [playlist]);
  useEffect(() => {
    const src = source.current;
    const off = src.onBeat(() => {
      const now = performance.now() / 1000, c = clock.current;
      if (c.last && now - c.last > .2 && now - c.last < 3) c.interval = now - c.last;
      c.last = now; c.count++;
    });
    return off;
  }, [source, sourceKey]);
  const load = useCallback((target: Preset): Promise<boolean> => {
    const from = parsePreset(transition.current?.to ?? current.current), to = parsePreset(target);
    transition.current?.done(false);
    return new Promise(done => {
      transition.current = { from, to, startBeat: clock.current.count + 1, requested: performance.now() / 1000, beats: state.current.beats, progress: 0, done };
    });
  }, []);
  const crossfade = useCallback((from: Preset, to: Preset, amount: number) => {
    transition.current?.done(false); transition.current = null;
    setPlaying(false);
    const frame = crossfadePresets(from, to, amount); setPreset(frame.preset); setWeights(frame.weights);
  }, [setPreset]);
  const cancelTransition = useCallback(() => {
    transition.current?.done(false); transition.current = null;
    setWeights(undefined);
  }, []);
  const stopTransition = useCallback(() => { cancelTransition(); setPlaying(false); }, [cancelTransition]);
  const toggleEntry = useCallback((entry: PlaylistEntry) => setPlaylist(old => old.some(item => item.id === entry.id) ? old.filter(item => item.id !== entry.id) : [...old, { id: entry.id, preset: parsePreset(entry.preset) }]), []);
  const replacePlaylist = useCallback((entries: PlaylistEntry[], shouldPlay: boolean) => { setPlaylist(entries.map(entry => ({ id: entry.id, preset: parsePreset(entry.preset) }))); setPlaying(shouldPlay); }, []);
  useEffect(() => {
    if (playing) nextBeat.current = clock.current.count + bars * 4;
  }, [playing, bars]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const now = performance.now() / 1000, c = clock.current, tr = transition.current;
      if (tr) {
        let progress = 0;
        if (c.count >= tr.startBeat) {
          const since = Math.max(0, (now - c.last) / c.interval);
          progress = (c.count - tr.startBeat + (since > 2 ? since : Math.min(1, since))) / tr.beats;
        }
        else if (now - tr.requested > 2) progress = (now - tr.requested - 2) / (tr.beats * c.interval);
        progress = Math.max(tr.progress, progress); tr.progress = progress;
        if (progress >= 1) { setPreset(tr.to); setWeights(undefined); transition.current = null; tr.done(true); }
        else if (progress > 0) { const frame = blendPresets(tr.from, tr.to, progress); setPreset(frame.preset); setWeights(frame.weights); }
      }
      const s = state.current;
      if (s.playing && s.playlist.length && c.count >= nextBeat.current) {
        nextBeat.current = c.count + s.bars * 4;
        if (!transition.current) {
          playlistIndex.current = nextIndex(playlistIndex.current, s.playlist.length, s.random);
          load(s.playlist[playlistIndex.current].preset);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [load, setPreset]);
  return { load, crossfade, cancelTransition, stopTransition, replacePlaylist, weights, beats, setBeats, bars, setBars, random, setRandom, playing, setPlaying, playlist, toggleEntry };
}
export type PresetPlayer = ReturnType<typeof usePresetPlayer>;

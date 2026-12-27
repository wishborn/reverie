import { useEffect, useRef, useState, type ChangeEvent, type RefObject } from "react";
import { Accordion, Button, Input, Select, Slider } from "@particle-academy/react-fancy";
import { parsePreset, type Preset } from "../visual/preset";
import { STARTERS, vary } from "../presets/starters";
import { deleteSaved, listSaved, newSaved, putSaved, type SavedPreset } from "../presets/store";
import { encodePreset, shareUrl } from "../presets/share";
import { captureThumbnail } from "../presets/thumbnail";
import type { PlaylistEntry, PresetPlayer } from "../presets/usePresetPlayer";
import { importMilk, MAX_MILK_BYTES, type ImportReport } from "../milkdrop/import";

export type PresetDeviceActions = { importPreset: () => void; importMilk: () => void; exportPreset: () => void; sharePreset: () => void };
export function PresetsPanel({ preset, player, surpriseMe, surpriseNotice, surprisePulse, deviceActions, libraryRevision = 0 }: { preset: Preset; player: PresetPlayer; surpriseMe: () => void; surpriseNotice: string; surprisePulse: number; deviceActions?: RefObject<PresetDeviceActions | null>; libraryRevision?: number }) {
  const [saved, setSaved] = useState<SavedPreset[]>([]);
  const [name, setName] = useState(""), [tags, setTags] = useState(""), [search, setSearch] = useState("");
  const [keyboardTarget, setKeyboardTarget] = useState("name");
  const [tagsEdited, setTagsEdited] = useState(false);
  const [status, setStatus] = useState(""), [link, setLink] = useState("");
  const [milkReport, setMilkReport] = useState<ImportReport | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const milkInput = useRef<HTMLInputElement>(null);
  async function refresh() { setSaved(await listSaved()); }
  useEffect(() => { refresh().catch(() => setStatus("Couldn't open the local preset library.")); }, [libraryRevision]);
  async function run(action: () => Promise<void>) { try { await action(); } catch (error) { setStatus(error instanceof Error ? error.message : "That action failed."); } }
  function editMetadata(p: Preset) {
    return parsePreset({ ...p, name: name.trim() || p.name, tags: tagsEdited ? tags.split(",").map(t => t.trim()).filter(Boolean) : p.tags });
  }
  async function save() { const scene = editMetadata(preset); const thumb = await captureThumbnail(); if (!thumb) throw new Error("Could not capture the current look. Try again when the stage is visible."); await putSaved(newSaved(scene, thumb)); await refresh(); setStatus(`Saved ${scene.name}.`); }
  async function update(entry: SavedPreset, changes: Partial<SavedPreset>) { await putSaved({ ...entry, ...changes, updated: Date.now() }); await refresh(); }
  async function duplicate(entry: SavedPreset) { const copy = parsePreset({ ...entry.preset, name: `${entry.preset.name.slice(0, 90)} copy` }); await putSaved(newSaved(copy, entry.thumbnail)); await refresh(); setStatus(`Duplicated ${entry.preset.name}.`); }
  async function exportPreset(p: Preset) {
    const blob = new Blob([JSON.stringify(parsePreset(p), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = `${p.name.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "") || "preset"}.reverie.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (!file) return;
    await run(async () => { if (file.size > 512 * 1024) throw new Error("Preset is too large"); const p = parsePreset(JSON.parse(await file.text())); if (!await player.load(p)) throw new Error("Import was interrupted by another look."); await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); const thumbnail = await captureThumbnail(); if (!thumbnail) throw new Error("Could not capture the imported look. Try again."); await putSaved(newSaved(p, thumbnail)); await refresh(); setStatus(`Imported ${p.name}.`); });
  }
  async function importMilkFile(file: File) {
    setMilkReport(null);
    if (!/\.milk$/i.test(file.name)) throw new Error("Choose a .milk file");
    if (file.size > MAX_MILK_BYTES) throw new Error("MilkDrop file exceeds 256 KiB");
    const imported = importMilk(await file.text(), file.name); setMilkReport(imported.report);
    if (!await player.load(imported.preset)) throw new Error("Import was interrupted by another look.");
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const thumbnail = await captureThumbnail(); if (!thumbnail) throw new Error("Could not capture the imported look. Try again.");
    await putSaved(newSaved(imported.preset, thumbnail)); await refresh(); setStatus(`Imported ${imported.preset.name}. Review the translation report below.`);
  }
  async function share() { const url = shareUrl(await encodePreset(preset)); setLink(url); try { await navigator.clipboard.writeText(url); setStatus("Share link copied."); } catch { setStatus("Share link ready to copy below."); } }
  if (deviceActions) deviceActions.current = { importPreset: () => input.current?.click(), importMilk: () => milkInput.current?.click(), exportPreset: () => void run(() => exportPreset(preset)), sharePreset: () => void run(share) };
  function addCharacter(character: string) {
    const setter = keyboardTarget === "name" ? setName : keyboardTarget === "tags" ? setTags : setSearch;
    if (keyboardTarget === "tags") setTagsEdited(true);
    setter(value => character === "⌫" ? value.slice(0,-1) : value + character);
  }
  const searchTerm = search.trim().toLowerCase();
  const matches = (p: Preset) => `${p.name} ${p.tags.join(" ")}`.toLowerCase().includes(searchTerm);
  function card(entry: PlaylistEntry, thumbnail: string, favourite: boolean, isSaved: boolean, record?: SavedPreset) {
    const selected = player.playlist.some(item => item.id === entry.id);
    return <article className="preset-card" key={entry.id}>
      {thumbnail ? <img className="preset-thumb" src={thumbnail} alt="" /> : <div className="preset-thumb preset-swatch" aria-hidden="true" style={{ background: `radial-gradient(circle at center, hsl(${entry.preset.colour.hue * 360} 75% 55%), #080919 70%)` }} />}
      <div className="preset-info"><strong>{entry.preset.name}</strong><span>{entry.preset.layers.filter(layer => layer.enabled).map(layer => layer.type).join(" · ") || "No active layers"}</span><span>{entry.preset.tags.join(" · ")}</span></div>
      <div className="preset-actions">
        <Button onClick={() => player.load(entry.preset)}>Play {entry.preset.name}</Button>
        <Button aria-pressed={selected} onClick={() => player.toggleEntry(entry)}>{selected ? "Remove from playlist" : "Add to playlist"}</Button>
        {isSaved && record && <>
          <Button aria-pressed={favourite} onClick={() => run(() => update(record, { favourite: !favourite }))}>{favourite ? "Unfavourite" : "Favourite"}</Button>
          <Button onClick={() => run(() => update(record, { preset: editMetadata(record.preset) }))}>Rename / retag</Button>
          <Button onClick={() => run(() => duplicate(record))}>Duplicate</Button>
          <Button onClick={() => run(async () => { await deleteSaved(record.id); await refresh(); setStatus(`Deleted ${record.preset.name}.`); })}>Delete</Button>
          <Button onClick={() => run(() => exportPreset(record.preset))}>Export</Button>
        </>}
      </div>
    </article>;
  }
  return <div className="panel-section preset-library">
    <p className="hint">Save a look on this device, or share it without a server.</p>
    <Input label="Name for save or rename" value={name} onValueChange={setName} maxLength={100} placeholder={preset.name} />
    <Input label="Tags for save or retag (comma separated)" value={tags} onValueChange={value => { setTags(value); setTagsEdited(true); }} maxLength={400} />
    <div className="preset-actions"><Button onClick={() => run(save)}>Save current look</Button><Button className="panel-surprise-button" onClick={surpriseMe}><span key={surprisePulse} className={surprisePulse ? "surprise-icon is-spinning" : "surprise-icon"} aria-hidden="true">✧</span> Surprise me</Button><Button onClick={() => player.load(vary(preset, .08))}>Mutate</Button></div>
    {surpriseNotice && <p role="status" className="hint">{surpriseNotice}</p>}
    <div className="preset-actions"><Button onClick={() => run(() => exportPreset(preset))}>Export current</Button><Button onClick={() => input.current?.click()}>Import .reverie.json</Button><Button onClick={() => milkInput.current?.click()}>Import .milk</Button><Button onClick={() => run(share)}>Share current</Button></div>
    <input ref={input} className="file-input" type="file" accept=".json,application/json" onChange={importFile} tabIndex={-1} aria-label="Import preset file" />
    <input ref={milkInput} className="file-input" type="file" accept=".milk" tabIndex={-1} aria-label="Import MilkDrop preset" onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void run(() => importMilkFile(file)); }} />
    <div className="milk-drop" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void run(() => importMilkFile(file)); }}>Drop your own .milk file here, or use Import .milk.</div>
    {milkReport && <section aria-label="MilkDrop import report"><h2>MilkDrop import report</h2><Accordion type="multiple" defaultValue={milkReport.skipped.length ? ["skipped"] : []}>{(["exact", "approximated", "skipped"] as const).map(kind => <Accordion.Item key={kind} value={kind}><Accordion.Trigger>{kind[0].toUpperCase() + kind.slice(1)} · {milkReport[kind].length}</Accordion.Trigger><Accordion.Content><ul>{milkReport[kind].map((item, index) => <li key={index}>{item}</li>)}</ul></Accordion.Content></Accordion.Item>)}</Accordion></section>}
    {link && <Input label="Share link" value={link} readOnly onFocus={e => e.currentTarget.select()} />}
    {status && <p role="status" className="hint">{status}</p>}
    <Input type="search" label="Search names and tags" value={search} onValueChange={setSearch} />
    <Accordion><Accordion.Item value="keyboard"><Accordion.Trigger>Controller keyboard</Accordion.Trigger><Accordion.Content>
      <Select label="Edit field" list={[{value:"name",label:"Name"},{value:"tags",label:"Tags"},{value:"search",label:"Search"}]} value={keyboardTarget} onValueChange={setKeyboardTarget} />
      <div className="controller-keyboard">{"abcdefghijklmnopqrstuvwxyz0123456789 ,-_".split("").map((c,i) => <Button key={i} aria-label={c === " " ? "Space" : c} onClick={() => addCharacter(c)}>{c === " " ? "␣" : c}</Button>)}<Button onClick={() => addCharacter("⌫")}>⌫</Button></div>
    </Accordion.Content></Accordion.Item></Accordion>
    <Accordion type="multiple" defaultValue={["saved", "starters"]}>
      <Accordion.Item value="playlist"><Accordion.Trigger>Playlist · {player.playlist.length} looks</Accordion.Trigger><Accordion.Content>
        <Slider label="Crossfade beats" min={1} max={32} step={1} value={player.beats} showValue onValueChange={player.setBeats} />
        <Slider label="Advance every bars" min={1} max={32} step={1} value={player.bars} showValue onValueChange={player.setBars} />
        <Select label="Order" list={[{value:"sequential",label:"Sequential"},{value:"random",label:"Random, no repeats"}]} value={player.random ? "random" : "sequential"} onValueChange={v => player.setRandom(v === "random")} />
        <Button aria-pressed={player.playing} onClick={() => player.setPlaying(!player.playing)}>{player.playing ? "Stop playlist" : "Start playlist"}</Button>
        <p className="hint">{player.playlist.length ? player.playlist.map(p => p.preset.name).join(" → ") : "Add looks from the library below."} · Bars use four beats.</p>
      </Accordion.Content></Accordion.Item>
      <Accordion.Item value="saved"><Accordion.Trigger>Saved · {saved.length}</Accordion.Trigger><Accordion.Content>
        {saved.filter(entry => matches(entry.preset)).sort((a,b) => Number(b.favourite) - Number(a.favourite)).map(entry => card({id:entry.id,preset:entry.preset},entry.thumbnail,entry.favourite,true,entry))}
        {!saved.length && <p className="hint">Your saved looks will appear here.</p>}
      </Accordion.Content></Accordion.Item>
      <Accordion.Item value="starters"><Accordion.Trigger>Starter looks · {STARTERS.length}</Accordion.Trigger><Accordion.Content>{STARTERS.filter(matches).map((p) => card({id:`starter:${p.name}`,preset:p},"",false,false))}</Accordion.Content></Accordion.Item>
    </Accordion>
  </div>;
}

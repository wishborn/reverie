import { Accordion, Button, Select, Slider } from "@particle-academy/react-fancy";
import { CURVES, SOURCES, defaultLink, type ModulationEntry, type Parameter } from "../visual/modulation";
import type { Preset } from "../visual/preset";

export function ParameterControl({ parameter: p, preset, setValue, setLink, setLock }: {
  parameter: Parameter; preset: Preset;
  setValue: (target: string, value: number) => void;
  setLink: (target: string, changes: Partial<ModulationEntry>) => void;
  setLock: (target: string) => void;
}) {
  const link = preset.modulation.find(m => m.target === p.target) ?? defaultLink(p);
  const label = p.label.charAt(0).toUpperCase() + p.label.slice(1).replace(/([A-Z])/g, " $1").toLowerCase();
  return <div className="parameter-control">
    <Slider label={label} min={p.min} max={p.max} step={p.step} value={p.value} showValue onValueChange={v => setValue(p.target, v)} />
    <div className="modulation-row">
      <Select label={`React to · ${label}`} list={SOURCES.map(value => ({ value, label: value === "none" ? "None" : value }))} value={link.source} onValueChange={v => setLink(p.target, { source: v as ModulationEntry["source"] })} />
      <Slider label={`Amount · ${label}`} min={-1} max={1} step={0.01} value={link.amount} showValue onValueChange={v => setLink(p.target, { amount: v })} />
    </div>
    <Button aria-pressed={preset.locks.includes(p.target)} onClick={() => setLock(p.target)}>{preset.locks.includes(p.target) ? "Unlock" : "Lock"} {label} for variation</Button>
    <Accordion><Accordion.Item value="advanced"><Accordion.Trigger>Advanced · {label}</Accordion.Trigger><Accordion.Content>
      <Select label={`Curve · ${label}`} list={CURVES.map(value => ({ value, label: value }))} value={link.curve} onValueChange={v => setLink(p.target, { curve: v as ModulationEntry["curve"] })} />
      <Slider label={`Output minimum · ${label}`} min={p.min} max={p.max} step={p.step} value={link.min} showValue onValueChange={v => setLink(p.target, { min: Math.min(v, link.max) })} />
      <Slider label={`Output maximum · ${label}`} min={p.min} max={p.max} step={p.step} value={link.max} showValue onValueChange={v => setLink(p.target, { max: Math.max(v, link.min) })} />
      <Slider label={`Smoothing seconds · ${label}`} min={0} max={5} step={0.05} value={link.smooth} showValue onValueChange={v => setLink(p.target, { smooth: v })} />
    </Accordion.Content></Accordion.Item></Accordion>
  </div>;
}

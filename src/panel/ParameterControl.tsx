import { useEffect, useState } from "react";
import { Accordion, Button, Input, Select, Slider } from "@particle-academy/react-fancy";
import { CURVES, SOURCES, defaultLink, type ModulationEntry, type Parameter } from "../visual/modulation";
import type { Preset } from "../visual/preset";
import { compileExpression, MAX_EXPRESSION_LENGTH } from "../visual/expression";

export function ParameterControl({ parameter: p, preset, setValue, setLink, setLock, expressionFailed }: {
  parameter: Parameter; preset: Preset;
  setValue: (target: string, value: number) => void;
  setLink: (target: string, changes: Partial<ModulationEntry>) => void;
  setLock: (target: string) => void;
  expressionFailed: boolean;
}) {
  const link = preset.modulation.find(m => m.target === p.target) ?? defaultLink(p);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [keyboard, setKeyboard] = useState("lower");
  // A preset or another control may replace an invalid local draft.
  useEffect(() => { if (draft !== null && link.source !== "none") { setDraft(null); setError(""); } }, [draft, link.source]);
  const expressionMode = draft !== null || link.source === "expression";
  const text = draft ?? link.expression ?? String(p.value);
  function editExpression(value: string) {
    setDraft(value);
    try {
      compileExpression(value); setError(""); setDraft(null);
      setLink(p.target, { source: "expression", expression: value, amount: 1, smooth: 0 });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Invalid expression");
      if (link.source !== "none") setLink(p.target, { source: "none" });
    }
  }
  function selectSource(value: string) {
    setDraft(null); setError("");
    if (value === "expression") setLink(p.target, { source: "expression", expression: link.expression ?? String(p.value), amount: 1, smooth: 0, min: p.min, max: p.max });
    else setLink(p.target, { source: value as ModulationEntry["source"] });
  }
  const label = p.label.charAt(0).toUpperCase() + p.label.slice(1).replace(/([A-Z])/g, " $1").toLowerCase();
  return <div className="parameter-control" data-agent-target={p.target}>
    <Slider label={label} min={p.min} max={p.max} step={p.step} value={p.value} showValue onValueChange={v => setValue(p.target, v)} />
    <div className="modulation-row">
      <Select label={`React to · ${label}`} list={SOURCES.map(value => ({ value, label: value === "none" ? "None" : value === "expression" ? "Expression" : value }))} value={expressionMode ? "expression" : link.source} onValueChange={selectSource} />
      {!expressionMode && <Slider label={`Amount · ${label}`} min={-1} max={1} step={0.01} value={link.amount} showValue onValueChange={v => setLink(p.target, { amount: v })} />}
    </div>
    {expressionMode && <div className="expression-editor">
      <Input label={`Expression · ${label}`} value={text} maxLength={MAX_EXPRESSION_LENGTH} onValueChange={editExpression} />
      {(error || expressionFailed) && <p className="error" role="alert">{error || "Expression produced a non-finite number"}. Using the slider value.</p>}
      <p className="hint">Example: 0.5 + bass * 0.3 * sin(time). Output is limited to this control's range.</p>
      <Accordion><Accordion.Item value="expression-keyboard"><Accordion.Trigger>Controller keyboard · {label}</Accordion.Trigger><Accordion.Content>
        <Select label={`Keyboard characters · ${label}`} value={keyboard} onValueChange={setKeyboard} list={[{ value: "lower", label: "Lowercase and numbers" }, { value: "upper", label: "Uppercase" }, { value: "symbols", label: "Symbols" }]} />
        <div className="controller-keyboard">{(keyboard === "lower" ? "abcdefghijklmnopqrstuvwxyz0123456789" : keyboard === "upper" ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "+-*/%^<>=!&|?:(),._ ").split("").map((character, index) => <Button key={index} aria-label={character === " " ? "Space" : character} onClick={() => editExpression((text + character).slice(0, MAX_EXPRESSION_LENGTH))}>{character === " " ? "␣" : character}</Button>)}<Button onClick={() => editExpression(text.slice(0, -1))}>⌫</Button><Button onClick={() => editExpression("")}>Clear</Button></div>
      </Accordion.Content></Accordion.Item></Accordion>
    </div>}
    <Button aria-pressed={preset.locks.includes(p.target)} onClick={() => setLock(p.target)}>{preset.locks.includes(p.target) ? "Unlock" : "Lock"} {label} for variation</Button>
    <Accordion><Accordion.Item value="advanced"><Accordion.Trigger>Advanced · {label}</Accordion.Trigger><Accordion.Content>
      {!expressionMode && <Select label={`Curve · ${label}`} list={CURVES.map(value => ({ value, label: value }))} value={link.curve} onValueChange={v => setLink(p.target, { curve: v as ModulationEntry["curve"] })} />}
      <Slider label={`Output minimum · ${label}`} min={p.min} max={p.max} step={p.step} value={link.min} showValue onValueChange={v => setLink(p.target, { min: Math.min(v, link.max) })} />
      <Slider label={`Output maximum · ${label}`} min={p.min} max={p.max} step={p.step} value={link.max} showValue onValueChange={v => setLink(p.target, { max: Math.max(v, link.min) })} />
      {!expressionMode && <Slider label={`Smoothing seconds · ${label}`} min={0} max={5} step={0.05} value={link.smooth} showValue onValueChange={v => setLink(p.target, { smooth: v })} />}
    </Accordion.Content></Accordion.Item></Accordion>
  </div>;
}

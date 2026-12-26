export interface MidiMapping { device: string; channel: number; kind: "note" | "cc"; number: number; target: string }
export interface MidiValue { channel: number; kind: "note" | "cc"; number: number; value: number; pressed: boolean }
/** Only notes and controllers are accepted; no SysEx or outbound MIDI. */
export function parseMidi(data: ArrayLike<number>): MidiValue | null {
  if (data.length < 3) return null;
  const status = data[0], kind = status & 0xf0, channel = status & 0x0f, number = data[1], raw = data[2];
  if (!Number.isInteger(status) || status < 0x80 || status > 0xff || number < 0 || number > 127 || raw < 0 || raw > 127 || !Number.isInteger(number) || !Number.isInteger(raw)) return null;
  if (kind === 0xb0) return { channel, kind: "cc", number, value: raw / 127, pressed: raw >= 64 };
  if (kind === 0x90 || kind === 0x80) { const pressed = kind === 0x90 && raw > 0; return { channel, kind: "note", number, value: pressed ? raw / 127 : 0, pressed }; }
  return null;
}
export function matches(mapping: MidiMapping, device: string, value: MidiValue) {
  return mapping.device === device && mapping.channel === value.channel && mapping.kind === value.kind && mapping.number === value.number;
}
export function validMapping(value: unknown): value is MidiMapping {
  if (!value || typeof value !== "object") return false;
  const m = value as MidiMapping;
  return typeof m.device === "string" && m.device.length > 0 && m.device.length <= 256 && typeof m.target === "string" && m.target.length > 0 && m.target.length <= 256 && (m.kind === "note" || m.kind === "cc") && Number.isInteger(m.channel) && m.channel >= 0 && m.channel <= 15 && Number.isInteger(m.number) && m.number >= 0 && m.number <= 127;
}
export function bindMidi(list: MidiMapping[], next: MidiMapping): MidiMapping[] {
  if (!validMapping(next)) return list;
  // One control per message, one message per target; relearning replaces both.
  return [...list.filter(m => m.target !== next.target && !(m.device === next.device && m.channel === next.channel && m.kind === next.kind && m.number === next.number)), next];
}

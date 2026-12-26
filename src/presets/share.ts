import { parsePreset, type Preset } from "../visual/preset";
const MAX = 512 * 1024;
async function readLimited(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader(), chunks: Uint8Array[] = []; let size = 0;
  try { for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > MAX) throw new Error("Preset is too large"); chunks.push(value); } }
  finally { reader.releaseLock(); }
  const result = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
export async function encodePreset(preset: Preset): Promise<string> {
  const text = JSON.stringify(parsePreset(preset));
  if (new TextEncoder().encode(text).length > MAX) throw new Error("Preset is too large");
  const bytes = await readLimited(new Blob([text]).stream().pipeThrough(new CompressionStream("deflate")));
  let binary = ""; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function decodePreset(fragment: string): Promise<Preset> {
  if (!/^[A-Za-z0-9_-]+$/.test(fragment) || fragment.length > MAX * 2) throw new Error("Invalid share link");
  const binary = atob(fragment.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await readLimited(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))));
  return parsePreset(JSON.parse(text));
}
export function shareUrl(encoded: string): string { const url = new URL(location.href); url.hash = `preset=${encoded}`; return url.toString(); }

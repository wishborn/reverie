import { afterEach, describe, expect, it, vi } from "vitest";
import { SIGNAL_COUNT } from "@particle-academy/fancy-audio/analysis";
import type { AudioInput } from "@particle-academy/fancy-audio";
import { FileSource } from "./FileSource";

describe("file playback", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("starts analysis once on play, pauses without restarting it, and releases the file", async () => {
    const revoked = vi.fn(), pause = vi.fn(), play = vi.fn(async () => {});
    vi.stubGlobal("URL", { createObjectURL: () => "blob:local", revokeObjectURL: revoked });
    const audio = { src: "", play, pause, removeAttribute: vi.fn(), load: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as HTMLAudioElement;
    const start = vi.fn(async () => ({ status: "running" }));
    const input = { state: { status: "idle" }, signals: new Float32Array(SIGNAL_COUNT), on: () => () => {}, start } as unknown as AudioInput;
    const source = new FileSource(new File(["audio"], "test.wav"), input, audio);
    const ended = vi.fn(); source.onEnded(ended);
    expect(start).not.toHaveBeenCalled();
    await source.play(); source.pause(); await source.play();
    expect(start).toHaveBeenCalledTimes(1); expect(start).toHaveBeenCalledWith({ kind: "element", element: audio });
    expect(play).toHaveBeenCalledTimes(2); expect(pause).toHaveBeenCalledTimes(1);
    source.dispose(); expect(revoked).toHaveBeenCalledWith("blob:local"); expect(audio.removeAttribute).toHaveBeenCalledWith("src"); expect(audio.removeEventListener).toHaveBeenCalledWith("ended", ended);
  });
});

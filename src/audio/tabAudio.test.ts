import { describe, expect, it } from "vitest";
import { tabAudioError, tabAudioHint } from "./tabAudio";

describe("tab audio guidance", () => {
  it("explains the audio checkbox and missing-track recovery", () => {
    expect(tabAudioHint("Chrome/120 Safari/537", true)).toContain("Share tab audio");
    expect(tabAudioError("no-audio-track", "other")).toContain("Share tab audio");
    expect(tabAudioError("denied", "Permission denied")).toBe("Permission denied");
  });
  it("explains unsupported browsers and missing display capture", () => {
    expect(tabAudioHint("Firefox/130", true)).toContain("Firefox and Safari");
    expect(tabAudioHint("Version/18 Safari/605", true)).toContain("Firefox and Safari");
    expect(tabAudioHint("CriOS/130 iPhone Safari/605", true)).toContain("Firefox and Safari");
    expect(tabAudioHint("Chrome/120 Safari/537", false)).toContain("cannot share");
  });
});

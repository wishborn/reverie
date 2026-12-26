import type { AudioInput } from "@particle-academy/fancy-audio";
import { FancySource } from "./FancySource";

/** Media element playback, analysed by fancy-audio. Calls to play come from a person. */
export class FileSource extends FancySource {
  readonly audio: HTMLAudioElement;
  private readonly url: string;
  private started = false;
  private ended?: () => void;
  constructor(file: File, input: AudioInput, audio: HTMLAudioElement = new Audio()) {
    super(input);
    this.audio = audio;
    this.url = URL.createObjectURL(file);
    this.audio.src = this.url;
  }
  async play() {
    const starting = this.started ? null : this.input.start({ kind: "element", element: this.audio });
    this.started = true;
    const playing = this.audio.play();
    if (starting) await starting;
    await playing;
  }
  pause() { this.audio.pause(); }
  onEnded(listener: () => void) { if (this.ended) this.audio.removeEventListener("ended", this.ended); this.ended = listener; this.audio.addEventListener("ended", listener); }
  recordingAudio(): { stream: MediaStream; release: () => void } {
    const media = this.audio as HTMLAudioElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };
    const stream = media.captureStream?.() ?? media.mozCaptureStream?.();
    if (!stream) throw new Error("File audio recording is unavailable in this browser.");
    return { stream, release: () => stream.getTracks().forEach(track => track.stop()) };
  }
  override dispose() {
    if (this.ended) { this.audio.removeEventListener("ended", this.ended); this.ended = undefined; }
    this.audio.pause(); this.audio.removeAttribute("src"); this.audio.load(); URL.revokeObjectURL(this.url);
    super.dispose();
  }
}

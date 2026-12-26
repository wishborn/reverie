import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { FileSource } from "../audio/FileSource";
import type { SignalSource } from "../audio/SignalSource";
const MAX_BYTES = 256 * 1024 * 1024, MAX_MS = 5 * 60 * 1000;
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = filename; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function stageCanvas(): HTMLCanvasElement {
  const canvas = document.querySelector<HTMLCanvasElement>(".stage canvas");
  if (!canvas) throw new Error("The visual stage is unavailable.");
  return canvas;
}
export function useOutputs(source: RefObject<SignalSource>) {
  const [recording, setRecording] = useState(false), [status, setStatus] = useState("");
  const recorder = useRef<MediaRecorder | null>(null), popup = useRef<Window | null>(null), popupStream = useRef<MediaStream | null>(null);
  const cleanupRecording = useRef<(() => void) | null>(null);
  const screenshot = useCallback(() => {
    try {
      stageCanvas().toBlob(blob => { if (!blob) { setStatus("Screenshot could not be captured."); return; } download(blob, "reverie.png"); setStatus("Screenshot saved."); }, "image/png");
    } catch { setStatus("Screenshot is unavailable in this browser."); }
  }, []);
  const start = useCallback(() => {
    if (recorder.current) return;
    let canvasStream: MediaStream | null = null, audio: { stream: MediaStream; release: () => void } | null = null, fileAudioUnavailable = false;
    try {
      const canvas = stageCanvas();
      if (!canvas.captureStream || typeof MediaRecorder === "undefined") throw new Error("Canvas recording is unavailable in this browser.");
      canvasStream = canvas.captureStream(30);
      if (source.current instanceof FileSource) { try { audio = source.current.recordingAudio(); } catch { fileAudioUnavailable = true; } }
      const tracks = [...canvasStream.getVideoTracks(), ...(audio?.stream.getAudioTracks() ?? [])];
      const stream = new MediaStream(tracks);
      const formats = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
      const mime = formats.find(type => MediaRecorder.isTypeSupported(type));
      const next = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: Blob[] = []; let bytes = 0, reachedLimit = false;
      const timer = window.setTimeout(() => { reachedLimit = true; if (next.state !== "inactive") next.stop(); }, MAX_MS);
      const release = () => { clearTimeout(timer); canvasStream?.getTracks().forEach(track => track.stop()); audio?.release(); };
      cleanupRecording.current = release;
      next.ondataavailable = event => { if (event.data.size) { chunks.push(event.data); bytes += event.data.size; } if (bytes >= MAX_BYTES && next.state !== "inactive") { reachedLimit = true; next.stop(); } };
      next.onerror = () => { setStatus("Recording failed."); if (next.state !== "inactive") next.stop(); };
      next.onstop = () => {
        release(); cleanupRecording.current = null; recorder.current = null; setRecording(false);
        const type = next.mimeType || "video/webm", blob = new Blob(chunks, { type });
        if (blob.size) { download(blob, type.includes("mp4") ? "reverie.mp4" : "reverie.webm"); setStatus(reachedLimit ? "Recording saved at the clip limit." : "Recording saved."); }
        else setStatus("Recording was empty.");
      };
      next.start(1000); recorder.current = next; setRecording(true); setStatus(audio ? "Recording visuals and selected file audio." : fileAudioUnavailable ? "Recording visuals only; this browser cannot capture file audio." : "Recording visuals; no file audio is selected.");
    } catch (error) {
      cleanupRecording.current?.(); cleanupRecording.current = null;
      canvasStream?.getTracks().forEach(track => track.stop()); audio?.release();
      setStatus(error instanceof Error ? error.message : "Recording could not start.");
    }
  }, [source]);
  const stop = useCallback(() => { if (recorder.current?.state !== "inactive") recorder.current?.stop(); }, []);
  const openOutput = useCallback(() => {
    try {
      if (popup.current && !popup.current.closed) { popup.current.focus(); return; }
      const canvas = stageCanvas(); if (!canvas.captureStream) throw new Error("Second-screen output is unavailable in this browser.");
      const next = window.open("about:blank", "reverie-output", "popup,width=960,height=600");
      if (!next) throw new Error("The output window was blocked. Allow pop-ups and try again.");
      try {
        const stream = canvas.captureStream(30); popup.current = next; popupStream.current = stream;
        const doc = next.document; doc.title = "Reverie output";
        doc.body.style.cssText = "margin:0;background:#080919;overflow:hidden;width:100vw;height:100vh";
        const video = doc.createElement("video"); video.autoplay = true; video.muted = true; video.playsInline = true;
        video.style.cssText = "width:100%;height:100%;object-fit:contain;display:block"; video.srcObject = stream; doc.body.replaceChildren(video);
        const release = () => { stream.getTracks().forEach(track => track.stop()); if (popupStream.current === stream) popupStream.current = null; if (popup.current === next) popup.current = null; };
        next.addEventListener("pagehide", release, { once: true });
        void video.play().catch(() => setStatus("Click the output window if playback is blocked."));
        setStatus("Output window opened; move it to your second screen.");
      } catch (error) { popupStream.current?.getTracks().forEach(track => track.stop()); popupStream.current = null; popup.current = null; next.close(); throw error; }
    } catch (error) { setStatus(error instanceof Error ? error.message : "Output window could not be opened."); }
  }, []);
  useEffect(() => () => { if (recorder.current?.state !== "inactive") recorder.current?.stop(); cleanupRecording.current?.(); popupStream.current?.getTracks().forEach(track => track.stop()); if (popup.current && !popup.current.closed) popup.current.close(); }, []);
  return { recording, status, screenshot, start, stop, openOutput };
}
export type Outputs = ReturnType<typeof useOutputs>;

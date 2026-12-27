/** Guidance for the browser's display picker; support varies even when the API exists. */
export function tabAudioHint(userAgent: string, hasDisplayCapture: boolean): string {
  if (!hasDisplayCapture) return "This browser cannot share tab audio here. Try a desktop Chromium browser on HTTPS or localhost.";
  if (/Firefox\/|FxiOS\/|iPhone|iPad|iPod/i.test(userAgent) || (/Safari\//i.test(userAgent) && !/Chrome\/|Chromium\/|Edg\//i.test(userAgent))) {
    return "Firefox and Safari generally cannot share tab audio. Try Chrome or Edge on a desktop.";
  }
  return "Choose a browser tab in the sharing dialog and turn on Share tab audio. System audio support varies by browser and platform.";
}

export function tabAudioError(code: string | undefined, message: string | undefined): string | undefined {
  return code === "no-audio-track" ? "No audio was shared. Choose a browser tab and turn on Share tab audio in the sharing dialog, then try again." : message;
}

let pending: ((value: string) => void)[] = [];
export function captureThumbnail(): Promise<string> {
  return new Promise(resolve => {
    let settled = false;
    const finish = (value: string) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const timer = setTimeout(() => { pending = pending.filter(item => item !== finish); finish(""); }, 1500);
    pending.push(finish);
  });
}
/** Called just after rendering, before the browser may discard the WebGL buffer. */
export function resolveThumbnails(source: HTMLCanvasElement) {
  if (!pending.length) return;
  let image = "";
  try {
    const canvas = document.createElement("canvas"); canvas.width = 240; canvas.height = 150;
    canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
    image = canvas.toDataURL("image/webp", .75);
  } catch { /* A failed capture leaves the preset usable. */ }
  const callbacks = pending; pending = []; for (const done of callbacks) done(image);
}

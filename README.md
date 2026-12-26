# Reverie

A 3D audio visualizer for the browser, on mobile and desktop: real musical listening, layered 3D visuals with a Milkdrop-style feedback layer, a control panel for tweaking everything, and presets you can blend, save and share. Built on the Fancy Dev Kit.

## First light

Run `npm ci` and `npm run dev`, then open the local address shown by Vite. Open **Controls** to switch between the synthetic pulse and a local audio file. The fake source is silent; it supplies a beat for the visuals. Files stay on your device. Select a file to play it, and use the Play/Pause button to control it. File analysis is a small Web Audio stand-in: its beat and BPM estimates are approximate, not a full music analysis.

The controls work with keyboard, touch, and a standard-mapped gamepad: D-pad moves focus, left/right adjusts a focused tempo slider, A activates and B closes the panel. File selection uses the browser's native picker and follows its user-activation rules. The panel also toggles the geometry, particle and spectrum layers, and bloom and kaleidoscope effects.

The scene is described by the plain JSON-compatible `FIRST_LIGHT` preset in `src/visual/preset.ts`; validation bounds layer counts and shader settings before use. Feedback warps and fades the preceding final frame before the post chain. A final per-pixel brightness limiter runs after every effect, including bloom and feedback. Reduced-motion preferences stop camera drift, deformation, particle movement and feedback warp. On devices without floating-point render targets, the final limiter updates at up to 30 Hz so small changes remain representable; mobile also uses a smaller particle count and render scale.

Checks: `npm run typecheck`, `npm test`, and `npm run build`. The longer-term plan is in the impact-games envelope at `.ai/plans/visualizer/`.

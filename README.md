# Reverie

A 3D audio visualizer for the browser, on mobile and desktop: real musical listening, layered 3D visuals with a Milkdrop-style feedback layer, a control panel for tweaking everything, and presets you can blend, save and share. Built on the Fancy Dev Kit.

## First light

Run `npm ci` and `npm run dev`, then open the local address shown by Vite. Open **Controls** to switch between the synthetic pulse and a local audio file. The fake source is silent; it supplies a beat for the visuals. Files stay on your device. Select a file to play it, and use the Play/Pause button to control it. File analysis is a small Web Audio stand-in: its beat and BPM estimates are approximate, not a full music analysis.

The controls work with keyboard, touch, and a standard-mapped gamepad: D-pad moves focus, left/right adjusts a focused tempo slider, A activates and B closes the panel. File selection uses the browser's native picker and follows its user-activation rules. Reduced-motion preferences stop the camera drift and deformation animation. The background stays constant, and the sphere's emissive intensity changes slowly within a small range to avoid brightness strobes.

Checks: `npm run typecheck`, `npm test`, and `npm run build`. The longer-term plan is in the impact-games envelope at `.ai/plans/visualizer/`.

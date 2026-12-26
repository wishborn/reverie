# Reverie

A 3D audio visualizer for the browser, on mobile and desktop: real musical listening, layered 3D visuals with a Milkdrop-style feedback layer, a control panel for tweaking everything, and presets you can blend, save and share. Built on the Fancy Dev Kit.

## First light

Run `npm ci` and `npm run dev`, then open the local address shown by Vite. Open **Controls** to switch between the synthetic pulse and a local audio file. The fake source is silent; it supplies a beat for the visuals. Files stay on your device. Select a file to play it, and use the Play/Pause button to control it. File analysis is a small Web Audio stand-in: its beat and BPM estimates are approximate, not a full music analysis.

The controls work with keyboard, touch, and a standard-mapped gamepad: D-pad moves focus and adjusts sliders and selects, A activates, B goes back, and LB/RB switch tabs. Press H, the Controls button, or the close button to show or hide the panel. File selection uses the browser's native picker and follows its user-activation rules. The Presets tab also provides an on-screen controller keyboard; Performance remains a placeholder for a later slice.

The scene is described by the plain JSON-compatible `FIRST_LIGHT` preset in `src/visual/preset.ts`; validation bounds layer counts and shader settings before use. Each numeric visual control has a react-to signal and amount, plus an advanced curve, output range and smoothing time. Amount is a signed fraction of the control's full range; smoothing is in seconds. Scene JSON stores these settings as modulation entries (for example `layers.orb.params.bass`); multiple entries for one target are summed and their output ranges applied in order. The easy controls edit the first entry. Existing slice-2 JSON receives the original camera and colour defaults when loaded. Feedback warps and fades the preceding final frame before the post chain. A final per-pixel brightness limiter runs after every effect, including bloom and feedback. Reduced-motion preferences stop camera drift, deformation, particle movement and feedback warp. On devices without floating-point render targets, the final limiter updates at up to 30 Hz so small changes remain representable; mobile also uses a smaller particle count and render scale.

Checks: `npm run typecheck`, `npm test`, and `npm run build`. The longer-term plan is in the impact-games envelope at `.ai/plans/visualizer/`.

## Presets

The Presets tab saves looks and rendered thumbnails to this browser's IndexedDB library. Name and tag a look before saving or renaming it; search covers names and tags. The library includes eight starter looks, favourites, duplicates, deletion and `.reverie.json` import/export. Shared links carry a compressed preset in the URL fragment and do not send it to a server. Treat a share link like the preset itself: anyone with the link can read the look and its name and tags.

Choose a beat count for transitions and add looks to the playlist; its bar timing currently assumes four beats per bar. Sequential or random playback advances on detected beats, and random avoids consecutive repeats. Surprise and Mutate change only unlocked numeric controls within their allowed bounds. Use the lock beside a parameter to preserve it during variation. The final light limiter remains active throughout a transition.

Preset schema version 2 adds tags, palette and parameter locks. Version 1 scenes migrate automatically when imported or loaded from a share link. Files and links are validated and limited in size before rendering. Playlists are stored locally in browser storage; clearing site data removes the local library and playlist.

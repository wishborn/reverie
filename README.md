# Reverie

A 3D audio visualizer for the browser, on mobile and desktop: real musical listening, layered 3D visuals with a Milkdrop-style feedback layer, a control panel for tweaking everything, and presets you can blend, save and share. Built on the Fancy Dev Kit.

## First light

Run `npm ci` and `npm run dev`, then open the local address shown by Vite. Open **Controls → Audio** to choose the synthetic pulse, a local file, microphone, shared tab/system audio, or an HTTP(S) audio stream. The synthetic source is silent and is the default and fallback when input is unavailable. Files stay on your device. Select a file to play it, and use Play/Pause to control it. Microphone, tab and stream inputs start only after you press Start; the browser may require another tap. An indicator remains visible while microphone or tab capture is active, even with the panel closed.

Real audio is analysed locally with fancy-audio. Tab audio depends on browser support and is generally desktop-only; choose audio in the browser's sharing dialog. Streams must allow CORS, and a refusal is shown in the Audio panel. Set the expected tempo range before starting to reduce half/double-tempo mistakes; changing it stops the current input. Beat effects fade when tempo confidence is low. The mid-onset snare is a heuristic and is suppressed when a low or high onset fires at the same moment. Measurements can be shared with your agent only after you turn on **Let my agent hear**.

The controls work with keyboard, touch, and a standard-mapped gamepad: D-pad moves focus and adjusts sliders and selects, A activates, B goes back, and LB/RB switch tabs. Press H, the Controls button, or the close button to show or hide the panel. File selection uses the browser's native picker and follows its user-activation rules. The Presets tab also provides an on-screen controller keyboard. Press U or use Performance → Hide UI for an unobstructed visual; press U, tap the visual, press A, or use Show UI to restore it. Press F or use Performance for fullscreen.

The scene is described by the plain JSON-compatible `FIRST_LIGHT` preset in `src/visual/preset.ts`; validation bounds layer counts and shader settings before use. Each numeric visual control has a react-to signal and amount, plus an advanced curve, output range and smoothing time. Amount is a signed fraction of the control's full range; smoothing is in seconds. Scene JSON stores these settings as modulation entries (for example `layers.orb.params.bass`); multiple entries for one target are summed and their output ranges applied in order. The easy controls edit the first entry. Existing slice-2 JSON receives the original camera and colour defaults when loaded. Feedback warps and fades the preceding final frame before the post chain. With safe mode on, a final per-pixel brightness limiter runs after every effect, including bloom and feedback. Reduced-motion preferences stop camera drift, deformation, particle movement and feedback warp. On devices without floating-point render targets, the final limiter updates at up to 30 Hz so small changes remain representable; mobile also uses a smaller particle count and render scale.

Checks: `npm run typecheck`, `npm test`, and `npm run build`. The longer-term plan is in the impact-games envelope at `.ai/plans/visualizer/`.

## Presets

The Presets tab saves looks and rendered thumbnails to this browser's IndexedDB library. Name and tag a look before saving or renaming it; search covers names and tags. The library includes eight starter looks, favourites, duplicates, deletion and `.reverie.json` import/export. Shared links carry a compressed preset in the URL fragment and do not send it to a server. Treat a share link like the preset itself: anyone with the link can read the look and its name and tags.

Choose a beat count for transitions and add looks to the playlist; its bar timing currently assumes four beats per bar. Sequential or random playback advances on detected beats, and random avoids consecutive repeats. Surprise and Mutate change only unlocked numeric controls within their allowed bounds. Use the lock beside a parameter to preserve it during variation. When safe mode is on, the final light limiter remains active throughout a transition.

Preset schema version 2 adds tags, palette and parameter locks. Version 1 scenes migrate automatically when imported or loaded from a share link. Files and links are validated and limited in size before rendering. Playlists are stored locally in browser storage; clearing site data removes the local library and playlist.

## Expressions

Choose **Expression** in any control's React to menu and enter a formula, such as `0.5 + bass * 0.3 * sin(time)` or `beat > 0.8 ? 1 : 0.2`. The expression gives the control's value directly; its output is clamped to that control's range. Invalid input stays in the editor, reports the error and uses the slider value. Division by zero and other non-finite results also fall back to the slider until the result is valid. A controller keyboard is available beside the field. Valid formulas are stored with presets and travel in files and share links; invalid saved formulas are rejected on load.

Signals are `bass`, `mid`, `treble`, `level`, `beat`, `beatPhase`, `kick`, `snare`, `hat`, `brightness`, `flux`, `bpm`, `bpmConfidence` and `time` (seconds). Reduced motion holds `time` at zero. Numbers support decimal and scientific notation. Operators include `+ - * / %`, powers `^` or `**`, comparisons `< <= > >= == !=`, logical `! && ||`, parentheses and `condition ? yes : no`; comparisons and logical operators return 0 or 1. Powers associate right to left, so `-2^2` is `-4`.

Functions are `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `log`, `log10`, `abs`, `floor`, `fract`, `noise`, `min`, `max`, `clamp`, `mix`, `step`, `smoothstep` and `pulse`. `noise(x)` is deterministic and returns a value from 0 up to 1; `pulse(phase, width)` returns 1 while the fractional phase is below the width, which is clamped to 0–1. `clamp(x, min, max)`, `mix(a, b, t)`, `step(edge, x)` and `smoothstep(edge0, edge1, x)` use those argument orders. Formulas are limited to 512 characters, 256 tokens and depth 32, with no loops, property access or access to globals. Expression-driven visuals always go through the final flash limiter, even when safe mode is off.

## MilkDrop import

Use **Import .milk** in Presets or drop a `.milk` file on the import area. Import your own files: Reverie ships no MilkDrop presets, and community presets may have their own licences. Files are limited to 256 KiB and 4,096 lines. The import report separates exact metadata, approximations and skipped features; review it before saving or sharing the look.

The importer maps supported zoom, rotation, warp, center, movement, decay and wave colour, scale and opacity settings to bounded Reverie controls. Supported frame equations become safe expressions; common MilkDrop comparison, conditional and math functions are translated. Attenuated signals use the available undamped bands. Same-frame temporary and `q` assignments can be substituted, but state carried across frames, unsupported functions and other equations are skipped. Supported per-pixel `dx`, `dy`, `zoom` and `rot` equations become a bounded, interpolated 8×8 feedback displacement mesh. Waves and shapes are approximated by spectrum and geometry layers; their original drawing styles may differ.

Only simple constant-colour and main-feedback-sampling shader bodies are translated to a shader layer. Other shaders, textures and unsupported settings are reported as skipped. Imported text is never executed as JavaScript or passed directly to a shader. The resulting preset goes through normal validation and always retains the final flash limiter, even with safe mode off and during transitions. Fidelity and performance vary by preset and device. For background on MilkDrop's variables and equations, see the [MilkDrop authoring guide](https://milkdrop.org/resources/preset-authoring).

## Shader layers

In Layers, add a shader and choose SDF shapes, beat-merging metaballs, a kaleidoscopic fractal or volumetric fog. Each is editable GLSL, with intensity, scale and motion controls that can be modulated. Apply compiles the draft in WebGL; errors are shown inline and the last working shader stays visible. Shaders are saved in preset files and share links. Source is limited to 8 KiB and treated as text, not script.

Write `void main()` and set `gl_FragColor`. Available uniforms are `uBass`, `uMid`, `uTreble`, `uLevel`, `uBeat`, `uBeatPhase`, `uBpm`, `uBpmConfidence`, `uKick`, `uSnare`, `uHat`, `uBrightness`, `uFlux`, `uTime`, `uResolution`, `uFeedback`, `uSteps`, `uIntensity`, `uScale` and `uMotion`. Feedback is the preceding limited output. For performance, preprocessor directives, while/do loops and output parameters are disabled. A shader may have one `for` loop, counting from zero to at most 48 and beginning `if (i >= uSteps) break;`; the quality tier sets the actual step limit.

Shader output always passes through the final flash limiter, including when safe mode is off. Sustained slow frames lower quality, and if the lowest tier remains slow, enabled shaders are disabled; enable them again to retry. This limits common overloads, but a graphics driver can still stall on an expensive shader or compilation. Performance varies with GPU and browser.

## Quality, safety and offline use

The Performance tab offers Battery saver, Balanced and Max as upper bounds. At startup Reverie checks WebGL 2 and device capabilities without collecting a GPU identity. The governor watches frame intervals: sustained slow frames lower render scale, particle count, sphere detail and, at the lowest tiers, post effects; sustained headroom raises the tier more slowly. It targets 60 fps, or 30 on a weak phone. Thermal throttling is inferred from falling frame rate; browsers do not expose device temperature. The target is not guaranteed on hardware that is too slow even at the lowest tier.

Photosensitivity safe mode is on every time the page opens. Its final-output limiter caps each linear-light channel's change to 0.12 per second, including during feedback, bloom and preset transitions; it limits large flashes to below three per second. Turning it off requires a separate confirmation and removes that final limit for ordinary synthetic visuals. Real-audio sources and performer actions retain the final cap. After a performer action, it stays on until effects have settled and safe mode is deliberately turned on and off again. Reduced-motion system preferences continue to suppress camera drift, deformation, particle movement and feedback warp.

After the first successful online visit to a production build, the browser can install Reverie from its menu and reopen its cached app shell and starter looks offline. The service worker caches only the app's own build assets, not audio files or share links. Browser support, secure contexts and installation UI vary. A screen wake lock is requested while the visualizer is visible and released when it is hidden; browsers may refuse or revoke it. WebGL 2 is required for visuals; controls remain available if it is missing.

## Sharing with your agent

Open **Controls → Agent** and start a shared session. Copy the Reverie agent prompt or the private link and give it only to your own agent. A fresh token is generated for each session; anyone with the link can operate its tools. Keep the link out of logs and stop sharing to disconnect it. The page shows agent activity, highlights affected controls, and offers undo. Scene replacement, preset selection for the crossfader, playlist loads, and browser/device actions require the person's acceptance in the panel; the agent has no approval tool.

The fragment link contains `&`, so quote it when using the client:

```sh
npx -y mcp-relay-client@0.5.1 "<share-link>" tools
```

The agent can inspect the scene and local presets, set bounded parameters and expressions, edit validated layers, perform, and propose preset or playlist changes. Audio measurements, including levels and beat summaries, are off by default for every source. After starting a source, turn on **Let my agent hear** beside the capture indicator to share its measurements; they can reveal when someone is present or speaking. Use a trusted click, tap, keyboard activation or the physical gamepad's A button. Some browsers may still require a click or tap for a microphone or shared tab. No pre-consent history is shared. Turning the switch off, stopping or changing the source, or ending the agent session revokes sharing. Audio itself is not sent. A new capture requires a new opt-in.

The agent can also propose an audio modulation graph. Review its nodes and output names in **Agent**, then accept or reject it. Outputs name the parameters shown by `reverie_get_scene`; while a real source runs, an accepted graph overrides ordinary modulation for those parameters, bounded to each parameter's range. Brightness and colour outputs must be marked as flashing and are additionally rate-limited; the final limiter stays active. The graph lasts for the current page and is not saved into presets. Safe mode and the final flash limiter cannot be changed through agent tools. File pickers, recording, downloads and browser permissions remain under the person's control.

The browser connects to the agent-integrations relay through same-origin `/agent-relay`; Vite proxies this path to `127.0.0.1:8787` in development and preview. Run the relay separately on loopback, for example `npx agent-integrations-relay --host 127.0.0.1 --port 8787`. The relay wire protocol uses a token in its request query; reverse proxies and access/error logs must omit or redact that query. Reverie's Vite proxy errors redact it. If the relay cannot be reached during Stop, the page disconnects locally and reports that the remote session must expire at the relay.

## Performing and outputs

The Performance tab has flash, strobe, camera cut, effect burst and freeze pads, plus hold, blackout, tap tempo and an A/B preset crossfader. Strobe is unavailable in safe mode; when enabled it runs at two cycles per second. Every performance action and crossfader movement keeps the final brightness cap active even if safe mode was turned off. Once a performance action is used, the cap remains active until effects have settled and safe mode is turned on and deliberately off again. This also means blackout and flash fade at the safe rate. Hold is momentary with a pointer or the left trigger; keyboard/A activation toggles it.

A standard gamepad maps X to flash, Y to burst, L3 to cut, R3 to freeze, LT to hold, RT to strobe, Menu to blackout, View to tap tempo and the left stick to the crossfader. Away from text fields, keyboard 1–5 trigger the pads, Space holds, K toggles blackout and T taps tempo. Tap at least twice to override the stand-in beat clock; clear the override to return file analysis to its estimated beat.

Web MIDI requires a supported browser, secure context and user permission. In Performance → MIDI learn, connect a device, choose a slider or pad, select Learn and move a knob or press a key. Mappings are saved locally and are restored after reconnecting the device; no SysEx or MIDI output is used.

Performance → Output and recording opens a visual-only pop-out that mirrors the rendered canvas for a second screen, downloads a PNG or records a clip. Recording includes the currently selected local file's audio when the browser supports media-element capture; otherwise it records visuals only and reports that limitation. Other sources record visuals only. The browser may block pop-ups, recording formats or autoplay; keep the main window visible because background tabs can throttle canvas updates. Clips stop after five minutes or 256 MB; changing the audio source during a recording can end its audio track. Raw audio and visuals are not sent to a server; opted-in measurements pass through the relay to your agent.

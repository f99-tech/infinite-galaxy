# Infinite Galaxy

A real-time, fully procedural 3D galaxy explorer in a single HTML file. It's built with Three.js, custom GLSL shaders and GPU (render-to-texture) simulation, and uses no external textures, models or audio.

**Try it live:** [the explorer](https://f99-tech.github.io/infinite-galaxy/infinite-galaxy.html) · [the AI comparison](https://f99-tech.github.io/infinite-galaxy/compare.html)

To run it locally, open `infinite-galaxy.html` through any local web server.

## What's in it

- **Seeded universes:** the same seed always builds the same galaxy. Share one with `?seed=12345`.
- **The main galaxy:** spiral arms, a bulge, dust lanes, pink star-forming regions, open and globular clusters, and differential rotation. Up to 16 million stars are generated entirely on the GPU.
- **Background universe:** spiral, elliptical and irregular galaxies, quasars with jets, a deep starfield and cosmic-web filaments.
- **Raymarched nebulae:** emission, reflection, dark and planetary shells.
- **Star systems you can fly into:** binaries, red giants, white dwarfs, pulsars and neutron stars. Planets can be rocky, gas giants, ice, lava, ocean or Earth-like with clouds and city lights. Systems also have atmospheres, ring shadows, eclipses, auroras, moons, asteroid belts, comets, fleets with warp jumps and a space station.
- **Supermassive black hole:** gravitational lensing, a Doppler-beamed accretion disk and jets. There's also a rare wormhole you can fly through.
- **Galaxy collision mode:** GPU N-body simulation with up to about 4 million stars.
- **Benchmark:** a fixed 60-second flight that reports average FPS, 1% lows and a GPU score, with a local leaderboard.
- **Other modes:** photo mode (depth of field, 2× PNG), cinematic autopilot and time control from paused up to 10,000×.
- **Quality and post-processing:** five quality presets plus custom settings and adaptive resolution. HDR with ACES tone mapping, bloom, lens flares, chromatic aberration, grain and vignette.
- **Interface:** a galaxy map, radar, discovery log and procedural sound.

## Controls

| Key | Action |
| --- | --- |
| Mouse drag | Look around (L toggles pointer lock) |
| W A S D · R F | Fly · up/down |
| Q / E | Roll |
| Shift · Space | Boost · warp |
| Click | Fly to the hovered object |
| O | Orbit the selected object |
| C · P · B · G | Cinematic · photo · benchmark · collision |
| M · H | Map · HUD |
| T · [ · ] | Pause · slower · faster |
| 1–5 | Quality low → insane |
| U · N | New universe · mute |
| Home · Esc | Galaxy overview · leave the current mode |

## Comparing with other AI builds

`compare.html` loads four versions of the same prompt side by side in tabs, all with the same seed, and runs only one at a time so frame rates are comparable:

- **Claude:** `infinite-galaxy.html` (this project)
- **File A, B, C:** the files in `compare/`, made from the same prompt by Gemini, ChatGPT and Grok. They're kept exactly as those assistants produced them.

Double-click a tab to rename it.

## Source layout

`infinite-galaxy.html` is generated from the parts in `parts/`. To rebuild it after editing a part, run `sh parts/build.sh`.

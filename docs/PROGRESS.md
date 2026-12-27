# Development log

For the agent who continues this work. Update it in every commit.

## Brief
A companion project to *Icebreaker*: third person, a storm instead of ice, the same mood (darkness, snow, wind), original models, a miniature feel. The reference is a snowy car park at night from a racing game: a high camera with a long lens, near-black blue-violet shadows, long shadows from local lamps, small warm accents. The owner's taste: very dark, only light sources glow; real textured models, not boxes. Do not use third-party assets without consent.

## Done
- [x] Gerstner waves, one table for physics and shader; rolling, slamming, drift; rocks and shore
- [x] Story: harbour → two reefs marked with buoys → trawler → tow line → home. A snapped line is not the end but another approach
- [x] Blender models: tug 9.6k triangles, trawler 7.5k, harbour with lighthouse 64k, rocks and buoy 8.8k
- [x] Sea with foam, wake map, searchlight shadows, lighthouse beam, flares, lightning, snow, spray, smoke
- [x] Scale-model effect: camera at 300 m with a narrow angle, a focus band that follows the tug, bokeh
- [x] One-handed controls, mouse, keyboard; sound; three quality levels with automatic reduction

## Checked
Chrome on a MacBook M1 Pro with phone emulation; the figures are printed by `scripts/edge.mjs` and `scripts/voyage.mjs`.
- 12 tests, 60 autopilot voyages: 5.7–9 min
- Full voyage in the browser at 390×844 and 1440×900 with a clean console; at most 42 draw calls and 262k triangles
- Frame at 390×844 ×3: p95 10 ms (high without throttling, mid with 4× CPU throttling)
- Published at https://ar1mi.github.io/storm/ (GitHub Pages, on every push to `main`): two full autopilot voyages there with a clean console, 1.8 MB download
- Sound: peak 0.88, below full scale; not judged by ear

## Not checked
A real phone and Safari, sound by ear, a playthrough by a person (the tow line was balanced with the autopilot).

## Pitfalls
- A particle in the last frame of its life: `(1 - a) ** 1.4` with a > 1 gives NaN and a white flash across the whole glow
- Foam stamps are mirrored in plan view, so the material needs `DoubleSide`
- Hide the interface with `visibility`, otherwise it catches focus and touches

## Next
- Check on a phone and adjust the `mid` level if needed
- Running along the waves feels weaker than cutting across them: a following wave could give a push
- The rowboats on the quay and the far slope are the simplest models

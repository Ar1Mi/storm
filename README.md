# Storm

**[Play in the browser](https://ar1mi.github.io/storm/)** (phone or computer, headphones recommended)

A miniature-style browser game. The small tug *Upryamy* ("Stubborn") heads out into a night snowstorm, finds a trawler that has lost power, gets a tow line across and brings it home to the lighthouse. A voyage takes 6–9 minutes, and you cannot lose. It is a companion to *Icebreaker*: the same mood, but in third person, seen from above like a scale model.

![The tug towing the trawler through the storm](docs/shots/tow.webp)

Built with Vite, TypeScript (strict), Three.js and WebGL2. There are no third-party assets. The in-game text is in Russian; all of it lives in `src/strings.ts`.

## Getting started

```bash
npm install
npm run dev -- --host   # on a phone, open the Network address
npm run build           # static build in dist, relative paths
npm test                # physics, chart, 60 autopilot voyages
```

Browser checks (require Chrome and a build served by `npm run preview` on port 4273):

```bash
node scripts/voyage.mjs          # full voyage at 8× speed in two sizes, console check
node scripts/edge.mjs            # touch, keyboard, pause, line snap, context loss, frame time
node scripts/look.mjs folder 'name=390x844:8:g.world.teleport(-420)'   # screenshot of any scene
```

Deployment: every push to `main` is built and published to GitHub Pages by `.github/workflows/pages.yml`.

## Controls

| | Phone | Computer |
|---|---|---|
| Move | drag anywhere, the tug heads that way | WASD, arrow keys or hold the mouse button |
| Searchlight | tap the sea or use a second finger | mouse |
| Zoom | — | wheel |
| Horn, pause | buttons | Space, Esc |

The tow line snaps when a wave jerks it. It turns red and starts ringing before it breaks, so easing off is enough to save it. After a snap you can come back and try again.

## Structure

- `src/config.ts`: every number, including waves (`SEA`), tug, tow line, route, camera, light, the scale-model effect (`MINIATURE`) and quality levels.
- `src/sim`: the world without graphics, 60 steps per second, reproducible by `seed`. `waves.ts` holds one wave table for both the physics and the shader, so the ships ride exactly the water you see.
- `src/render`: `seaSurface` (sea), `foam` (map of wakes and surf), `propMaterial` (ships, houses, rocks), `air` (snow, beams, spray, tow line), `post` (focus band, bokeh, grain), `stage` (scene and camera).
- `src/audio/engine.ts`: all sound is synthesised. `src/strings.ts`: all text.
- `tools`: the project's own models, written in Python for Blender: `tug`, `trawler`, `harbor`, `rocks`. Shared shapes and baking are in `tools/lib`.

Rebuilding a model (Blender 5, `cwebp` in PATH):

```bash
blender -b -P tools/tug/build.py                       # bake and write to src/assets
blender -b -P tools/tug/build.py -- --preview /tmp     # preview only
```

The searchlight position is stored twice: `LIGHT.spotLocal` in `src/config.ts` and `SPOT` in `tools/tug/tug.py`.

Debugging: `?debug=1` (teleport, autopilot, time acceleration), `&seed=5`, `&q=low|mid|high`.

Development log: [docs/PROGRESS.md](docs/PROGRESS.md).

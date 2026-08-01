# CARIOCA — Cidade Maravilhosa

A GTA-style open-world game set in Rio de Janeiro. Runs entirely in the browser.
Procedural world + curated CC0 assets: buildings, vehicles, roads, audio and the
baile-funk soundtrack are generated in code; characters (Quaternius, animated GLB),
palms/vegetation (Kenney) and PBR surface detail (ambientCG) are real assets vendored
under `assets/` (credits in `assets/CREDITS.md`). Three.js r170 (vendored).

![orla](screenshots/orla-golden.jpg)
![taxi](screenshots/taxi.jpg)

## Play

```bash
npm start          # or: python3 -m http.server 8777
# open http://localhost:8777 and click through the start screen
```

| Key | Action |
|---|---|
| WASD | Move / drive |
| Mouse | Look (click to lock pointer) |
| Shift | Sprint |
| Space | Jump / handbrake |
| E | Enter / exit vehicle |
| Left click | Shoot (on foot) |
| H | Horn |
| X | Cancel mission |

## The city

Copacabana beach with the Burle Marx wave calçadão · Christ the Redeemer on Corcovado ·
Sugarloaf with animated cable car · a favela climbing the morro · Lapa arches ·
a Maracanã-style stadium · downtown grid with 10 facade palettes · full day/night cycle
with a golden hour worth screenshotting.

![favela](screenshots/favela-cristo.jpg)

## Systems

- **Driving**: 7 vehicle types (sedan, hatch, taxi, bus, kombi, police, moto) with
  velocity-vector physics — natural handbrake drifts, mass-based collisions, body roll.
- **Wanted system**: 5 stars, police pursuit with BFS road pathing, sirens, ramming,
  evade timers. Cops shoot at 3★+.
- **Missions**: 7 missions — street races, deliveries ("a marmita virou!"), taxi fares,
  police survival. Portuguese flavor throughout.
- **Living city**: ~60 animated pedestrians (skinned GLB characters — beachgoers,
  Flamengo/Vasco colors), 16-car traffic following the road graph, panic reactions,
  money pickups. The player is a fully animated character with pistol poses
  (Idle_Gun / Run_Shoot), death animation, and a backstroke swim.
- **Audio**: fully synthesized Web Audio — engine notes per vehicle, two-tone sirens with
  doppler, ocean/seagull/cricket ambience by location and hour, and a sample-accurate
  baile-funk sequencer (tamborzão pattern) that intensifies with your wanted level.
- **HUD**: 1970s Rio-postcard deco — round minimap, wanted stars, animated money counter,
  speedometer with vintage license plate.

## Architecture

Nine systems (`src/*/`) built against `CONTRACT.md` — the interface law of the repo.
Systems never import each other; all interaction flows through the shared `game` object
and named events. `window.__game` is the debug hook.

Built end-to-end by Claude (Fable 5) multi-agent workflows: 8 parallel subsystem builders
with mandatory self-critique loops, an integration agent, a live Chrome playtest, and a
targeted fix round — 13 agents, ~2M tokens, one evening in Rio.

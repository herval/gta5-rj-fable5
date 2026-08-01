# CARIOCA — Architecture Contract (v2)

Open-world GTA-style game set in Rio de Janeiro. Three.js r170, ES modules.

v2 amendment: curated external assets (CC0/CC-BY, vendored under `assets/`, credits in
`assets/CREDITS.md`) are now allowed and preferred for meshes/textures where they beat the
procedural look. Audio remains 100% procedural. `main.js` preloads everything into
`game.assets` (an `AssetLibrary`, see `src/core/Assets.js`) BEFORE constructing systems, so
system constructors may use it synchronously:

```js
game.assets.model(name)        // → cloned THREE.Group | null (null ⇒ keep procedural fallback)
game.assets.skinned(name)      // → {root, clips} | null   (SkeletonUtils clone, animated chars)
game.assets.clips(name)        // → AnimationClip[]
game.assets.texture(name)      // → shared THREE.Texture | null
game.assets.tiled(name, rx, ry)// → cloned texture with own repeat
game.assets.envMap             // PMREM environment for scene.environment
```

Every system MUST keep working (procedural fallback) if an asset is missing.

**This file is LAW.** Every subsystem is built by a different author. If you deviate from an
interface here, the game breaks for everyone. Implement your side of every interface exactly.
You may add EXTRA methods/fields, never change or remove the ones specified.

## Ground rules

- `import * as THREE from 'three'` (import map points to `/vendor/three.module.js`, r170).
- Each subsystem lives in its own directory and NEVER imports from a sibling subsystem's
  directory. Cross-system interaction happens ONLY through the shared `game` object and events.
- Plain JavaScript (no TypeScript syntax). `package.json` has `"type": "module"` —
  verify each file parses with `node --check <file>`.
- World units are meters, +Y up. The world spans x,z ∈ [-1100, 1100].
- Performance: use `THREE.InstancedMesh` / merged geometry for anything repeated
  (buildings, windows, palms, peds, lamp posts). Target < 350 draw calls, 60fps on an M-series Mac.
- Every system class: `constructor(game)` does full setup synchronously; `update(dt, elapsed)`
  is called every frame (dt clamped to 0.05s). No async init.
- Never call `alert/confirm/prompt`. Log errors with `console.error`.

## The `game` object (constructed in src/main.js)

```js
game = {
  renderer,          // THREE.WebGLRenderer
  scene,             // THREE.Scene
  camera,            // THREE.PerspectiveCamera (Player system controls its transform)
  canvas,            // renderer.domElement
  input,             // Input        (core/Input.js — already written, see below)
  audio,             // AudioEngine  (audio/AudioEngine.js)
  fx,                // FX           (fx/FX.js)
  city,              // City         (world/City.js)
  vehicles,          // VehicleSystem(vehicles/VehicleSystem.js)
  player,            // Player       (player/Player.js)
  npcs,              // NPCSystem    (npcs/NPCSystem.js)
  missions,          // MissionSystem(missions/MissionSystem.js)
  hud,               // HUD          (hud/HUD.js)
  state: { health: 100, maxHealth: 100, money: 250, wanted: 0, timeOfDay: 10.5, paused: true, started: false },
  emit(name, detail),   // dispatch CustomEvent on internal bus
  on(name, fn),         // subscribe; fn receives `detail` directly (not the event)
}
```

Construction order (= update order): Input, AudioEngine, FX, City, VehicleSystem, Player,
NPCSystem, MissionSystem, HUD. Your constructor may use everything constructed BEFORE you;
anything after you exists only from the first `update` onward (guard with `if (this.game.player)`).

## Canonical events (game.emit / game.on)

- `shot-fired`   {origin:V3, direction:V3, hitPoint:V3|null, hitType:'ped'|'vehicle'|'building'|'none', target:any}
- `collision`    {vehicle, other:'vehicle'|'building'|'ped'|'water', speed:number, position:V3}  // speed m/s at impact
- `crime`        {severity:1|2, position:V3}      // 1 = hit ped/car, 2 = killed ped
- `ped-killed`   {position:V3}
- `wanted-changed` {level:0..5}
- `player-entered-vehicle` {vehicle} / `player-exited-vehicle` {vehicle}
- `money-changed` {amount, delta}
- `player-damaged` {amount} / `player-died` {} / `player-respawned` {}
- `mission-start` {mission} / `mission-complete` {mission, reward} / `mission-fail` {mission, reason}
- `pickup` {kind:'money'|'health', position:V3, value:number}
- `game-started` {}    // fired once when player clicks through the start screen

Emitters: Player emits shot-fired, player-damaged/died. VehicleSystem emits collision,
player-entered/exited-vehicle. NPCSystem emits crime, ped-killed, wanted-changed, pickup.
MissionSystem emits mission-*. main.js emits game-started. Anyone may listen to anything.

## core/Input.js (ALREADY WRITTEN — consume, don't reimplement)

```js
input.isDown(code)        // KeyboardEvent.code, e.g. 'KeyW', 'Space', 'ShiftLeft'
input.pressed(code)       // true only on the frame the key went down
input.mouse               // {dx, dy (per-frame, pointer-locked), buttons:Set<number>, wheel}
input.pointerLocked       // bool
```
Bindings (document in HUD): WASD move/drive · Mouse look · Shift sprint · Space jump/handbrake ·
E enter/exit vehicle · H horn · Left-click shoot (on foot) · T change camera zoom? (optional) ·
R respawn vehicle flip (optional).

## City — world/City.js (`export class City`)

Builds ALL static world: terrain, ocean mesh, roads, sidewalks, buildings, favela, landmarks
(Christ the Redeemer on Corcovado hill in the west, Sugarloaf with cable car in the NE,
Copacabana beach + iconic black/white wave calçadão along the east, Maracanã-style stadium north),
palms, lamp posts, beach kiosks. Rio color palette, colorful favela boxes on hillside.

Required API:
```js
city.getGroundHeight(x, z)        // → y of walkable/drivable surface. Water areas return < -0.5.
city.isWater(x, z)                // → bool
city.queryObstacles(x, z, radius) // → [{minX,maxX,minZ,maxZ,height}] static AABBs near point (spatial hash!)
city.roadGraph                    // {nodes:[{id,x,z}], edges:[[i,j],...], neighbors(id)→[ids]}
city.nearestRoadNode(x, z)        // → node
city.landmarks                    // {cristo:{x,y,z,name}, paoDeAcucar:{...}, maracana:{...}, praia:{...}, favela:{...}}
city.spawn                       // {player:{x,z,heading}, vehicles:[{x,z,heading} × ≥14], missionSpots:[{x,z,name} × ≥8]}
city.minimap                      // {canvas:512×512 pre-drawn schematic (roads/water/parks/landmarks), worldToMap(x,z)→{u,v}}
city.setNightMode(t)              // t 0..1 — building windows glow, lamp posts on
city.oceanMesh                    // Mesh with ShaderMaterial exposing material.uniforms.uTime (FX animates)
```
Roads: coastal avenue along the beach + downtown grid + winding favela/hill roads, ~14m wide,
slightly darker asphalt with white dashed center lines (procedural canvas texture ok).
Sidewalks walkable. `roadGraph` nodes on lane centers, spacing ≤ 60m, ALL connected (one component).

## VehicleSystem — vehicles/VehicleSystem.js (`export class VehicleSystem`)

Procedural low-poly-but-handsome vehicles: 'sedan','hatch','taxi' (yellow Rio taxi),'bus',
'kombi','police','moto'. Physics integrated HERE for every vehicle from its `controls`:

```js
vehicles.spawn(type, x, z, heading) // → Vehicle (adds to scene + list)
vehicles.remove(vehicle)
vehicles.list                       // Vehicle[]
vehicles.playerVehicle              // Vehicle|null
vehicles.tryEnter(pos)              // nearest free vehicle ≤ 3.5m → seats player (driver='player'), else null
vehicles.exitPlayer()               // → {x,z} safe curbside position; clears playerVehicle

Vehicle = {
  id, type, group:THREE.Group, position:V3 (=== group.position), heading:number (rad, 0 = +Z),
  speed:number (m/s, signed), health:100, maxSpeed, driver:null|'player'|'ai',
  controls: {throttle:-1..1, steer:-1..1, brake:0..1, handbrake:false},   // AI/police write here
  horn(), applyDamage(n), wheels:[Mesh...],  // wheels spin/steer visually
}
```
When `driver==='player'`, VehicleSystem maps input → controls (W/S throttle, A/D steer,
Space handbrake, H horn). Speed-sensitive steering, mild drift on handbrake, collision vs
`city.queryObstacles` + vehicle-vs-vehicle (circle test ok) → bounce, damage, `collision` event,
crash audio via `game.audio.play`. Engine audio: `audio.createEngine/setEngine/removeEngine`
for every moving vehicle (rpm from |speed|/maxSpeed + throttle). Driving into `city.isWater`
= splash + vehicle disabled. Smoke when health low; at 0 the vehicle burns (FX-ish simple),
ejects/damages the player.

## Player — player/Player.js (`export class Player`)

Procedural articulated character (capsule+limbs, carioca beach outfit, walk/run animation via
code — swinging limbs). Third-person camera WITH pointer lock orbit + shoulder offset + smart
zoom (wall clip avoidance optional). On-foot: WASD relative to camera, sprint, jump, gravity,
collision vs obstacles + `getGroundHeight`. Enter/exit vehicles with E (delegates to
`vehicles.tryEnter/exitPlayer`; hides own mesh while driving; camera follows vehicle, wider FOV
at speed). Left-click: pistol raycast (tracer line + muzzle flash + `audio.play('gunshot')`),
emits `shot-fired` with what it hit (raycast peds via `npcs.rayHitPed(origin, dir)` if available,
vehicles via their groups, else buildings). `player.position` (V3), `player.heading`,
`player.inVehicle` (Vehicle|null), `player.takeDamage(n, src)`, death → `player-died`,
respawn after 4s at nearest spawn with money penalty → `player-respawned`.
Swimming: in water, slow paddle, health drains slowly.

## NPCSystem — npcs/NPCSystem.js (`export class NPCSystem`)

- ~60 pedestrians near player (instanced or cheap skinned boxes with limb swing, varied
  Rio-ish colors incl. beachgoers), wander sidewalks between road-adjacent points, flee from
  gunshots/near-misses ('shot-fired','collision'), die on hit (crumple + fade, drop money
  pickup sometimes) → `ped-killed`, `crime`.
- Traffic: ~16 civilian vehicles near player via `vehicles.spawn`, drive the `roadGraph`
  (write into `vehicle.controls`), brake behind obstacles/player, despawn >400m, horn when blocked.
- Wanted system OWNED here: listens to `crime` events, sets `game.state.wanted` 0..5,
  emits `wanted-changed`. Police cars ('police' type) spawn & chase (siren audio via
  audio.startSiren/updateSiren/stopSiren), ram player, cops shoot on foot at wanted ≥3
  (damage ticks with distance falloff). Evade: >160m from all police for 22s drops one star.
- `npcs.rayHitPed(origin, direction, maxDist)` → {ped, point} | null (for player shooting).
- Money pickups: floating spinning $ that the player walks over → `pickup`, `money-changed`.

## AudioEngine — audio/AudioEngine.js (`export class AudioEngine`)

100% Web Audio API synthesis (NO samples). Master limiter. Positional: pan+distance from
listener (set from camera each frame by main.js calling `audio.setListener(camera)`).

```js
audio.resume()                       // on first user gesture
audio.setListener(camera)
audio.play(name, {position?, volume?, rate?})   // one-shots, unknown name → warn once, no throw
  // names: gunshot, crash_soft, crash_hard, horn, door_open, door_close, footstep,
  //        pickup_money, mission_start, mission_complete, mission_fail, punch, splash,
  //        police_blip, seagull, jump, land, ricochet, explosion, heal, scream, whistle, checkpoint
audio.createEngine(id) / setEngine(id, {rpm:0..1, throttle:0..1, volume:0..1, position:V3}) / removeEngine(id)
audio.startSiren(id, pos) / updateSiren(id, pos) / stopSiren(id)
audio.startAmbience() / setAmbienceContext({x, z, distToOcean, timeOfDay, inVehicle})
  // ocean waves (filtered noise swells) louder near beach, seagulls by day, crickets+distant
  // city rumble at night, wind on hills
audio.startMusic() / stopMusic() / setMusicIntensity(0..1)
  // PROCEDURAL BAILE-FUNK/SAMBA hybrid: synthesized surdo (sine drops), tamborim/rim clicks,
  // shaker (noise bursts), agogô two-tone, syncopated 808-ish bassline; intensity adds layers
  // + tempo push when wanted level high. Pattern-sequenced with lookahead scheduler.
```

## MissionSystem — missions/MissionSystem.js (`export class MissionSystem`)

Glowing markers at `city.spawn.missionSpots`. Walk/drive in → mission starts. ≥5 missions,
≥3 types: RACE (timed checkpoints along roadGraph), DELIVERY ("leve a marmita" to a landmark
before it gets cold), TAXI fare (pick ped, drop at target), RAMPAGE-lite optional. Portuguese
flavor in titles ("Corrida no Aterro", "Entrega em Copacabana"). Rewards money.
`missions.active` → {title, objective, targetPos:V3|null, timeLeft:number|null} | null.
Target marker in world + data for HUD blip. Fail on death/timeout.

## HUD — hud/HUD.js (`export class HUD`)

DOM overlay inside `#hud` (already in index.html) + CSS injected via <style>. Distinctive
tropical-deco aesthetic (think 1970s Rio postcard: warm sunset palette, bold condensed type —
font stack 'Futura', 'Avenir Next Condensed', 'Arial Narrow Bold'; NOT generic dashboard gray).
- Minimap 200px round (bottom-left): draws `city.minimap.canvas` cropped around player,
  player arrow, mission blip, police blips at wanted>0. North-up ok.
- Health bar, money (animates on change), wanted stars (1-5, pulse on raise).
- Mission panel (title/objective/timer) top-right; toast queue `hud.toast(text)`;
  contextual prompt `hud.prompt(text|null)` ("E — entrar no carro").
- Speedometer km/h + vehicle name plate while driving. Damage vignette on hit. Death screen
  ("VOCÊ MORREU" ... respawning). Controls cheat-sheet on first spawn, fades out.

## FX — fx/FX.js (`export class FX`)

Owns lighting + atmosphere: sky (big gradient dome w/ sun disc + stars at night), day/night
cycle driving `game.state.timeOfDay` (full cycle ≈ 10 real minutes, start 10:30 golden),
directional sun/moon light + tight shadow frustum following player, hemisphere fill, fog color
matched to sky, golden-hour tint. Calls `city.setNightMode(t)` and animates
`city.oceanMesh.material.uniforms.uTime`. Particles: muzzle flash, crash sparks, tire dust at
drift, blood-lite puff (tasteful), splash, money sparkle — listens to events. Heat shimmer /
bloom-ish sprite for sun ok. Keep it cheap (Points/instanced sprites).

## index.html / src/main.js (ALREADY WRITTEN — do not modify)

main.js constructs everything in order, runs the clamped-dt loop, calls
`audio.setListener(camera)` + `audio.setAmbienceContext(...)` each frame, handles start
overlay click → `audio.resume()` + pointer lock + `game-started` + `startAmbience/startMusic`,
handles resize, and wraps each system's update in try/catch (an error logs loudly but
doesn't kill the loop — check the console!).

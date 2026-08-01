import * as THREE from 'three';
import { Input } from './core/Input.js';
import { AssetLibrary } from './core/Assets.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { FX } from './fx/FX.js';
import { City } from './world/City.js';
import { VehicleSystem } from './vehicles/VehicleSystem.js';
import { Player } from './player/Player.js';
import { NPCSystem } from './npcs/NPCSystem.js';
import { MissionSystem } from './missions/MissionSystem.js';
import { HUD } from './hud/HUD.js';

const bus = new EventTarget();

const game = {
  renderer: null,
  scene: null,
  camera: null,
  canvas: null,
  input: null,
  audio: null,
  fx: null,
  city: null,
  vehicles: null,
  player: null,
  npcs: null,
  missions: null,
  hud: null,
  state: { health: 100, maxHealth: 100, money: 250, wanted: 0, timeOfDay: 10.5, paused: true, started: false },
  emit(name, detail) { bus.dispatchEvent(new CustomEvent(name, { detail })); },
  on(name, fn) { bus.addEventListener(name, (e) => fn(e.detail)); },
};
window.__game = game; // debugging hook

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('app').appendChild(renderer.domElement);

game.renderer = renderer;
game.canvas = renderer.domElement;
game.scene = new THREE.Scene();
game.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 3200);
game.camera.position.set(0, 40, 60);

const SYSTEMS = [
  ['input', Input],
  ['audio', AudioEngine],
  ['fx', FX],
  ['city', City],
  ['vehicles', VehicleSystem],
  ['player', Player],
  ['npcs', NPCSystem],
  ['missions', MissionSystem],
  ['hud', HUD],
];

// ---- asset preload (GLB models, PBR textures, HDRI) ---------------------
const loadingEl = document.querySelector('#start .loading');
game.assets = new AssetLibrary();
try {
  await game.assets.loadAll((p) => {
    if (loadingEl) loadingEl.textContent = `carregando o Rio… ${Math.round(p * 100)}%`;
  });
  game.assets.buildEnv(renderer);
} catch (err) {
  console.error('[CARIOCA] asset preload failed, using procedural fallbacks:', err);
}

const broken = new Set();
for (const [key, Ctor] of SYSTEMS) {
  try {
    game[key] = new Ctor(game);
  } catch (err) {
    console.error(`[CARIOCA] system "${key}" failed to construct:`, err);
    broken.add(key);
  }
}

// ---- start screen -------------------------------------------------------
const startEl = document.getElementById('start');
startEl.classList.add('ready');
startEl.addEventListener('click', () => {
  if (game.state.started) return;
  game.state.started = true;
  game.state.paused = false;
  startEl.style.transition = 'opacity .8s ease';
  startEl.style.opacity = '0';
  setTimeout(() => startEl.remove(), 850);
  try { game.audio.resume(); } catch (e) { console.error(e); }
  try { game.audio.startAmbience(); } catch (e) { console.error(e); }
  try { game.audio.startMusic(); } catch (e) { console.error(e); }
  try { game.canvas.requestPointerLock()?.catch?.(() => {}); } catch (e) { /* pointer lock unavailable */ }
  game.emit('game-started', {});
});
// re-acquire pointer lock on click after e.g. pressing Esc
game.canvas.addEventListener('click', () => {
  if (game.state.started && !game.input.pointerLocked) {
    try { game.canvas.requestPointerLock()?.catch?.(() => {}); } catch (e) { /* ignore */ }
  }
});

window.addEventListener('resize', () => {
  game.camera.aspect = window.innerWidth / window.innerHeight;
  game.camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- main loop ----------------------------------------------------------
const clock = new THREE.Clock();
let elapsed = 0;
const errLogged = new Set();

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  game.input.beginFrame();

  if (!game.state.paused) {
    for (const [key] of SYSTEMS) {
      if (key === 'input' || broken.has(key)) continue;
      try {
        game[key].update(dt, elapsed);
      } catch (err) {
        if (!errLogged.has(key)) {
          errLogged.add(key);
          console.error(`[CARIOCA] system "${key}" update() threw (logging once):`, err);
        }
      }
    }
    try {
      game.audio.setListener(game.camera);
      const p = game.player?.position;
      if (p) {
        game.audio.setAmbienceContext({
          x: p.x, z: p.z,
          distToOcean: Math.max(0, 700 - p.x),
          timeOfDay: game.state.timeOfDay,
          inVehicle: !!game.player.inVehicle,
        });
      }
    } catch (err) {
      if (!errLogged.has('audio-ctx')) { errLogged.add('audio-ctx'); console.error(err); }
    }
  }

  if (game.fx && typeof game.fx.render === 'function') {
    try { game.fx.render(dt); } catch (err) {
      if (!errLogged.has('fx-render')) { errLogged.add('fx-render'); console.error('[CARIOCA] fx.render threw, falling back:', err); }
      renderer.render(game.scene, game.camera);
    }
  } else {
    renderer.render(game.scene, game.camera);
  }
  game.input.endFrame();
}
tick();

console.log('%cCARIOCA — bem-vindo ao Rio', 'font-size:16px; color:#ff9a3d; font-weight:bold');

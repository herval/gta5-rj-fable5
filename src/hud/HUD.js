// CARIOCA — HUD. The game's graphic identity: 1970s Rio postcard tropical-deco.
// DOM overlay inside #hud. Owns: minimap, vitals, wanted stars, mission panel,
// speedometer, toasts, contextual prompt, damage vignette, death screen and the
// first-spawn controls card. Everything pointer-events: none, transform/opacity
// animations only, minimap capped at 30 Hz.

import { injectHudStyles } from './theme.js';
import { el, animate } from './dom.js';
import { Minimap } from './Minimap.js';
import { Vitals } from './Vitals.js';
import { WantedStars } from './WantedStars.js';
import { MissionPanel } from './MissionPanel.js';
import { Speedometer } from './Speedometer.js';

const TOAST_MS = 2500;
const TOAST_MAX_QUEUE = 6;
const CONTROLS_FADE_S = 12;
const PROMPT_SCAN_INTERVAL = 0.25;
const MISSION_PROMPT_DIST_SQ = 18 * 18;

// keycap detection for prompts like "E — entrar no táxi"
const KEY_RE = /^\s*([A-Za-zÀ-ú0-9]{1,7})\s*(?:—|–|-)\s+(.+)$/;
const KEY_WORDS = new Set([
  'WASD', 'SHIFT', 'SPACE', 'ESPAÇO', 'ESPACO', 'CTRL', 'TAB', 'ESC', 'ENTER',
  'CLIQUE', 'CLICK', 'MOUSE', 'SETAS',
]);

export class HUD {
  constructor(game) {
    this.game = game;
    injectHudStyles();

    let root = document.getElementById('hud');
    if (!root) {
      root = document.createElement('div');
      root.id = 'hud';
      root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:10;';
      document.body.appendChild(root);
    }
    this.root = root;

    // ---- build (DOM order = paint order) ----
    el('div', 'cq-grain', root);
    this.vitals = new Vitals(game, root);
    this._buildControlsCard(root);
    this.wanted = new WantedStars(game, root);
    this.mission = new MissionPanel(game, root);
    this.speedo = new Speedometer(game, root);
    this.minimap = new Minimap(game, root);

    this.toastsEl = el('div', 'cq-toasts', root);

    this.promptEl = el('div', 'cq-prompt', root);
    this.promptKey = el('span', 'cq-key', this.promptEl);
    this.promptLabel = el('span', 'cq-prompt-label', this.promptEl);

    this.vignette = el('div', 'cq-vignette', root);
    this.lowhp = el('div', 'cq-lowhp', root);

    this.death = el('div', 'cq-death', root);
    el('div', 'cq-death-title', this.death, 'Você Morreu');
    el('div', 'cq-death-sub', this.death, 'o Rio te espera de volta…');

    // ---- state ----
    this._live = false;
    this._toastQ = [];
    this._toastBusy = false;
    this._externalPrompt = null;
    this._autoPrompt = null;
    this._promptText = null;
    this._promptMission = false;
    this._scanT = PROMPT_SCAN_INTERVAL;
    this._vig = 0;
    this._vigShown = 0;
    this._lowhpOn = false;
    this._dead = false;
    this._deadT = 0;
    this._controlsDone = false;
    this._controlsT = 0;
    this._errs = new Set();

    // ---- events (all payloads treated as optional) ----
    game.on('game-started', () => {
      this._goLive();
      this.toast('Bem-vindo à Cidade Maravilhosa');
    });
    game.on('player-damaged', (d) => {
      const amt = typeof d?.amount === 'number' ? d.amount : 8;
      this._vig = Math.min(1, this._vig * 0.55 + 0.28 + amt / 70);
    });
    game.on('player-died', () => {
      this._dead = true;
      this._deadT = 0;
      this.death.classList.add('on');
    });
    game.on('player-respawned', () => {
      this._hideDeath();
      this.toast('De pé, malandro — o Rio não espera');
    });
    game.on('player-entered-vehicle', () => this._dismissControls());
  }

  // ======================= public API (contract) ==========================

  toast(text) {
    if (text == null) return;
    const s = String(text);
    if (!s) return;
    if (this._toastQ.length >= TOAST_MAX_QUEUE) this._toastQ.shift();
    this._toastQ.push(s);
    if (!this._toastBusy) this._nextToast();
  }

  prompt(text) {
    this._externalPrompt = text == null || text === '' ? null : String(text);
  }

  // ======================= frame update ====================================

  update(dt, elapsed) {
    const st = this.game.state || {};

    if (!this._live && st.started) this._goLive();

    try { this.vitals.update(dt, st); } catch (e) { this._err('vitals', e); }
    try { this.wanted.update(dt, st); } catch (e) { this._err('wanted', e); }
    try { this.mission.update(dt, this.game.missions?.active); } catch (e) { this._err('mission', e); }
    try { this.speedo.update(dt, this.game); } catch (e) { this._err('speedo', e); }
    try { this.minimap.update(dt, elapsed); } catch (e) { this._err('minimap', e); }
    try { this._updatePrompt(dt); } catch (e) { this._err('prompt', e); }
    this._updateVignette(dt, st);
    this._updateControls(dt, st);
    this._updateDeath(dt, st);
  }

  // ======================= internals =======================================

  _err(key, e) {
    if (this._errs.has(key)) return;
    this._errs.add(key);
    console.error('[HUD] ' + key + ' failed:', e);
  }

  _goLive() {
    if (this._live) return;
    this._live = true;
    this.root.classList.add('cq-live');
  }

  // ---- toasts ----
  _nextToast() {
    const s = this._toastQ.shift();
    if (!s) { this._toastBusy = false; return; }
    this._toastBusy = true;
    const t = el('div', 'cq-toast', this.toastsEl, s);
    animate(t,
      [{ opacity: 0, transform: 'translateY(14px) scale(.94)' }, { opacity: 1, transform: 'none' }],
      { duration: 260, easing: 'cubic-bezier(.2,1.4,.3,1)' });
    setTimeout(() => {
      const out = animate(t,
        [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-10px)' }],
        { duration: 280, easing: 'ease-in', fill: 'forwards' });
      const done = () => { t.remove(); this._nextToast(); };
      if (out) out.onfinish = done;
      else done();
    }, TOAST_MS);
  }

  // ---- contextual prompt (external > mission-marker proximity) ----
  _updatePrompt(dt) {
    this._scanT += dt;
    if (this._scanT >= PROMPT_SCAN_INTERVAL) {
      this._scanT = 0;
      this._autoPrompt = this._scanMissionSpots();
    }
    if (this._dead) { this._setPrompt(null, false); return; }
    const ext = this._externalPrompt;
    if (ext) this._setPrompt(ext, false);
    else this._setPrompt(this._autoPrompt, true);
  }

  _scanMissionSpots() {
    const g = this.game;
    if (g.missions?.active) return null;
    const spots = g.city?.spawn?.missionSpots;
    const p = g.player?.position;
    if (!spots || !spots.length || !p) return null;
    let best = null;
    let bestD = MISSION_PROMPT_DIST_SQ;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (!s) continue;
      const dx = s.x - p.x;
      const dz = s.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = s; }
    }
    if (!best) return null;
    return '✦ ' + (best.name ? String(best.name) : 'Missão');
  }

  _setPrompt(text, isMission) {
    if (text === this._promptText && isMission === this._promptMission) return;
    this._promptText = text;
    this._promptMission = isMission;
    if (!text) {
      this.promptEl.classList.remove('on');
      return;
    }
    let key = null;
    let label = text;
    const m = KEY_RE.exec(text);
    if (m) {
      const k = m[1].toUpperCase();
      if (k.length === 1 || KEY_WORDS.has(k)) { key = k; label = m[2]; }
    }
    if (key) this.promptKey.textContent = key;
    this.promptLabel.textContent = label;
    this.promptEl.classList.toggle('haskey', !!key);
    this.promptEl.classList.toggle('mission', !!isMission);
    this.promptEl.classList.add('on');
  }

  // ---- damage vignette + low-hp heartbeat ----
  _updateVignette(dt, st) {
    if (this._vig > 0) {
      this._vig = Math.max(0, this._vig - dt * 1.15);
    }
    const shown = this._dead ? 0 : this._vig;
    if (Math.abs(shown - this._vigShown) > 0.01) {
      this._vigShown = shown;
      this.vignette.style.opacity = shown.toFixed(2);
    }
    const maxH = st.maxHealth > 0 ? st.maxHealth : 100;
    const low = !this._dead && st.health > 0 && st.health / maxH < 0.25;
    if (low !== this._lowhpOn) {
      this._lowhpOn = low;
      this.lowhp.classList.toggle('on', low);
    }
  }

  // ---- death overlay (event-driven, with defensive resync) ----
  _updateDeath(dt, st) {
    if (!this._dead) return;
    this._deadT += dt;
    if (this._deadT > 2 && st.health > 0) this._hideDeath();  // missed respawn event
  }

  _hideDeath() {
    if (!this._dead) return;
    this._dead = false;
    this._vig = 0;
    this.death.classList.remove('on');
  }

  // ---- first-spawn controls card ----
  _buildControlsCard(root) {
    const card = el('div', 'cq-controls cq-panel cq-in', root);
    el('div', 'cq-ribbon', card);
    el('div', 'cq-label', card, 'Controles');
    const rows = [
      ['WASD', 'mover · dirigir'],
      ['MOUSE', 'olhar'],
      ['E', 'entrar / sair'],
      ['SHIFT', 'correr'],
      ['ESPAÇO', 'pular · freio de mão'],
      ['CLIQUE', 'atirar'],
      ['H', 'buzina'],
    ];
    for (let i = 0; i < rows.length; i++) {
      const row = el('div', 'cq-controls-row', card);
      el('span', 'cq-key', row, rows[i][0]);
      el('span', 'cq-controls-desc', row, rows[i][1]);
    }
    this.controlsCard = card;
  }

  _updateControls(dt, st) {
    if (this._controlsDone || !st.started) return;
    this._controlsT += dt;
    if (this._controlsT >= CONTROLS_FADE_S) this._dismissControls();
  }

  _dismissControls() {
    if (this._controlsDone) return;
    this._controlsDone = true;
    this.controlsCard.classList.add('off');
  }
}

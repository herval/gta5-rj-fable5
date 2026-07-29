// CARIOCA HUD — round minimap, bottom-left. Crops city.minimap.canvas around the
// player, north-up, with a rotating player arrow, pulsing mission blip, police
// blips at wanted > 0 and landmark dots. Redraws at 30 Hz max.

import { el } from './dom.js';

const TWO_PI = Math.PI * 2;
const REDRAW_INTERVAL = 1 / 30;
const SEA_BG = '#0a3540';

export class Minimap {
  constructor(game, root) {
    this.game = game;
    this.size = 200;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.wrap = el('div', 'cq-minimap cq-in', root);
    this.canvas = el('canvas', '', this.wrap);
    this.canvas.width = this.canvas.height = this.size * this.dpr;
    el('div', 'cq-minimap-ring', this.wrap);
    el('div', 'cq-minimap-n', this.wrap, 'N');
    this.ctx = this.canvas.getContext('2d');

    // meters from center to edge of the round viewport (lerped: zooms out driving)
    this.viewRadius = 190;
    this._targetRadius = 190;

    this._acc = REDRAW_INTERVAL;   // draw immediately on first update
    this._landmarks = null;
    this._errOnce = false;

    // reused projection state — no per-frame allocation
    this._m = { ok: false, cx: 0, cy: 0, mul: 1, mulV: 1, scale: 1, half: 0, xSign: 1, zSign: 1 };
    this._sx = 0;
    this._sy = 0;
  }

  update(dt, elapsed) {
    this._targetRadius = this.game.player?.inVehicle ? 300 : 190;
    this.viewRadius += (this._targetRadius - this.viewRadius) * Math.min(1, dt * 2.2);

    this._acc += dt;
    if (this._acc < REDRAW_INTERVAL) return;
    this._acc = 0;
    try {
      this._redraw(elapsed);
    } catch (e) {
      if (!this._errOnce) { this._errOnce = true; console.error('[HUD] minimap redraw failed:', e); }
    }
  }

  // ---- drawing ------------------------------------------------------------

  _redraw(t) {
    const ctx = this.ctx;
    const S = this.size * this.dpr;
    const half = S / 2;
    const g = this.game;
    const player = g.player;
    const px = player?.position?.x ?? 0;
    const pz = player?.position?.z ?? 0;

    ctx.fillStyle = SEA_BG;
    ctx.fillRect(0, 0, S, S);

    const m = this._m;
    m.ok = false;
    m.half = half;

    const mm = g.city?.minimap;
    if (mm && mm.canvas && typeof mm.worldToMap === 'function') {
      this._drawMapCrop(mm, px, pz, S, half);
    } else {
      this._drawFallback(S, half, t);
    }

    if (m.ok) {
      this._drawLandmarks();
      this._drawMissionBlip(t);
      this._drawPoliceBlips(t);
    }

    this._drawPlayerArrow(player);
  }

  _drawMapCrop(mm, px, pz, S, half) {
    const src = mm.canvas;
    const w = src.width || 512;
    const h = src.height || 512;
    const m = this._m;

    const a = mm.worldToMap(0, 0);
    const b = mm.worldToMap(100, 0);
    const c = mm.worldToMap(0, 100);
    if (!a || !isFinite(a.u) || !isFinite(a.v) || !b || !c) return;

    // Detect normalized (0..1) vs pixel-space coordinates.
    const norm = Math.abs(a.u) <= 2 && Math.abs(a.v) <= 2 && Math.abs(b.u) <= 2;
    m.mul = norm ? w : 1;
    m.mulV = norm ? h : 1;

    const ax = a.u * m.mul, ay = a.v * m.mulV;
    const bx = b.u * m.mul;
    const cy = c.v * m.mulV;
    const pxPerMeterU = Math.abs(bx - ax) / 100 || (w / 2200);
    const pxPerMeterV = Math.abs(cy - ay) / 100 || pxPerMeterU;
    m.xSign = (bx - ax) >= 0 ? 1 : -1;
    m.zSign = (cy - ay) >= 0 ? 1 : -1;

    const p = mm.worldToMap(px, pz);
    if (!p || !isFinite(p.u)) return;
    m.cx = p.u * m.mul;
    m.cy = p.v * m.mulV;

    const srcR = Math.max(4, this.viewRadius * (pxPerMeterU + pxPerMeterV) * 0.5);
    m.scale = S / (srcR * 2);
    m.ok = true;

    // Clamp source rect to map bounds, shifting the destination to match —
    // avoids drawImage edge distortion when the player nears the world border.
    let sx = m.cx - srcR, sy = m.cy - srcR;
    let sw = srcR * 2, sh = srcR * 2;
    let dx = 0, dy = 0;
    if (sx < 0) { dx = -sx * m.scale; sw += sx; sx = 0; }
    if (sy < 0) { dy = -sy * m.scale; sh += sy; sy = 0; }
    if (sx + sw > w) sw = w - sx;
    if (sy + sh > h) sh = h - sy;
    if (sw > 0 && sh > 0) {
      const ctx = this.ctx;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(src, sx, sy, sw, sh, dx, dy, sw * m.scale, sh * m.scale);
    }
  }

  _drawFallback(S, half, t) {
    // No city yet — draw a calm radar so the HUD never looks broken.
    const ctx = this.ctx;
    const s = this.dpr;
    ctx.strokeStyle = 'rgba(245,230,200,.14)';
    ctx.lineWidth = s;
    for (let r = half * 0.3; r < half; r += half * 0.3) {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, TWO_PI);
      ctx.stroke();
    }
    const sweep = (t * 0.9) % TWO_PI;
    ctx.strokeStyle = 'rgba(255,154,61,.35)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(half, half);
    ctx.lineTo(half + Math.cos(sweep) * half, half + Math.sin(sweep) * half);
    ctx.stroke();
  }

  // Projects world (x,z) into canvas px; result in this._sx/_sy. Returns false if unmappable.
  _project(wx, wz) {
    const m = this._m;
    if (!m.ok) return false;
    const mm = this.game.city?.minimap;
    if (!mm) return false;
    const q = mm.worldToMap(wx, wz);
    if (!q || !isFinite(q.u)) return false;
    this._sx = (q.u * m.mul - m.cx) * m.scale + m.half;
    this._sy = (q.v * m.mulV - m.cy) * m.scale + m.half;
    return true;
  }

  // Clamps _sx/_sy to the round viewport edge. Returns true if it was outside.
  _clampToEdge(margin) {
    const half = this._m.half;
    const dx = this._sx - half;
    const dy = this._sy - half;
    const d = Math.sqrt(dx * dx + dy * dy);
    const max = half - margin;
    if (d > max) {
      const k = max / d;
      this._sx = half + dx * k;
      this._sy = half + dy * k;
      return true;
    }
    return false;
  }

  _dot(x, y, r, fill, stroke, strokeW) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = strokeW || this.dpr;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  _drawLandmarks() {
    const city = this.game.city;
    if (!this._landmarks && city?.landmarks) {
      const arr = [];
      const lm = city.landmarks;
      for (const k in lm) {
        const v = lm[k];
        if (v && isFinite(v.x) && isFinite(v.z)) arr.push(v);
      }
      this._landmarks = arr;
    }
    const list = this._landmarks;
    if (!list) return;
    const s = this.dpr;
    for (let i = 0; i < list.length; i++) {
      if (!this._project(list[i].x, list[i].z)) continue;
      if (this._clampToEdge(10 * s)) continue;   // only draw landmarks inside the view
      this._dot(this._sx, this._sy, 2.4 * s, 'rgba(245,230,200,.9)', 'rgba(20,16,11,.6)');
    }
  }

  _drawMissionBlip(t) {
    const target = this.game.missions?.active?.targetPos;
    if (!target || !isFinite(target.x)) return;
    if (!this._project(target.x, target.z)) return;
    this._clampToEdge(11 * this.dpr);
    const s = this.dpr;
    const ctx = this.ctx;
    const pulse = 0.5 + 0.5 * Math.sin(t * 5.5);
    // expanding halo
    ctx.beginPath();
    ctx.arc(this._sx, this._sy, (5 + pulse * 5) * s, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(255,94,98,' + (0.7 - pulse * 0.5).toFixed(2) + ')';
    ctx.lineWidth = 2 * s;
    ctx.stroke();
    this._dot(this._sx, this._sy, 4.2 * s, '#ff5e62', '#fff3d9', 1.4 * s);
  }

  _drawPoliceBlips(t) {
    if ((this.game.state?.wanted || 0) <= 0) return;
    const list = this.game.vehicles?.list;
    if (!list || !list.length) return;
    const own = this.game.vehicles?.playerVehicle;
    const s = this.dpr;
    const blink = Math.sin(t * 8) > 0;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (!v || v.type !== 'police' || !v.position || v === own) continue;
      if (!this._project(v.position.x, v.position.z)) continue;
      this._clampToEdge(9 * s);
      this._dot(this._sx, this._sy, 3.4 * s, blink ? '#57b1ff' : '#3d8fe0', '#eaf6ff', 1.2 * s);
    }
  }

  _drawPlayerArrow(player) {
    const m = this._m;
    const half = m.half || (this.size * this.dpr) / 2;
    const s = this.dpr;
    const h = player?.inVehicle?.heading ?? player?.heading ?? 0;
    // World heading (0 = +Z) → screen rotation, honoring the map's axis signs.
    const dirX = Math.sin(h) * m.xSign;
    const dirY = Math.cos(h) * m.zSign;
    const rot = Math.atan2(dirX, -dirY);

    const ctx = this.ctx;
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, -9.5 * s);
    ctx.lineTo(6.5 * s, 7.5 * s);
    ctx.lineTo(0, 3.8 * s);
    ctx.lineTo(-6.5 * s, 7.5 * s);
    ctx.closePath();
    ctx.shadowColor = 'rgba(255,154,61,.9)';
    ctx.shadowBlur = 7 * s;
    ctx.fillStyle = '#fff2d7';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.6 * s;
    ctx.strokeStyle = 'rgba(20,16,11,.85)';
    ctx.stroke();
    ctx.restore();
  }
}

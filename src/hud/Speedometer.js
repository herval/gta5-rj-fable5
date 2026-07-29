// CARIOCA HUD — bottom-right while driving: big km/h number, thin SVG arc gauge
// (amber→coral gradient) and a 70s Brazilian yellow plate with the vehicle name.

import { el } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';

const VEHICLE_NAMES = {
  sedan: 'SEDÃ',
  hatch: 'HATCH',
  taxi: 'TÁXI',
  bus: 'ÔNIBUS',
  kombi: 'KOMBI',
  police: 'VIATURA',
  moto: 'MOTO',
};

const CX = 70, CY = 70, ARC_R = 55;
const START_DEG = 125;      // bottom-left
const SWEEP_DEG = 290;      // clockwise over the top, gap at bottom

function svgEl(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}

function polar(deg) {
  const r = (deg * Math.PI) / 180;
  return [CX + ARC_R * Math.cos(r), CY + ARC_R * Math.sin(r)];
}

export class Speedometer {
  constructor(game, root) {
    this.game = game;

    this.box = el('div', 'cq-speedo', root);
    const gauge = el('div', 'cq-speedo-gauge', this.box);

    const svg = svgEl('svg', { viewBox: '0 0 140 140' }, gauge);
    const defs = svgEl('defs', {}, svg);
    const grad = svgEl('linearGradient', { id: 'cq-spd-grad', x1: '0', y1: '1', x2: '1', y2: '0' }, defs);
    svgEl('stop', { offset: '0%', 'stop-color': '#f5e6c8' }, grad);
    svgEl('stop', { offset: '55%', 'stop-color': '#ff9a3d' }, grad);
    svgEl('stop', { offset: '100%', 'stop-color': '#ff5e62' }, grad);

    svgEl('circle', {
      cx: CX, cy: CY, r: 64,
      fill: 'rgba(20,16,11,.78)',
      stroke: 'rgba(245,230,200,.5)', 'stroke-width': '1.5',
    }, svg);

    const [x0, y0] = polar(START_DEG);
    const [x1, y1] = polar(START_DEG + SWEEP_DEG);
    const d = 'M ' + x0.toFixed(2) + ' ' + y0.toFixed(2) +
      ' A ' + ARC_R + ' ' + ARC_R + ' 0 1 1 ' + x1.toFixed(2) + ' ' + y1.toFixed(2);
    this._arcLen = ARC_R * (SWEEP_DEG * Math.PI) / 180;

    svgEl('path', {
      d, fill: 'none',
      stroke: 'rgba(245,230,200,.18)', 'stroke-width': '5', 'stroke-linecap': 'round',
    }, svg);
    this.arc = svgEl('path', {
      d, fill: 'none',
      stroke: 'url(#cq-spd-grad)', 'stroke-width': '5', 'stroke-linecap': 'round',
      'stroke-dasharray': this._arcLen.toFixed(1),
      'stroke-dashoffset': this._arcLen.toFixed(1),
    }, svg);

    const num = el('div', 'cq-speedo-num', gauge);
    this.kmhEl = el('div', 'cq-speedo-kmh', num, '0');
    el('div', 'cq-speedo-unit', num, 'km/h');
    this.plate = el('div', 'cq-plate', this.box, 'CARRO');

    this._veh = null;
    this._shownKmh = -1;
    this._frac = 0;
    this._shownOffset = -1;
    this._redline = false;
  }

  update(dt, game) {
    const v = game.vehicles?.playerVehicle || game.player?.inVehicle || null;

    if (v !== this._veh) {
      this._veh = v;
      this.box.classList.toggle('on', !!v);
      if (v) {
        this.plate.textContent =
          VEHICLE_NAMES[v.type] || String(v.type || 'CARRO').toUpperCase();
      }
    }
    if (!v) return;

    const kmh = Math.abs(v.speed || 0) * 3.6;
    const shown = Math.round(kmh);
    if (shown !== this._shownKmh) {
      this._shownKmh = shown;
      this.kmhEl.textContent = String(shown);
    }

    const maxKmh = Math.max(40, (v.maxSpeed || 50) * 3.6);
    const target = Math.min(1, kmh / maxKmh);
    this._frac += (target - this._frac) * Math.min(1, dt * 10);

    const offset = this._arcLen * (1 - this._frac);
    if (Math.abs(offset - this._shownOffset) > 0.4) {
      this._shownOffset = offset;
      this.arc.setAttribute('stroke-dashoffset', offset.toFixed(1));
    }

    const redline = this._frac > 0.88;
    if (redline !== this._redline) {
      this._redline = redline;
      this.box.classList.toggle('redline', redline);
    }
  }
}

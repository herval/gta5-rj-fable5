// CARIOCA HUD — mission panel (top-right, slides in/out) + center rubber-stamp
// for mission end: "CONCLUÍDA!" (teal) or "FRACASSOU" (red), with reward/reason.

import { el, fmtBRL, animate } from './dom.js';

const FAIL_REASONS = {
  death: 'você morreu',
  died: 'você morreu',
  timeout: 'tempo esgotado',
  time: 'tempo esgotado',
};

export class MissionPanel {
  constructor(game, root) {
    this.game = game;

    const panel = el('div', 'cq-mission cq-panel', root);
    el('div', 'cq-ribbon', panel);
    el('div', 'cq-label', panel, 'Missão');
    this.titleEl = el('div', 'cq-mission-title', panel);
    this.objEl = el('div', 'cq-mission-obj', panel);
    this.timerEl = el('div', 'cq-mission-timer', panel);
    this.panel = panel;

    this.stamp = el('div', 'cq-stamp', root);
    const box = el('div', 'cq-stamp-box', this.stamp);
    this.stampText = el('div', 'cq-stamp-text', box);
    this.stampSub = el('div', 'cq-stamp-sub', this.stamp);

    this._visible = false;
    this._title = null;
    this._obj = null;
    this._timerStr = null;
    this._timerShown = false;
    this._urgent = false;
    this._stampAnims = [];
    this._stampTimer = 0;

    game.on('mission-complete', (d) => this._showStamp(true, d));
    game.on('mission-fail', (d) => this._showStamp(false, d));
    game.on('mission-start', () => {
      animate(this.panel,
        [{ transform: 'translateX(0) scale(1)' },
         { transform: 'translateX(-6px) scale(1.03)', offset: 0.55 },
         { transform: 'translateX(0) scale(1)' }],
        { duration: 380, delay: 550, easing: 'ease-out' });
    });
  }

  update(dt, active) {
    if (active && typeof active === 'object') {
      if (!this._visible) {
        this._visible = true;
        this.panel.classList.add('on');
      }
      const title = active.title != null ? String(active.title) : 'Missão';
      if (title !== this._title) {
        this._title = title;
        this.titleEl.textContent = title;
      }
      const obj = active.objective != null ? String(active.objective) : '';
      if (obj !== this._obj) {
        this._obj = obj;
        this.objEl.textContent = obj;
      }
      this._updateTimer(active.timeLeft);
    } else if (this._visible) {
      this._visible = false;
      this.panel.classList.remove('on');
    }
  }

  _updateTimer(timeLeft) {
    const has = typeof timeLeft === 'number' && isFinite(timeLeft);
    if (has !== this._timerShown) {
      this._timerShown = has;
      this.timerEl.classList.toggle('show', has);
      if (!has) {
        this._timerStr = null;
        if (this._urgent) { this._urgent = false; this.timerEl.classList.remove('urgent'); }
      }
    }
    if (!has) return;

    const s = Math.max(0, timeLeft);
    let str;
    if (s < 10) {
      const tenths = Math.floor(s * 10) / 10;   // floor — never rounds up to "10.0"
      str = '0:0' + tenths.toFixed(1);
    } else {
      const m = (s / 60) | 0;
      const sec = (s - m * 60) | 0;
      str = m + ':' + (sec < 10 ? '0' : '') + sec;
    }
    if (str !== this._timerStr) {
      this._timerStr = str;
      this.timerEl.textContent = str;
    }
    const urgent = s < 10;
    if (urgent !== this._urgent) {
      this._urgent = urgent;
      this.timerEl.classList.toggle('urgent', urgent);
    }
  }

  _showStamp(ok, d) {
    clearTimeout(this._stampTimer);
    for (let i = 0; i < this._stampAnims.length; i++) {
      try { this._stampAnims[i].cancel(); } catch (e) {}
    }
    this._stampAnims.length = 0;

    this.stamp.classList.toggle('ok', ok);
    this.stamp.classList.toggle('fail', !ok);
    this.stampText.textContent = ok ? 'CONCLUÍDA!' : 'FRACASSOU';

    if (ok) {
      const reward = typeof d?.reward === 'number' ? d.reward : null;
      this.stampSub.textContent = reward != null ? '+' + fmtBRL(reward) : 'missão cumprida';
    } else {
      const raw = d?.reason != null ? String(d.reason) : '';
      const mapped = FAIL_REASONS[raw.toLowerCase()] || (raw && raw.length <= 28 ? raw : 'tente de novo');
      this.stampSub.textContent = mapped;
    }

    // slam in like a rubber stamp
    const slam = animate(this.stamp,
      [
        { opacity: 0, transform: 'translate(-50%,-50%) rotate(-16deg) scale(2.6)' },
        { opacity: 1, transform: 'translate(-50%,-50%) rotate(-6deg) scale(0.94)', offset: 0.62 },
        { opacity: 1, transform: 'translate(-50%,-50%) rotate(-7deg) scale(1)' },
      ],
      { duration: 460, easing: 'cubic-bezier(.2,1.2,.3,1)', fill: 'both' });
    if (slam) this._stampAnims.push(slam);
    else this.stamp.style.opacity = '1';

    this._stampTimer = setTimeout(() => {
      const out = animate(this.stamp,
        [{ opacity: 1, transform: 'translate(-50%,-50%) rotate(-7deg) scale(1)' },
         { opacity: 0, transform: 'translate(-50%,-52%) rotate(-7deg) scale(1.06)' }],
        { duration: 650, easing: 'ease-in', fill: 'forwards' });
      if (out) this._stampAnims.push(out);
      else this.stamp.style.opacity = '0';
    }, 2400);
  }
}

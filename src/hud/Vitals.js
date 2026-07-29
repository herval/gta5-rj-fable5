// CARIOCA HUD — top-left vitals: health bar (sand→coral, white flash on damage)
// and money counter that tweens toward game.state.money with +/− floats.

import { el, fmtBRL, fmtNum, animate } from './dom.js';

const MAX_FLOATS = 4;

export class Vitals {
  constructor(game, root) {
    this.game = game;

    const box = el('div', 'cq-vitals cq-panel cq-in', root);
    el('div', 'cq-ribbon', box);

    const head = el('div', 'cq-vitals-head', box);
    el('span', 'cq-label', head, 'Saúde');
    el('span', 'cq-vitals-sun', head, '✺');

    const track = el('div', 'cq-health-track', box);
    this.fill = el('div', 'cq-health-fill', track);
    this.flash = el('div', 'cq-health-flash', track);

    const money = el('div', 'cq-money', box);
    el('span', 'cq-money-cur', money, 'R$');
    this.moneyVal = el('span', 'cq-money-val', money, '0');
    this.moneyRow = money;

    const startMoney = game.state?.money ?? 0;
    this._displayMoney = startMoney;
    this._shownMoney = null;
    this._shownHealth = -1;
    this._low = false;
    this._setMoneyText(startMoney);

    game.on('money-changed', (d) => this._onMoneyChanged(d));
    game.on('player-damaged', () => this._flashHealth());
    game.on('player-respawned', () => { this._shownHealth = -1; });
  }

  update(dt, st) {
    // -- health --
    const maxH = st.maxHealth > 0 ? st.maxHealth : 100;
    const h = Math.max(0, Math.min(1, (st.health ?? 100) / maxH));
    if (Math.abs(h - this._shownHealth) > 0.002) {
      this._shownHealth = h;
      this.fill.style.transform = 'scaleX(' + h.toFixed(3) + ')';
      const low = h < 0.25 && h > 0;
      if (low !== this._low) {
        this._low = low;
        this.fill.classList.toggle('low', low);
      }
    }

    // -- money tween (state is the source of truth) --
    const target = typeof st.money === 'number' ? st.money : this._displayMoney;
    const diff = target - this._displayMoney;
    if (diff !== 0) {
      const step = Math.abs(diff) < 0.6 ? diff : diff * Math.min(1, dt * 7);
      this._displayMoney += step;
      this._setMoneyText(this._displayMoney);
    }
  }

  _setMoneyText(v) {
    const r = Math.round(v);
    if (r === this._shownMoney) return;
    this._shownMoney = r;
    this.moneyVal.textContent = fmtNum(r);
  }

  _onMoneyChanged(d) {
    const delta = typeof d?.delta === 'number' ? d.delta : 0;
    if (delta === 0) return;

    animate(this.moneyVal,
      [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }],
      { duration: 300, easing: 'cubic-bezier(.3,1.5,.4,1)' });

    while (this.moneyRow.querySelectorAll('.cq-float').length >= MAX_FLOATS) {
      const first = this.moneyRow.querySelector('.cq-float');
      if (!first) break;
      first.remove();
    }
    const pos = delta > 0;
    const f = el('span', 'cq-float ' + (pos ? 'pos' : 'neg'), this.moneyRow,
      (pos ? '+' : '−') + fmtBRL(Math.abs(delta)));
    const anim = animate(f,
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(-6px)', offset: 0.22 },
        { opacity: 1, transform: 'translateY(-22px)', offset: 0.7 },
        { opacity: 0, transform: 'translateY(-44px)' },
      ],
      { duration: 1300, easing: 'ease-out' });
    if (anim) anim.onfinish = () => f.remove();
    else setTimeout(() => f.remove(), 1300);
  }

  _flashHealth() {
    animate(this.flash,
      [{ opacity: 0.95 }, { opacity: 0 }],
      { duration: 220, easing: 'ease-out' });
  }
}

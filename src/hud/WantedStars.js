// CARIOCA HUD — wanted level: 5 star slots top-center. New stars pulse on raise,
// tray fades out (after a linger) at level 0, siren blue/red glow at 3+.

import { el, animate } from './dom.js';

export class WantedStars {
  constructor(game, root) {
    this.game = game;
    this.tray = el('div', 'cq-wanted', root);
    this.stars = [];
    for (let i = 0; i < 5; i++) this.stars.push(el('span', 'cq-star', this.tray, '★'));
    this._level = 0;

    game.on('wanted-changed', (d) => {
      const lvl = typeof d?.level === 'number' ? d.level : this.game.state?.wanted || 0;
      this._apply(lvl, lvl > this._level);
    });
  }

  update(dt, st) {
    // Defensive resync in case an event was missed.
    const lvl = st.wanted || 0;
    if (lvl !== this._level) this._apply(lvl, lvl > this._level);
  }

  _apply(level, raised) {
    level = Math.max(0, Math.min(5, level | 0));
    const prev = this._level;
    this._level = level;

    for (let i = 0; i < 5; i++) {
      this.stars[i].classList.toggle('filled', i < level);
    }
    if (raised) {
      for (let i = prev; i < level; i++) {
        animate(this.stars[i],
          [
            { transform: 'scale(1)' },
            { transform: 'scale(1.75) rotate(12deg)', offset: 0.4 },
            { transform: 'scale(1)' },
          ],
          { duration: 520, delay: (i - prev) * 70, easing: 'cubic-bezier(.3,1.6,.4,1)' });
      }
      animate(this.tray,
        [{ transform: 'translateX(-50%) translateY(0)' },
         { transform: 'translateX(-50%) translateY(4px)', offset: 0.3 },
         { transform: 'translateX(-50%) translateY(0)' }],
        { duration: 300, easing: 'ease-out' });
    } else if (level < prev) {
      // stars lost (evaded / respawned): shrink-out feedback on the emptied slots
      for (let i = level; i < prev; i++) {
        animate(this.stars[i],
          [{ transform: 'scale(1.35)', opacity: 0.9 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 420, delay: (i - level) * 50, easing: 'ease-out' });
      }
    }
    this.tray.classList.toggle('on', level > 0);
    this.tray.classList.toggle('siren', level >= 3);
  }
}

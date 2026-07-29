// Spinning glowy money pickups dropped by unlucky pedestrians.
import * as THREE from 'three';
import { makeDollarTexture, makeGlowTexture } from './pedBodies.js';

const POOL = 14;
const LIFE = 40;

export class Pickups {
  constructor(game) {
    this.game = game;
    this.items = [];
    const dollarTex = makeDollarTexture();
    const glowTex = makeGlowTexture();
    const dollarMat = new THREE.MeshBasicMaterial({
      map: dollarTex, transparent: true, side: THREE.DoubleSide,
      depthWrite: false, color: 0xbfffd0,
    });
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, opacity: 0.9,
    });
    const plane = new THREE.PlaneGeometry(0.46, 0.46);
    for (let i = 0; i < POOL; i++) {
      const group = new THREE.Group();
      const bill = new THREE.Mesh(plane, dollarMat);
      const glow = new THREE.Sprite(glowMat);
      glow.scale.set(1.5, 1.5, 1);
      group.add(bill, glow);
      group.visible = false;
      game.scene.add(group);
      this.items.push({ group, active: false, value: 0, t: 0, baseY: 0, seed: Math.random() * 7 });
    }
  }

  spawn(x, y, z, value) {
    let it = null;
    for (const c of this.items) if (!c.active) { it = c; break; }
    if (!it) {
      // recycle the oldest
      for (const c of this.items) if (!it || c.t > it.t) it = c;
    }
    it.active = true;
    it.value = value;
    it.t = 0;
    it.baseY = y + 0.75;
    it.group.position.set(x, it.baseY, z);
    it.group.scale.setScalar(1);
    it.group.visible = true;
  }

  update(dt, elapsed, playerPos) {
    for (const it of this.items) {
      if (!it.active) continue;
      it.t += dt;
      const g = it.group;
      g.rotation.y = elapsed * 3.2 + it.seed;
      g.position.y = it.baseY + Math.sin(elapsed * 2.6 + it.seed) * 0.12;
      if (it.t > LIFE - 2) {
        const s = Math.max(0.01, (LIFE - it.t) / 2);
        g.scale.setScalar(s);
        if (it.t >= LIFE) { it.active = false; g.visible = false; continue; }
      }
      if (!playerPos) continue;
      const dx = g.position.x - playerPos.x, dz = g.position.z - playerPos.z;
      const dy = g.position.y - playerPos.y;
      if (dx * dx + dz * dz < 1.2 * 1.2 && dy * dy < 2.4 * 2.4) {
        it.active = false;
        g.visible = false;
        const game = this.game;
        game.state.money += it.value;
        game.emit('pickup', { kind: 'money', position: g.position.clone(), value: it.value });
        game.emit('money-changed', { amount: game.state.money, delta: it.value });
        try { game.audio?.play?.('pickup_money', { position: g.position, volume: 0.9 }); } catch (e) { /* no-op */ }
      }
    }
  }
}

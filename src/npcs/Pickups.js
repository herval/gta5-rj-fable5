// Spinning gold-coin money pickups dropped by unlucky pedestrians.
import * as THREE from 'three';
import { makeCoinTexture, makeCoinGeometry, makeGlowTexture } from './pedBodies.js';

const POOL = 14;
const LIFE = 40;

export class Pickups {
  constructor(game) {
    this.game = game;
    this.items = [];
    // one geometry + two materials shared by the whole pool (2 draws per active
    // pickup, same as the old $-plane + sprite). Metallic gold catches the
    // scene environment map; a warm emissive keeps it readable at night.
    const coinMat = new THREE.MeshStandardMaterial({
      map: makeCoinTexture(), metalness: 0.85, roughness: 0.28,
      emissive: 0x6b4a10, emissiveIntensity: 0.45,
    });
    const glowMat = new THREE.SpriteMaterial({
      map: makeGlowTexture(), transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, opacity: 0.85,
    });
    const coinGeo = makeCoinGeometry();
    for (let i = 0; i < POOL; i++) {
      const group = new THREE.Group();
      const coin = new THREE.Mesh(coinGeo, coinMat);
      const glow = new THREE.Sprite(glowMat);
      glow.scale.set(1.4, 1.4, 1);
      group.add(coin, glow);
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

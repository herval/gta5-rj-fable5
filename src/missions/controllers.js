// CARIOCA — missions/controllers.js
// One controller class per mission type. Controllers are created by
// MissionSystem when the player enters a marker, live for the duration of the
// mission, and drive objectives / targets / win-fail conditions. They talk to
// the rest of the game ONLY through the sys facade (MissionSystem) and the
// shared game object.

import * as THREE from 'three';
import { createPassenger, createPackage, disposeHandle } from './markers.js';
import { PASSENGERS } from './definitions.js';

function dist2(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function pickRand(arr) { return arr[(Math.random() * arr.length) | 0]; }

// ---------------------------------------------------------------------------

class BaseMission {
  constructor(sys, def, spot) {
    this.sys = sys;
    this.game = sys.game;
    this.def = def;
    this.spot = spot;
    this.timeLeft = null;       // seconds | null (sys ticks it down)
    this.freezeTimer = false;   // true during race countdown
    this.objective = '';        // base text; sys appends " — m:ss"
    this.target = new THREE.Vector3();
    this.hasTarget = false;
    this.timeoutMsg = 'O tempo acabou!';
  }

  setObjective(text) {
    if (text !== this.objective) {
      this.objective = text;
      this.sys._objDirty = true;
    }
  }

  setTarget(x, y, z) {
    this.target.set(x, y, z);
    this.hasTarget = true;
  }

  clearTarget() { this.hasTarget = false; }

  /** squared horizontal distance from player to (x, z); Infinity if no player */
  pd2(x, z) {
    if (!this.sys._ppOk) return Infinity;
    const p = this.sys._pp;
    return dist2(p.x, p.z, x, z);
  }

  playerSpeed() {
    const v = this.game.player?.inVehicle;
    return v ? Math.abs(v.speed || 0) : 0;
  }

  inTaxi() {
    return this.game.player?.inVehicle?.type === 'taxi';
  }

  start() {}
  update(dt) {}
  onEvent(name, detail) {}
  onTimeout() { return false; } // return true if the controller handled expiry
  dispose() {}
}

// ---------------------------------------------------------------------------
// RACE — checkpoints along the road graph, countdown, style bonus for speed.
// ---------------------------------------------------------------------------

export class RaceMission extends BaseMission {
  start() {
    this._buildRoute();
    this.idx = 0;
    this.style = 0;
    this.countdown = 3.6;
    this._cdLast = 4;
    this.freezeTimer = true;
    this.timeLeft = Math.max(45, Math.round(this._routeLen / 11 + 15));
    this.timeoutMsg = 'O tempo acabou! Corrida perdida.';
    this.setObjective('Prepare-se...');
    this._showGates();
    if (!this.game.player?.inVehicle) {
      this.sys.toast('Dica: essa corrida pede um carro!');
    }
  }

  _buildRoute() {
    const city = this.game.city;
    const want = Math.max(6, Math.min(10, this.def.checkpoints || 8));
    const raw = [];
    const g = city?.roadGraph;

    if (g?.nodes?.length && typeof g.neighbors === 'function' && city.nearestRoadNode) {
      try {
        const byId = this.sys.nodeMap();
        let cur = city.nearestRoadNode(this.spot.x, this.spot.z);
        if (cur) {
          const visited = new Set([cur.id]);
          let dirX = 0, dirZ = 0, prevId = -1;
          const walk = [cur];
          const maxSteps = want * 4 + 10;
          for (let step = 0; step < maxSteps && walk.length < want * 3 + 4; step++) {
            const nb = g.neighbors(cur.id) || [];
            let best = null, bestScore = -Infinity;
            for (const id of nb) {
              const n = byId.get(id);
              if (!n) continue;
              let dx = n.x - cur.x, dz = n.z - cur.z;
              const len = Math.hypot(dx, dz) || 1;
              dx /= len; dz /= len;
              let score = (visited.has(id) ? -2.2 : 1.6) + (dx * dirX + dz * dirZ) + Math.random() * 0.7;
              if (id === prevId) score -= 3;
              if (score > bestScore) { bestScore = score; best = n; }
            }
            if (!best) break;
            const dx = best.x - cur.x, dz = best.z - cur.z;
            const len = Math.hypot(dx, dz) || 1;
            dirX = dx / len; dirZ = dz / len;
            prevId = cur.id;
            cur = best;
            visited.add(cur.id);
            walk.push(cur);
          }
          // condense walk into checkpoints spaced ≥ 55m of path distance
          let acc = 0;
          for (let i = 1; i < walk.length && raw.length < want; i++) {
            acc += Math.hypot(walk[i].x - walk[i - 1].x, walk[i].z - walk[i - 1].z);
            if (acc >= 55) { acc = 0; raw.push({ x: walk[i].x, z: walk[i].z }); }
          }
        }
      } catch (e) {
        console.error('[missions] race route from roadGraph failed, using fallback:', e);
      }
    }

    // fallback / top-up: spiral of points around the spot, dodging water
    let angle = Math.random() * Math.PI * 2;
    let radius = 100;
    while (raw.length < want) {
      let placed = false;
      for (let tries = 0; tries < 6 && !placed; tries++) {
        const px = this.spot.x + Math.sin(angle) * radius;
        const pz = this.spot.z + Math.cos(angle) * radius;
        if (Math.abs(px) < 1060 && Math.abs(pz) < 1060 && !(city?.isWater?.(px, pz))) {
          raw.push({ x: px, z: pz });
          placed = true;
        } else {
          radius = Math.max(70, radius - 35);
        }
      }
      if (!placed) raw.push({ x: this.spot.x + Math.sin(angle) * 80, z: this.spot.z + Math.cos(angle) * 80 });
      angle += 1.1;
      radius += 42;
    }

    // bake y + gate yaw + route length
    this.cps = [];
    let px = this.spot.x, pz = this.spot.z, len = 0;
    for (let i = 0; i < raw.length; i++) {
      const p = raw[i];
      const nx = raw[i + 1] ? raw[i + 1].x : p.x + (p.x - px);
      const nz = raw[i + 1] ? raw[i + 1].z : p.z + (p.z - pz);
      const yaw = Math.atan2(nx - px, nz - pz);
      const y = this.sys.groundY(p.x, p.z);
      this.cps.push({ x: p.x, y: y + 2.3, z: p.z, yaw });
      len += Math.hypot(p.x - px, p.z - pz);
      px = p.x; pz = p.z;
    }
    this._routeLen = len;
  }

  _showGates() {
    const v = this.sys.visuals;
    const cur = this.cps[this.idx];
    const nxt = this.cps[this.idx + 1];
    const last = this.cps.length - 1;
    if (v && cur) {
      // finish line glows gold
      const curCol = this.idx === last ? 0xffd76a : this.def.color;
      v.setGate(0, cur.x, cur.y, cur.z, cur.yaw, curCol);
      if (nxt) v.setGate(1, nxt.x, nxt.y, nxt.z, nxt.yaw, this.idx + 1 === last ? 0xffd76a : this.def.color);
      else v.hideGate(1);
      v.showBeam(cur.x, cur.y - 2.3, cur.z, curCol);
    }
    if (cur) this.setTarget(cur.x, cur.y, cur.z);
  }

  update(dt) {
    const n = this.cps.length;
    if (this.countdown > 0) {
      this.countdown -= dt;
      const c = Math.ceil(this.countdown);
      if (c !== this._cdLast && c > 0) {
        this._cdLast = c;
        this.sys.toast(`${c}...`);
        this.sys.sfx('checkpoint', null, 0.75);
      }
      if (this.countdown <= 0) {
        this.freezeTimer = false;
        this.sys.toast('VAI, VAI, VAI!');
        this.sys.sfx('checkpoint', null, 1.45);
        this.setObjective(`Checkpoint 1/${n}`);
      }
      return;
    }

    const cp = this.cps[this.idx];
    if (!cp) return;
    const d2 = this.pd2(cp.x, cp.z);
    const py = this.sys._pp.y;
    if (d2 <= 42 && Math.abs(py - cp.y) < 8) {
      // gate passed!
      const sp = this.playerSpeed();
      const stylish = sp >= 17;
      if (stylish) {
        this.style++;
        if (this.style === 3) this.sys.toast('Pilotagem estilosa! Bônus na conta.');
      }
      this.sys.sfx('checkpoint', cp, stylish ? 1.28 : 1.0);
      this.sys.visuals?.flashGate();
      this.idx++;
      if (this.idx === n - 1) this.sys.toast('Última! Voa pra linha de chegada!');
      if (this.idx >= n) {
        const bonus = this.style * 15 + Math.min(90, Math.round(this.timeLeft * 3));
        const msg = this.style >= n - 2
          ? 'Cruzou a linha voando baixo! Que pilotagem!'
          : 'Cruzou a linha! Corrida vencida.';
        this.sys._completeActive(bonus, msg);
        return;
      }
      this.setObjective(`Checkpoint ${this.idx + 1}/${n}`);
      this._showGates();
    }
  }
}

// ---------------------------------------------------------------------------
// DELIVERY — grab the marmita, race the clock, DON'T flip the food.
// ---------------------------------------------------------------------------

export class DeliveryMission extends BaseMission {
  start() {
    const pickup = this.sys.pickNodeInBand(this.spot.x, this.spot.z, 55, 150);
    const lmt = this.sys.landmarkTarget(this.def.dest);
    const dest = lmt || this.sys.pickNodeInBand(this.spot.x, this.spot.z, 320, 650);
    this.destName = lmt?.name || 'o ponto marcado';

    this.pickup = { x: pickup.x, y: this.sys.groundY(pickup.x, pickup.z), z: pickup.z };
    this.dest = { x: dest.x, y: this.sys.groundY(dest.x, dest.z), z: dest.z };
    this.stage = 'pickup';
    this.integrity = 100;
    this._warn60 = false;
    this._warn30 = false;

    this.pkg = createPackage(this.def.color);
    this.pkg.group.position.set(this.pickup.x, this.pickup.y + 1.1, this.pickup.z);
    this.sys.fxLayer.add(this.pkg.group);

    // short fuse to reach the pickup; the real clock starts when it's grabbed
    this.timeLeft = 45;
    this.timeoutMsg = 'Demorou demais — cancelaram o pedido.';
    this.setObjective(`Pegue ${this.def.cargo}`);
    this.setTarget(this.pickup.x, this.pickup.y, this.pickup.z);
    this.sys.visuals?.showBeam(this.pickup.x, this.pickup.y, this.pickup.z, this.def.color);
  }

  update(dt) {
    const t = this.sys.time;
    const grp = this.pkg?.group;

    if (this.stage === 'pickup') {
      if (grp) {
        grp.position.y = this.pickup.y + 1.1 + Math.sin(t * 2.2) * 0.18;
        grp.rotation.y += dt * 1.8;
      }
      if (this.pd2(this.pickup.x, this.pickup.z) <= 12.5) {
        this.stage = 'deliver';
        this.sys.sfx('pickup_money', this.pickup);
        this.sys.toast(`Pegou ${this.def.cargo}! Não deixa cair!`);
        const d = Math.sqrt(dist2(this.pickup.x, this.pickup.z, this.dest.x, this.dest.z));
        this.timeLeft = Math.max(35, Math.round(d / 11 + 16));
        this.timeoutMsg = this.def.lateMsg || 'Demorou demais — entrega cancelada.';
        this.setObjective(`Entregue no ${this.destName}`);
        this.setTarget(this.dest.x, this.dest.y, this.dest.z);
        this.sys.visuals?.showBeam(this.dest.x, this.dest.y, this.dest.z, this.def.color);
      }
      return;
    }

    // carrying — package hovers over the player / vehicle
    if (grp && this.sys._ppOk) {
      const p = this.sys._pp;
      const lift = this.game.player?.inVehicle ? 2.6 : 2.2;
      grp.position.set(p.x, p.y + lift + Math.sin(t * 3.0) * 0.1, p.z);
      grp.rotation.y += dt * 2.4;
    }

    // wreck while carrying = ruined cargo
    const v = this.game.player?.inVehicle;
    if (v && v.health <= 0) {
      this.sys._failActive('wrecked', this.def.fragileMsg);
      return;
    }

    if (this.pd2(this.dest.x, this.dest.z) <= 45) {
      const bonus = Math.round(this.integrity * 0.6) + Math.min(70, Math.round(this.timeLeft * 2));
      const msg = this.integrity > 70
        ? 'Entrega feita! Chegou quentinha — mandaram beijo.'
        : 'Entregue... meio bagunçada, mas entregue.';
      this.sys._completeActive(bonus, msg);
    }
  }

  _hurt(amount) {
    this.integrity -= amount;
    if (this.integrity <= 0) {
      this.sys._failActive('package-destroyed', this.def.fragileMsg);
      return;
    }
    // keep the damage visible in the objective line
    this.setObjective(`Entregue no ${this.destName} (${Math.round(this.integrity)}%)`);
    if (!this._warn60 && this.integrity < 60) {
      this._warn60 = true;
      this.sys.toast(`Opa! ${this.def.cargoShort} quase virou!`);
    } else if (!this._warn30 && this.integrity < 30) {
      this._warn30 = true;
      this.sys.toast('CUIDADO! Mais um tranco e já era!');
    }
  }

  onEvent(name, detail) {
    if (this.stage !== 'deliver') return;
    if (name === 'collision') {
      if (!detail || detail.vehicle !== this.game.player?.inVehicle) return;
      const sp = detail.speed || 0;
      if (sp >= 16) {
        this.sys._failActive('package-destroyed', this.def.fragileMsg);
      } else if (sp > 6) {
        this._hurt((sp - 4) * 3.5);
      }
    } else if (name === 'player-damaged') {
      this._hurt((detail?.amount || 0) * 0.5);
    }
  }

  dispose() {
    disposeHandle(this.pkg);
    this.pkg = null;
  }
}

// ---------------------------------------------------------------------------
// TAXI — pick up a carioca, drop them off; tip scales with time + smoothness.
// ---------------------------------------------------------------------------

export class TaxiMission extends BaseMission {
  start() {
    this.p = this.def.passenger || pickRand(PASSENGERS);

    const pickup = this.sys.pickNodeInBand(this.spot.x, this.spot.z, 80, 220);
    const lmt = this.sys.landmarkTarget(this.p.dest);
    const dest = lmt || this.sys.pickNodeInBand(pickup.x, pickup.z, 250, 550);
    this.destName = lmt?.name || 'o destino';

    this.pickup = { x: pickup.x, y: this.sys.groundY(pickup.x, pickup.z), z: pickup.z };
    this.dest = { x: dest.x, y: this.sys.groundY(dest.x, dest.z), z: dest.z };

    this.stage = 'pickup';
    this.aboard = false;
    this.cab = null; // the actual taxi the passenger boarded
    this.smooth = 100;
    this.grace = null;
    this._hintT = 0;
    this._grumbleT = 0;

    this.pax = createPassenger();
    this.pax.group.position.set(this.pickup.x, 0, this.pickup.z);
    this.pax.setBaseY(this.pickup.y);
    this.sys.fxLayer.add(this.pax.group);

    const total =
      Math.sqrt(dist2(this.spot.x, this.spot.z, this.pickup.x, this.pickup.z)) +
      Math.sqrt(dist2(this.pickup.x, this.pickup.z, this.dest.x, this.dest.z));
    this.timeLeft = Math.max(50, Math.round(total / 10 + 22));
    this.timeoutMsg = `${this.p.name} desistiu. Fica pra próxima.`;

    this.setObjective(`Pegue ${this.p.name}`);
    this.setTarget(this.pickup.x, this.pickup.y, this.pickup.z);
    this.sys.visuals?.showBeam(this.pickup.x, this.pickup.y, this.pickup.z, this.def.color);
  }

  update(dt) {
    const t = this.sys.time;
    if (this._hintT > 0) this._hintT -= dt;
    if (this._grumbleT > 0) this._grumbleT -= dt;

    // passenger left waiting at the curb
    if (this.grace != null) {
      this.grace -= dt;
      if (this.grace <= 0) {
        this.sys._failActive('abandoned', `${this.p.name} cansou de esperar e foi embora a pé.`);
        return;
      }
    }

    const inTaxi = this.inTaxi();

    if (this.stage === 'pickup') {
      this.pax?.wave(t);
      const d2p = this.pd2(this.pickup.x, this.pickup.z);
      if (d2p <= 32) {
        if (inTaxi && this.playerSpeed() < 3) {
          // hop in!
          this.aboard = true;
          this.cab = this.game.player?.inVehicle || null;
          this.stage = 'drop';
          if (this.pax?.group) this.pax.group.visible = false;
          this.sys.sfx('door_close', this.pickup);
          this.sys.toast(`${this.p.name}: "${this.p.line}"`);
          this.setObjective(`Leve ${this.p.name} até ${this.destName}`);
          this.setTarget(this.dest.x, this.dest.y, this.dest.z);
          this.sys.visuals?.showBeam(this.dest.x, this.dest.y, this.dest.z, this.def.color);
        } else if (!inTaxi && this._hintT <= 0) {
          this._hintT = 6;
          this.sys.toast('Volte com o TÁXI para pegar o passageiro!');
        }
      }
      return;
    }

    // stage 'drop' — watch the boarded cab itself so a wreck that ejects the
    // player still fails correctly
    if (this.cab && this.cab.health <= 0) {
      this.sys._failActive('wrecked', 'O táxi já era! O passageiro saiu correndo.');
      return;
    }
    if (this.game.player?.inVehicle?.type === 'taxi') {
      this.cab = this.game.player.inVehicle; // passenger follows into a swapped cab
    }

    if (this.pd2(this.dest.x, this.dest.z) <= 49 && inTaxi && this.playerSpeed() < 3) {
      // drop-off — leave the passenger standing at the curb for a moment
      this.sys.sfx('door_open', this.dest);
      if (this.pax?.group) {
        this.pax.group.position.set(this.dest.x, 0, this.dest.z);
        this.pax.setBaseY(this.dest.y);
        this.pax.still();
        this.pax.group.visible = true;
        this.sys.addDebris(this.pax, 6);
        this.pax = null; // ownership transferred to debris
      }
      const bonus = Math.round(this.smooth * 0.7) + Math.min(80, Math.round(this.timeLeft * 2));
      const msg = this.smooth > 72
        ? `${this.p.name}: "Que corrida suave! Valeu, motorista!"`
        : `${this.p.name}: "Chegamos... inteiros. Quase."`;
      this.sys._completeActive(bonus, msg);
    }
  }

  onEvent(name, detail) {
    if (name === 'collision') {
      if (!this.aboard || !detail || detail.vehicle !== this.game.player?.inVehicle) return;
      const sp = detail.speed || 0;
      this.smooth = Math.max(0, this.smooth - Math.min(35, sp * 2.2));
      if (sp > 8 && this._grumbleT <= 0) {
        this._grumbleT = 5;
        this.sys.toast(`${this.p.name}: "Ô, pega leve!"`);
      }
    } else if (name === 'player-exited-vehicle') {
      if (this.aboard && this.grace == null) {
        this.grace = 18;
        this.sys.toast('Volte pro táxi! O passageiro está esperando.');
      }
    } else if (name === 'player-entered-vehicle') {
      if (detail?.vehicle?.type === 'taxi') this.grace = null;
    }
  }

  dispose() {
    if (this.pax) {
      disposeHandle(this.pax);
      this.pax = null;
    }
  }
}

// ---------------------------------------------------------------------------
// SURVIVE — "Fuga da Polícia": heat up to 2★ (via crime events; the wanted
// system belongs to NPCSystem) and stay alive for 60 seconds.
// ---------------------------------------------------------------------------

export class SurviveMission extends BaseMission {
  start() {
    this.timeLeft = this.def.surviveTime || 60;
    this._heatT = 0.6;
    this._emits = 0;
    this._elapsed = 0;
    this._half = false;
    this._final = false;
    this.maxWanted = this.game.state?.wanted || 0;
    this.hadHeat = this.maxWanted >= 2;
    this.clearTarget();
    this.setObjective('Sobreviva à perseguição');
    this.sys.sfx('police_blip');
  }

  update(dt) {
    this._elapsed += dt;
    const w = this.game.state?.wanted || 0;
    if (w > this.maxWanted) this.maxWanted = w;
    if (this.maxWanted >= 2) this.hadHeat = true;

    // stoke the heat until the stars show up (NPCSystem owns wanted; we just
    // report "crimes"). Capped so we never spiral to 5★ by ourselves.
    if (w < 2 && this._emits < 6 && !this.hadHeat) {
      this._heatT -= dt;
      if (this._heatT <= 0 && this.sys._ppOk) {
        this._heatT = 1.4;
        this._emits++;
        const p = this.sys._pp;
        try {
          this.game.emit('crime', { severity: 2, position: new THREE.Vector3(p.x, p.y, p.z) });
        } catch (e) { /* nobody listening — fine */ }
      }
    }

    // pacing beats
    if (!this._half && this.timeLeft != null && this.timeLeft <= 30) {
      this._half = true;
      this.sys.toast('Metade! Aguenta mais 30 segundos!');
    }
    if (!this._final && this.timeLeft != null && this.timeLeft <= 10) {
      this._final = true;
      this.sys.toast('Dez segundos! Não morre agora!');
      this.sys.sfx('police_blip');
    }

    // shook the cops early — victory, malandro style
    if (this.hadHeat && w === 0 && this._elapsed > 12) {
      this.sys._completeActive(Math.round(this.timeLeft), 'Despistou os canas! Malandragem pura.');
    }
  }

  onEvent(name, detail) {
    if (name === 'wanted-changed') {
      const lvl = detail?.level ?? this.game.state?.wanted ?? 0;
      this.setObjective(lvl > 0 ? `Sobreviva à perseguição (${lvl}★)` : 'Sobreviva à perseguição');
    }
  }

  onTimeout() {
    this.sys._completeActive(0, 'Aguentou firme! Os canas desistiram... por enquanto.');
    return true;
  }
}

// ---------------------------------------------------------------------------

export function createMission(sys, def, spot) {
  switch (def.type) {
    case 'race': return new RaceMission(sys, def, spot);
    case 'delivery': return new DeliveryMission(sys, def, spot);
    case 'taxi': return new TaxiMission(sys, def, spot);
    case 'survive': return new SurviveMission(sys, def, spot);
    default: return new RaceMission(sys, def, spot);
  }
}

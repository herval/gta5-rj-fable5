// spatialhash.js — static AABB spatial hash for obstacle queries.
export class SpatialHash {
  constructor(cellSize = 36) {
    this.cell = cellSize;
    this.map = new Map();
    this._stamp = 0;
  }

  _key(cx, cz) { return (cx + 512) * 4096 + (cz + 512); }

  insert(box) {
    box._stamp = 0;
    const c = this.cell;
    const x0 = Math.floor(box.minX / c), x1 = Math.floor(box.maxX / c);
    const z0 = Math.floor(box.minZ / c), z1 = Math.floor(box.maxZ / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this._key(cx, cz);
        let arr = this.map.get(k);
        if (!arr) { arr = []; this.map.set(k, arr); }
        arr.push(box);
      }
    }
  }

  insertAll(boxes) { for (const b of boxes) this.insert(b); }

  // AABBs whose cells intersect the circle's bounding square, deduped by stamp.
  query(x, z, radius) {
    const out = [];
    const c = this.cell;
    const stamp = ++this._stamp;
    const x0 = Math.floor((x - radius) / c), x1 = Math.floor((x + radius) / c);
    const z0 = Math.floor((z - radius) / c), z1 = Math.floor((z + radius) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const arr = this.map.get(this._key(cx, cz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const b = arr[i];
          if (b._stamp === stamp) continue;
          b._stamp = stamp;
          if (b.maxX < x - radius || b.minX > x + radius) continue;
          if (b.maxZ < z - radius || b.minZ > z + radius) continue;
          out.push(b);
        }
      }
    }
    return out;
  }
}

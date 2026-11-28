// Bloomcraft: seeds grow into blocks. Plant a seed and it sprouts through 4 stages, then becomes wood/leaf/stone/crystal or a Starbloom.

import THREE from 'three';

export const BLOCK_TYPES = {
  air:         { id: 0, name: 'air',         solid: false },
  soil:        { id: 1, name: 'soil',        solid: true, color: 0x8b6a44 },
  grass:       { id: 2, name: 'grass',       solid: true, color: 0x6cbf3f },
  wood:        { id: 3, name: 'wood',        solid: true, color: 0xa87c46 },
  stone:       { id: 4, name: 'stone',       solid: true, color: 0x97a1ab },
  crystal:     { id: 5, name: 'crystal',     solid: true, color: 0x86d8ff },
  leaf:        { id: 6, name: 'leaf',        solid: true, color: 0x3f9f4a },
  starbloom:   { id: 7, name: 'starbloom',   solid: true, color: 0xffd34d },
  bloomSeed:   { id: 8, name: 'bloomSeed',   solid: false, color: 0xbfe36b },
  starbloomSeed: { id: 9, name: 'starbloomSeed', solid: false, color: 0xffe066 },
};

const EYE_HEIGHT = 1.62;

// Unit cube faces, wound counter-clockwise as seen from outside.
const FACES = [
  { dir: [ 1, 0, 0], shade: 0.86, v: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { dir: [-1, 0, 0], shade: 0.86, v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [ 0, 1, 0], shade: 1.0,  v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { dir: [ 0,-1, 0], shade: 0.5,  v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [ 0, 0, 1], shade: 0.72, v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [ 0, 0,-1], shade: 0.72, v: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  constructor(scene, seaLevel = 8) {
    this.scene = scene;
    this.seaLevel = seaLevel;
    this.size = 64;
    this.center = this.size / 2;

    this.blocks = new Map();   // "x,y,z" -> { type, stage?, t?, grownTo?, loose? }
    this.tops = new Map();     // "x,z" -> top grass y
    this.growing = new Set();  // keys of seeds currently growing

    this.inventory = { wood: 0, stone: 0, crystal: 0, leaf: 0, starbloom: 0 };
    this.seedsFound = 0;
    this.seedsPlanted = 0;

    this.altarY = 0;
    this.dirty = true;
    this.mesh = null;

    this.group = new THREE.Group();
    scene.add(this.group);
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.95,
      metalness: 0.0,
    });

    // sprouts and progress bars for growing seeds
    this.sproutMeshes = new Map();
    this.progressBarMeshes = new Map();
    this.grownParticles = new Map();  // grownAt key -> { timer, particles }

    this.generateIsland();
    this.rebuild();
  }

  key(x, y, z) { return x + ',' + y + ',' + z; }

  getBlock(x, y, z) {
    if (y < 0) return { type: BLOCK_TYPES.air };
    return this.blocks.get(this.key(x, y, z)) || { type: BLOCK_TYPES.air };
  }

  isSolid(x, y, z) {
    const b = this.blocks.get(this.key(x, y, z));
    return !!b && b.type.solid === true;
  }

  setRaw(x, y, z, type) {
    if (y < 0) return;
    this.blocks.set(this.key(x, y, z), { type });
  }

  // ---------------------------------------------------------------- generation

  generateIsland() {
    this.blocks.clear();
    this.growing.clear();
    this.tops.clear();
    this.inventory = { wood: 0, stone: 0, crystal: 0, leaf: 0, starbloom: 0 };
    this.seedsFound = 0;
    this.seedsPlanted = 0;

    const c = this.center;
    const rng = mulberry32(1337);

    for (let x = 0; x < this.size; x++) {
      for (let z = 0; z < this.size; z++) {
        const dx = x + 0.5 - c;
        const dz = z + 0.5 - c;
        const dist = Math.hypot(dx, dz);
        const angle = Math.atan2(dz, dx);
        const edge = 20 + Math.sin(angle * 3) * 2.4 + Math.sin(angle * 7 + 1.2) * 1.4;
        if (dist > edge) continue;

        const top = 9 + Math.round(Math.sin(x * 0.22) * 1.1 + Math.cos(z * 0.19) * 1.1);
        for (let y = 4; y < top; y++) this.setRaw(x, y, z, BLOCK_TYPES.soil);
        this.setRaw(x, top, z, BLOCK_TYPES.grass);

        // tapered rocky underside, thickest at the middle
        const depth = Math.round((1 - dist / edge) * 4);
        for (let y = Math.max(0, 4 - depth); y < 4; y++) this.setRaw(x, y, z, BLOCK_TYPES.stone);

        this.tops.set(x + ',' + z, top);
      }
    }

    this.growTrees(rng);
    this.buildAltar();
    this.scatterSeeds(rng);
  }

  growTrees(rng) {
    const c = this.center;
    let planted = 0;
    for (let tries = 0; tries < 300 && planted < 5; tries++) {
      const x = 8 + Math.floor(rng() * (this.size - 16));
      const z = 8 + Math.floor(rng() * (this.size - 16));
      const top = this.tops.get(x + ',' + z);
      if (top === undefined) continue;
      if (Math.hypot(x - c, z - c) < 9) continue;
      if (this.blocks.has(this.key(x, top + 1, z))) continue;

      for (let i = 1; i <= 3; i++) this.setRaw(x, top + i, z, BLOCK_TYPES.wood);
      const canopy = [[0, 4, 0], [1, 4, 0], [-1, 4, 0], [0, 4, 1], [0, 4, -1], [0, 5, 0]];
      for (const [ox, oy, oz] of canopy) this.setRaw(x + ox, top + oy, z + oz, BLOCK_TYPES.leaf);
      planted++;
    }
  }

  buildAltar() {
    const cx = Math.floor(this.center);
    const cz = Math.floor(this.center);

    let baseTop = 0;
    for (let x = cx - 2; x <= cx + 2; x++) {
      for (let z = cz - 2; z <= cz + 2; z++) {
        const top = this.tops.get(x + ',' + z);
        if (top !== undefined) baseTop = Math.max(baseTop, top);
      }
    }

    this.altarY = baseTop + 1;
    for (let x = cx - 2; x <= cx + 2; x++) {
      for (let z = cz - 2; z <= cz + 2; z++) this.setRaw(x, this.altarY, z, BLOCK_TYPES.soil);
    }
    // glowing corner stones
    for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
      this.setRaw(cx + ox, this.altarY + 1, cz + oz, BLOCK_TYPES.crystal);
    }
  }

  scatterSeeds(rng) {
    const c = this.center;
    const spots = [];
    const keys = [...this.tops.keys()];

    // deterministic shuffle so the layout is stable between loads
    for (let i = keys.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [keys[i], keys[j]] = [keys[j], keys[i]];
    }

    for (const k of keys) {
      if (spots.length >= 6) break;
      const [x, z] = k.split(',').map(Number);
      if (Math.hypot(x - c, z - c) < 8) continue;
      const top = this.tops.get(k);
      if (this.blocks.has(this.key(x, top + 1, z))) continue;
      spots.push([x, top + 1, z]);
    }

    for (const [x, y, z] of spots) {
      this.blocks.set(this.key(x, y, z), {
        type: BLOCK_TYPES.starbloomSeed,
        stage: 0,
        t: 0,
        loose: true,
      });
    }
  }

  // ------------------------------------------------------------------ gameplay

  /** Returns {x,y,z} eye position standing on the island near the centre. */
  spawnPoint() {
    const c = this.center;
    for (let r = 0; r < 26; r++) {
      const x = Math.floor(c + 5 + r * 0.7);
      const z = Math.floor(c + 5 + r * 0.7);
      const top = this.tops.get(x + ',' + z);
      if (top === undefined) continue;
      if (this.blocks.has(this.key(x, top + 1, z))) continue;
      const px = x + 0.5;
      const pz = z + 0.5;
      const dx = c - px;
      const dz = c - pz;
      return {
        x: px,
        y: top + 1 + EYE_HEIGHT,
        z: pz,
        yaw: Math.atan2(-dx, -dz),
        pitch: -0.08,
      };
    }
    return { x: c, y: 24, z: c + 8, yaw: 0, pitch: -0.3 };
  }

  isAltar(cell) {
    const dx = cell.x + 0.5 - this.center;
    const dz = cell.z + 0.5 - this.center;
    return Math.hypot(dx, dz) <= 3.6 && cell.y >= this.altarY + 1;
  }

  /** Break / collect the block in `cell`. Returns 'seed' | 'block' | null. */
  harvest(cell) {
    const key = this.key(cell.x, cell.y, cell.z);
    const b = this.blocks.get(key);
    if (!b) return null;

    if (b.loose) {
      this.blocks.delete(key);
      this.seedsFound++;
      this.inventory.starbloom++;
      this.dirty = true;
      return 'seed';
    }

    if (!b.type.solid) return null;
    if (b.type === BLOCK_TYPES.bloomSeed || b.type === BLOCK_TYPES.starbloomSeed) return null;

    this.blocks.delete(key);
    this.growing.delete(key);
    this.dirty = true;

    const name = b.type.name;
    if (name === 'wood') this.inventory.wood++;
    else if (name === 'stone') this.inventory.stone++;
    else if (name === 'crystal') this.inventory.crystal++;
    else if (name === 'leaf') this.inventory.leaf++;
    else if (name === 'starbloom') this.inventory.starbloom++;
    return 'block';
  }

  /** Plant a seed into the empty `cell` (which must sit on soil/grass). */
  plant(cell) {
    const existing = this.getBlock(cell.x, cell.y, cell.z);
    if (existing.type !== BLOCK_TYPES.air) return null;

    const below = this.getBlock(cell.x, cell.y - 1, cell.z);
    const ground = below.type;
    if (ground !== BLOCK_TYPES.soil && ground !== BLOCK_TYPES.grass && ground !== BLOCK_TYPES.starbloom) {
      return null;
    }

    // A planted seed grows through stages 0-3 over growTime seconds, then becomes its grownTo block.
    const key = this.key(cell.x, cell.y, cell.z);

    if (this.isAltar(cell) && this.inventory.starbloom > 0) {
      this.inventory.starbloom--;
      this.seedsPlanted++;
      this.blocks.set(key, {
        type: BLOCK_TYPES.starbloomSeed,
        stage: 0,
        t: 0,
        grownTo: BLOCK_TYPES.starbloom,
        growTime: 3.4,
      });
      this.growing.add(key);
      this.dirty = true;
      return 'starbloom';
    }

    const choices = [BLOCK_TYPES.wood, BLOCK_TYPES.leaf, BLOCK_TYPES.stone, BLOCK_TYPES.crystal];
    const grownTo = choices[Math.floor(Math.random() * choices.length)];
    this.blocks.set(key, {
      type: BLOCK_TYPES.bloomSeed,
      stage: 0,
      t: 0,
      grownTo,
      growTime: 2.2,
    });
    this.growing.add(key);
    this.dirty = true;
    return 'bloom';
  }

  update(dt) {
    for (const key of [...this.growing]) {
      const b = this.blocks.get(key);
      if (!b) { this.growing.delete(key); continue; }

      b.t += dt;
      const stage = Math.min(3, Math.floor((b.t / b.growTime) * 3));
      if (stage !== b.stage) {
        b.stage = stage;
        this.dirty = true;
      }

      if (b.t >= b.growTime) {
        this.growing.delete(key);
        this.blocks.set(key, { type: b.grownTo || BLOCK_TYPES.leaf });
        this.dirty = true;

        // spawn particle burst
        this.spawnGrowParticles(key, b.grownTo);

        // play chime
        this.playGrowChime();
      }
    }

    // update and cleanup grown particles
    for (const [key, data] of [...this.grownParticles]) {
      data.timer -= dt;
      if (data.timer <= 0) {
        // remove particle meshes
        data.particles.forEach(p => {
          this.group.remove(p);
          p.geometry.dispose();
          p.material.dispose();
        });
        this.grownParticles.delete(key);
      }
    }

    if (this.dirty) {
      this.dirty = false;
      this.rebuild();
    }
  }

  reset() {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.sproutMeshes.clear();
  this.progressBarMeshes.clear();
    this.grownParticles.clear();
    this.generateIsland();
    this.dirty = false;
    this.rebuild();
  }

  /** Spawn a particle burst when a seed finishes growing. */
  spawnGrowParticles(cell, grownTo) {
    const key = this.key(cell.x, cell.y, cell.z);
    const particles = [];
    const colors = [0xff0000, 0xffff00, 0x00ff00];
    const rng = mulberry32(cell.x * 1000 + cell.y * 100 + cell.z);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + rng() * 0.5;
      const speed = 0.3 + rng() * 0.4;
      const vel = [Math.cos(angle) * speed, 0.5 + rng() * 0.5, Math.sin(angle) * speed];
      const size = 0.08 + rng() * 0.12;
      const color = colors[Math.floor(rng() * 3)];
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(size, size, size),
        new THREE.MeshBasicMaterial({ color })
      );
      mesh.position.set(cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
      this.group.add(mesh);
      particles.push({ mesh, vel, t: 0, maxT: 1.2 + rng() * 0.4 });
    }
    this.grownParticles.set(key, { timer: 2.0, particles });
  }

  /** Play a chime when a seed finishes growing. */
  playGrowChime() {
    if (!this.audioCtx) {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) this.audioCtx = new Ctx();
      } catch {
        this.audioCtx = null;
      }
    }
    if (!this.audioCtx) return;
    try {
      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523, now); // C5
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.0, now + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    } catch {
      // never break the game
    }
  }

  // ------------------------------------------------------------------ rendering

  isOpaque(x, y, z) {
    const b = this.blocks.get(this.key(x, y, z));
    return !!b && b.type.solid === true && b.stage === undefined;
  }

  colorFor(b) {
    if (b.loose) return 0xffe066;
    if (b.grownTo && b.stage < 3) {
      const sprout = new THREE.Color(0xb6e86a);
      const target = new THREE.Color(b.grownTo.color);
      return sprout.clone().lerp(target, b.stage / 3).getHex();
    }
    return b.type.color;
  }

  rebuild() {
    const positions = [];
    const colors = [];
    const tmp = new THREE.Color();

    for (const [key, b] of this.blocks) {
      const parts = key.split(',');
      const x = +parts[0];
      const y = +parts[1];
      const z = +parts[2];

      let x0 = x, x1 = x + 1, y0 = y, y1 = y + 1, z0 = z, z1 = z + 1;

      if (b.loose) {
        const s = 0.42;
        const cx = x + 0.5, cz = z + 0.5;
        x0 = cx - s / 2; x1 = cx + s / 2;
        z0 = cz - s / 2; z1 = cz + s / 2;
        y0 = y + 0.08; y1 = y + 0.08 + s;
      } else if (b.stage !== undefined && b.stage < 3) {
        const s = 0.34 + b.stage * 0.2;
        const h = 0.35 + b.stage * 0.3;
        const cx = x + 0.5, cz = z + 0.5;
        x0 = cx - s / 2; x1 = cx + s / 2;
        z0 = cz - s / 2; z1 = cz + s / 2;
        y0 = y + 0.02; y1 = y + h;
      }

      tmp.setHex(this.colorFor(b));
      const growing = b.loose || (b.stage !== undefined && b.stage < 3);

      for (const f of FACES) {
        if (growing) {
          if (f.dir[1] === -1 && this.isOpaque(x, y - 1, z)) continue;
        } else if (this.isOpaque(x + f.dir[0], y + f.dir[1], z + f.dir[2])) {
          continue;
        }

        const q = f.v.map(([vx, vy, vz]) => [
          vx ? x1 : x0,
          vy ? y1 : y0,
          vz ? z1 : z0,
        ]);
        const order = [0, 1, 2, 0, 2, 3];
        for (const i of order) {
          positions.push(q[i][0], q[i][1], q[i][2]);
          colors.push(tmp.r * f.shade, tmp.g * f.shade, tmp.b * f.shade);
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

        if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = geometry;
    } else {
      this.mesh = new THREE.Mesh(geometry, this.material);
      this.mesh.castShadow = true;
      this.mesh.receiveShadow = true;
      this.group.add(this.mesh);
    }

    // add sprout meshes and progress bars for growing seeds
    this.addSproutsAndBars();
  }

  /** Add sprout mesh and progress bar above each growing seed. */
  addSproutsAndBars() {
    // remove old sprout/progress meshes not associated with current blocks
    const currentSproutKeys = new Set();
    const currentBarKeys = new Set();

    for (const [key, b] of this.blocks) {
      if (b.stage !== undefined && b.stage < 3) {
        currentSproutKeys.add(key);
        currentBarKeys.add(key);
      }
    }

    // remove sprout meshes that are no longer needed
    for (const [key, mesh] of [...this.sproutMeshes]) {
      if (!currentSproutKeys.has(key)) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.sproutMeshes.delete(key);
      }
    }
    // remove progress bar meshes that are no longer needed
    for (const [key, mesh] of [...this.progressBarMeshes]) {
      if (!currentBarKeys.has(key)) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.progressBarMeshes.delete(key);
      }
    }

    // add/update sprout meshes and progress bars for current growing seeds
    for (const [key, b] of this.blocks) {
      if (b.stage === undefined || b.stage >= 3) continue;

      currentSproutKeys.delete(key);
      currentBarKeys.delete(key);

      const parts = key.split(',');
      const x = +parts[0];
      const y = +parts[1];
      const z = +parts[2];

      const stage = b.stage; // 0, 1, 2, or 3
      const growTime = b.growTime || 2.2;
      const progress = Math.min(1, b.t / growTime);

      // create sprout mesh - a small green cube that scales through stages
      const s = 0.34 + stage * 0.2; // base size per stage
      const cx = x + 0.5, cz = z + 0.5;
      const sproutGeom = new THREE.BoxGeometry(s * 0.8, s * 1.2, s * 0.8);
      const sproutColor = new THREE.Color(0xb6e86a);
      const targetColor = new THREE.Color(b.grownTo?.color ?? 0xffffff);
      const lerpColor = sproutColor.clone().lerp(targetColor, stage / 3);
      const sprout = new THREE.Mesh(sproutGeom, new THREE.MeshBasicMaterial({ color: lerpColor.getHex(), transparent: true, opacity: 0.9 }));
      sprout.position.set(cx - s * 0.4, y + s * 0.65, cz);
      this.group.add(sprout);
      this.sproutMeshes.set(key, sprout);

      // create progress bar - a thin colored quad above the sprout
      const barWidth = s * 0.6;
      const barHeight = 0.04;
      const barDepth = 0.02;
      const barGeo = new THREE.BoxGeometry(barWidth, barHeight, barDepth);
      const barColor = new THREE.Color(0xffe066); // gold color
      const bar = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: barColor.getHex(), transparent: true, opacity: 0.8 }));
      bar.position.set(cx, y + s * 0.95, cz);
      // scale bar width to show progress
      bar.scale.x = progress; // will be updated each frame
      this.group.add(bar);
      this.progressBarMeshes.set(key, bar);
    }

    // remove any remaining old meshes
    for (const key of currentSproutKeys) {
      this.sproutMeshes.delete(key);
    }
    for (const key of currentBarKeys) {
      this.progressBarMeshes.delete(key);
    }
  }
}

export { EYE_HEIGHT };

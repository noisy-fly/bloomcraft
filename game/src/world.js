export class World {
  constructor(scene, seaLevel) {
    this.scene = scene;
    this.seaLevel = seaLevel;
    this.size = WORLD_SIZE;
    this.blocks = new Map(); // key: "x,y,z" -> block data
    this.grid = {};
    this.pendingGrows = [];
    this.blockMeshes = new Map();
    this.groundLevel = 2; // tracked ground y-level
    this.createBlockMeshes();
    this.generateIsland();

    // Initialize sound context
    this.initSoundContext();
  }

  initSoundContext() {
    // Ensure WebAudio context is running
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      // Create a single oscillator we can reuse
      this.soundCtx = ctx;
    } catch (e) {
      this.soundCtx = null;
    }
  }

  playSound(type) {
    if (!this.soundCtx) return;
    try {
      const oscillator = this.soundCtx.createOscillator();
      const gainNode = this.soundCtx.createGain();

      const typeMap = {
        plant: { freq: 440, type: 'sine' },
        grow: { freq: 392, type: 'triangle' },
        harvest: { freq: 523, type: 'square' },
        place: { freq: 349, type: 'sine' },
        win: { freq: 523, type: 'sine' }
      };

      const td = typeMap[type] || typeMap.plant;
      oscillator.type = td.type;
      oscillator.frequency.value = td.freq;
      oscillator.connect(gainNode).connect(this.soundCtx.destination);
      oscillator.start();

      gainNode.gain.setTargetAtTime(0.1, this.soundCtx.currentTime, 0.05);
      gainNode.gain.exponentialRampToValueAtTime(0.001, this.soundCtx.currentTime + 0.1);
    } catch (e) {
      // Sound failed silently
    }
  }

  // ... rest of world methods stay the same, but I'll rewrite the key parts

  key(x, y, z) {
    return `${x},${y},${z}`;
  }

  getBlock(x, y, z) {
    if (x < 0 || x >= this.size || z < 0 || z >= this.size || y < 0) return BLOCK_TYPES.air;
    const k = this.key(x, y, z);
    return this.blocks.get(k) || BLOCK_TYPES.air;
  }

  setBlock(x, y, z, blockType) {
    if (x < 0 || x >= this.size || z < 0 || z >= this.size || y < 0) return;
    const k = this.key(x, y, z);
    this.blocks.set(k, { type: blockType });
    this.grid[k] = true;
    this.updateMesh(x, y, z);
  }

  // Block type definitions
  static get BLOCK_TYPES() { return BLOCK_TYPES; }

  // Generate a floating island with soil, grass, trees, seeds, water pools
  generateIsland() {
    const half = Math.floor(this.size / 2);

    // Reset all
    this.blocks.clear();
    this.grid = {};
    this.blockMeshes.forEach((mesh, key) => {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    });
    this.blockMeshes.clear();

    // Create floating island base
    for (let x = 0; x < this.size; x++) {
      for (let z = 0; z < this.size; z++) {
        const dx = x - half;
        const dz = z - half;
        const dist = Math.sqrt(dx * dx + dz * dz);

        // Island rim at ~30-40 from center
        if (dist > 25 && dist < 35) {
          for (let y = 6; y <= 10; y++) {
            this.setBlock(x, y, z, BLOCK_TYPES.soil);
          }
          this.setBlock(x, 11, z, BLOCK_TYPES.grass);
        }
      }
    }

    // Create central high point
    for (let x = half - 10; x <= half + 10; x++) {
      for (let z = half - 10; z <= half + 10; z++) {
        if (x >= 0 && x < this.size && z >= 0 && z < this.size) {
          const y = 8 + Math.floor(Math.sin(x * 0.3) * Math.cos(z * 0.3) * 3);
          for (let yy = 8; yy <= Math.max(y, 8); yy++) {
            this.setBlock(x, yy, z, BLOCK_TYPES.soil);
          }
          const topY = Math.max(y, 8) + 1;
          this.setBlock(x, topY, z, BLOCK_TYPES.grass);
        }
      }
    }

    // Create water pools around the edges
    for (let i = 0; i < 3; i++) {
      const px = Math.floor(Math.random() * (this.size - 20) + 10);
      const pz = Math.floor(Math.random() * (this.size - 20) + 10);
      const py = 4;
      for (let x = px; x < px + 6; x++) {
        for (let z = pz; z < pz + 6; z++) {
          if (x >= 0 && x < this.size && z >= 0 && z < this.size) {
            for (let y = py; y <= 8; y++) {
              this.setBlock(x, y, z, BLOCK_TYPES.air);
            }
          }
        }
      }
    }

    // Scatter seeds around the island
    this.scatterSeeds();

    // Generate trees
    this.generateTrees();

    // Create altar at the summit
    this.createAltar();
  }

  scatterSeeds() {
    const half = Math.floor(this.size / 2);
    const numStarbloomSeeds = 6;

    // Place Starbloom seeds hidden around the island (for the win condition)
    for (let i = 0; i < numStarbloomSeeds; i++) {
      let placed = false;
      let attempts = 0;
      while (!placed && attempts < 20) {
        const x = Math.floor(Math.random() * (this.size - 30) + 5);
        const z = Math.floor(Math.random() * (this.size - 30) + 5);
        const y = 6;
        const k = this.key(x, y, z);
        if (!this.blocks.has(k)) {
          this.setBlock(x, y, z, { type: BLOCK_TYPES.starbloom, stage: 0, isSeed: true });
          placed = true;
        }
        attempts++;
      }
    }
  }

  generateTrees() {
    const numTrees = 3;
    for (let t = 0; t < numTrees; t++) {
      const tx = Math.floor(Math.random() * (this.size - 20) + 8);
      const tz = Math.floor(Math.random() * (this.size - 20) + 8);
      const ty = 6;

      // Trunk (wood)
      for (let y = 0; y < 4; y++) {
        this.setBlock(tx, ty + y, tz, BLOCK_TYPES.wood);
      }

      // Leaves (simple 2x2 cube above)
      this.setBlock(tx, ty + 4, tz, BLOCK_TYPES.leaf);
      this.setBlock(tx + 1, ty + 4, tz, BLOCK_TYPES.leaf);
      this.setBlock(tx, ty + 4, tz + 1, BLOCK_TYPES.leaf);
      this.setBlock(tx + 1, ty + 4, tz + 1, BLOCK_TYPES.leaf);
    }
  }

  createAltar() {
    const half = Math.floor(this.size / 2);
    // Altar platform
    for (let x = half - 2; x <= half + 2; x++) {
      for (let z = half - 2; z <= half + 2; z++) {
        if (x >= 0 && x < this.size && z >= 0 && z < this.size) {
          this.setBlock(x, 12, z, BLOCK_TYPES.soil);
        }
      }
    }
    // Altar structure with Starbloom blocks
    for (let x = half - 1; x <= half + 1; x++) {
      for (let z = half - 1; z <= half + 1; z++) {
        if (x >= 0 && x < this.size && z >= 0 && z < this.size) {
          this.setBlock(x, 13, z, BLOCK_TYPES.starbloom);
        }
      }
    }
  }

  // Try to plant a seed at position (x, y, z) with seed type name
  tryPlantSeed(x, y, z, seedTypeName) {
    const block = this.getBlock(x, y, z);
    if (block.type.id !== BLOCK_TYPES.soil.id) return false;

    const seedInfo = SEED_TYPES[seedTypeName];
    if (!seedInfo) return false;

    // Plant the seed - replace soil with seedling at stage 0
    this.setBlock(x, y, z, { type: BLOCK_TYPES.starbloom, stage: 0, seedType: seedTypeName });
    return true;
  }

  // Grow a seed one stage
  growSeed(x, y, z) {
    const k = this.key(x, y, z);
    const seedData = this.blocks.get(k);
    if (!seedData || !seedData.type.isSeed) return false;

    seedData.stage++;
    const seedInfo = SEED_TYPES[seedData.type.seedType || ''];
    const stages = seedInfo ? seedInfo.stages : 3;
    const isFinalStage = seedData.stage >= stages;

    if (isFinalStage) {
      // Grown block - replace with the grown type
      const grownType = BLOCK_TYPES[seedInfo.growsTo] || BLOCK_TYPES.wood;
      this.setBlock(x, y, z, { type: grownType });
      // Play grow sound completed
      this.playSound('grow');
      return { type: grownType, grown: true };
    }

    this.updateMesh(x, y, z);
    this.playSound('grow');
    return { stage: seedData.stage };
  }

  updateMesh(x, y, z) {
    // Remove old mesh if exists
    const oldKey = this.key(x, y, z);
    const oldMesh = this.blockMeshes.get(oldKey);
    if (oldMesh) {
      this.scene.remove(oldMesh);
      oldMesh.geometry.dispose();
      oldMesh.material.dispose();
      this.blockMeshes.delete(oldKey);
    }

    const blockData = this.getBlock(x, y, z);
    const blockType = blockData.type;

    if (blockType.id === BLOCK_TYPES.air.id) return;

    // Create a simple cube for the block with proper coloring
    // and stage-based visual progression for growing plants
    const size = 1;
    const geometry = new THREE.BoxGeometry(size, size, size);

    // Colors based on block type and growth stage
    const stageColors = {
      // Seedling stages (dimmer gold)
      1: new THREE.Color(0xFFD700).multiplyScalar(0.7),
      2: new THREE.Color(0xFFD700).multiplyScalar(0.85),
      // Full grown (normal color)
      grown: new THREE.Color(0xFFD700),
    };

    // Colors based on block type
    const typeColors = {
      soil: new THREE.Color(0x8B6E3E),
      grass: new THREE.Color(0x7CFC00),
      wood: new THREE.Color(0xDEB887),
      stone: new THREE.Color(0x708090),
      crystal: new THREE.Color(0xB0C4DE),
      leaf: new THREE.Color(0x228B22),
      starbloom: new THREE.Color(0xFFD700),
    };

    let color;
    if (blockType.name === 'starbloom' && blockData.stage > 0) {
      // Use stage-based color for growing starbloom
      color = stageColors[blockData.stage] || stageColors.grown;
    } else {
      color = typeColors[blockType.name] || new THREE.Color(0x7f7f7f);
    }
    const material = new THREE.MeshStandardMaterial({ color: color.value, flatShading: true });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.blockMeshes.set(oldKey, mesh);
  }

  // Harvest a grown block
  harvestBlock(x, y, z) {
    const k = this.key(x, y, z);
    const blockData = this.blocks.get(k);
    if (!blockData) return null;

    const blockType = blockData.type;
    // Remove the block
    this.setBlock(x, y, z, BLOCK_TYPES.air);

    // Add to inventory
    if (blockType.id === BLOCK_TYPES.wood.id) inventory.wood = (inventory.wood || 0) + 1;
    if (blockType.id === BLOCK_TYPES.stone.id) inventory.stone = (inventory.stone || 0) + 1;
    if (blockType.id === BLOCK_TYPES.crystal.id) inventory.crystal = (inventory.crystal || 0) + 1;
    if (blockType.id === BLOCK_TYPES.leaf.id) inventory.leaf = (inventory.leaf || 0) + 1;
    if (blockType.id === BLOCK_TYPES.starbloom.id) {
      inventory.starbloom = (inventory.starbloom || 0) + 1;
      seedsFound++;
      this.playSound('harvest');
    }

    return { type: blockType.name, id: blockType.id };
  }

  // Check if position is solid for collision
  isSolid(x, y, z) {
    const block = this.getBlock(x, y, z);
    return block.solid;
  }

  // Place a block from inventory at position
  placeBlock(x, y, z, blockTypeName) {
    const blockType = BLOCK_TYPES[blockTypeName];
    if (!blockType) return false;

    // Check target position is air
    const target = this.getBlock(x, y, z);
    if (target.type.id !== BLOCK_TYPES.air.id) return false;

    this.setBlock(x, y, z, blockType);
    // Remove from inventory
    if (blockTypeName === 'wood') inventory.wood = Math.max(0, (inventory.wood || 0) - 1);
    if (blockTypeName === 'stone') inventory.stone = Math.max(0, (inventory.stone || 0) - 1);
    if (blockTypeName === 'crystal') inventory.crystal = Math.max(0, (inventory.crystal || 0) - 1);
    if (blockTypeName === 'leaf') inventory.leaf = Math.max(0, (inventory.leaf || 0) - 1);
    if (blockTypeName === 'starbloom') inventory.starbloom = Math.max(0, (inventory.starbloom || 0) - 1);

    return true;
  }

  // Reset the world (for restart)
  reset() {
    // Clear all block meshes
    this.blockMeshes.forEach((mesh, key) => {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    });
    this.blockMeshes.clear();
    this.blocks.clear();
    this.grid = {};

    // Regenerate
    this.generateIsland();
    seedsFound = 0;
    seedsPlanted = 0;
    inventory = { wood: 0, stone: 0, crystal: 0, leaf: 0, starbloom: 0 };
  }
}

// Block type definitions
const BLOCK_TYPES = {
  air: { id: 0, name: 'air', solid: false, collidable: false, growable: false, placeable: true },
  soil: { id: 1, name: 'soil', solid: true, collidable: false, growable: true, plantable: true, placeable: true },
  grass: { id: 2, name: 'grass', solid: true, collidable: false, growable: false, placeable: true },
  wood: { id: 3, name: 'wood', solid: true, collidable: true, growable: false, placeable: true },
  stone: { id: 4, name: 'stone', solid: true, collidable: true, growable: false, placeable: true },
  crystal: { id: 5, name: 'crystal', solid: true, collidable: true, growable: false, placeable: true },
  leaf: { id: 6, name: 'leaf', solid: true, collidable: false, growable: false, placeable: true },
  starbloom: { id: 7, name: 'starbloom', solid: true, collidable: true, growable: false, placeable: true, isSeed: true, growStage: 0 },
};

// Seed types and their growth properties
const SEED_TYPES = {
  acorn: { name: 'acorn', growsTo: 'wood', stages: 3, color: '#8B4513' },
  stone_seed: { name: 'stone_seed', growsTo: 'stone', stages: 3, color: '#708090' },
  crystal_seed: { name: 'crystal_seed', growsTo: 'crystal', stages: 3, color: '#b0c4de' },
  leaf_seed: { name: 'leaf_seed', growsTo: 'leaf', stages: 3, color: '#228B22' },
  starbloom_seed: { name: 'starbloom_seed', growsTo: 'starbloom', stages: 4, color: '#ffd700' },
};
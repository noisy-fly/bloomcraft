import THREE from 'three';
import { EYE_HEIGHT } from './world.js';

const PLAYER_RADIUS = 0.32;
const BODY_HEIGHT = 1.8;
const WALK_SPEED = 5.2;
const JUMP_SPEED = 7.4;
const GRAVITY = 24;

const SOUNDS = {
  plant:  { freq: 440, type: 'sine',     dur: 0.16 },
  grow:   { freq: 392, type: 'triangle', dur: 0.14 },
  harvest:{ freq: 523, type: 'square',   dur: 0.1 },
  collect:{ freq: 660, type: 'sine',     dur: 0.18 },
  place:  { freq: 349, type: 'sine',     dur: 0.12 },
  win:    { freq: 784, type: 'sine',     dur: 0.5 },
  fall:   { freq: 180, type: 'sawtooth', dur: 0.35 },
};

export class Input {
  constructor(camera, domElement, world) {
    this.camera = camera;
    this.dom = domElement;
    this.world = world;

    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.velY = 0;
    this.onGround = false;
    this.enabled = false;

    this.lockFailed = false;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;

    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 8;

    this.audioCtx = null;
    this.onRestart = null;

    camera.rotation.order = 'YXZ';
    this.bind();
  }

  applyRotation() {
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  bind() {
    const dom = this.dom;

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === dom) this.lockFailed = false;
    });

    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.unlockAudio();

      const locked = document.pointerLockElement === dom;
      if (!locked && !this.lockFailed) {
        // Pointer lock needs a user gesture; this click supplies it.
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        try {
          const p = dom.requestPointerLock();
          if (p && typeof p.catch === 'function') p.catch(() => { this.lockFailed = true; });
        } catch {
          this.lockFailed = true;
        }
        return;
      }

      this.interact(e.button);
    });

    dom.addEventListener('mouseup', () => { this.dragging = false; });
    window.addEventListener('blur', () => { this.keys.clear(); this.dragging = false; });

    document.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      const locked = document.pointerLockElement === dom;
      if (!locked && !this.dragging) return;

      const dx = locked ? e.movementX : e.clientX - this.lastX;
      const dy = locked ? e.movementY : e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      this.look(dx, dy);
    });

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
      if (e.code === 'KeyR' && this.enabled) {
        if (this.onRestart) this.onRestart();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  look(dx, dy) {
    const sensitivity = 0.0025;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
    this.applyRotation();
  }

  // --------------------------------------------------------------- interaction

  raycast() {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    if (!this.world.mesh) return null;

    const hits = this.raycaster.intersectObject(this.world.mesh, false);
    if (!hits.length) return null;

    const hit = hits[0];
    const normal = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
    const point = hit.point.clone().addScaledVector(normal, -0.02);

    return {
      cell: { x: Math.floor(point.x), y: Math.floor(point.y), z: Math.floor(point.z) },
      normal,
      distance: hit.distance,
    };
  }

  interact(button) {
    const hit = this.raycast();
    if (!hit) return;

    if (button === 0) {
      const result = this.world.harvest(hit.cell);
      if (result === 'seed') this.playSound('collect');
      else if (result === 'block') this.playSound('harvest');
    } else if (button === 2) {
      const target = {
        x: hit.cell.x + hit.normal.x,
        y: hit.cell.y + hit.normal.y,
        z: hit.cell.z + hit.normal.z,
      };
      const result = this.world.plant(target);
      if (result === 'starbloom') this.playSound('plant');
      else if (result === 'bloom') this.playSound('grow');
    }
  }

  // ------------------------------------------------------------------ movement

  collides(px, py, pz) {
    const r = PLAYER_RADIUS;
    const minX = Math.floor(px - r);
    const maxX = Math.floor(px + r);
    const minY = Math.floor(py - EYE_HEIGHT + 0.001);
    const maxY = Math.floor(py + (BODY_HEIGHT - EYE_HEIGHT) - 0.001);
    const minZ = Math.floor(pz - r);
    const maxZ = Math.floor(pz + r);

    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (let z = minZ; z <= maxZ; z++) {
          if (this.world.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  update(dt) {
    const pos = this.camera.position;

    let forward = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;

    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let dx = -sin * forward + cos * strafe;
    let dz = -cos * forward - sin * strafe;
    const len = Math.hypot(dx, dz);
    if (len > 0) { dx /= len; dz /= len; }

    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.75 : 1;
    const step = WALK_SPEED * sprint * dt;

    if (dx !== 0 || dz !== 0) {
      const nx = pos.x + dx * step;
      const nz = pos.z + dz * step;
      if (!this.collides(nx, pos.y, nz)) {
        pos.x = nx;
        pos.z = nz;
      } else {
        if (!this.collides(nx, pos.y, pos.z)) pos.x = nx;
        if (!this.collides(pos.x, pos.y, nz)) pos.z = nz;
      }
    }

    if (this.onGround && (this.keys.has('Space'))) {
      this.velY = JUMP_SPEED;
      this.onGround = false;
    }

    this.velY -= GRAVITY * dt;
    const ny = pos.y + this.velY * dt;

    if (this.collides(pos.x, ny, pos.z)) {
      if (this.velY < 0) this.onGround = true;
      this.velY = 0;
    } else {
      pos.y = ny;
      this.onGround = false;
    }
  }

  // ------------------------------------------------------------------- audio

  unlockAudio() {
    if (!this.audioCtx) {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) this.audioCtx = new Ctx();
      } catch {
        this.audioCtx = null;
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  playSound(name) {
    if (!this.audioCtx) this.unlockAudio();
    const ctx = this.audioCtx;
    if (!ctx) return;

    const sound = SOUNDS[name] || SOUNDS.plant;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = sound.type;
      osc.frequency.setValueAtTime(sound.freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + sound.dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + sound.dur + 0.02);
    } catch {
      // audio is a nicety; never let it break the game
    }
  }
}

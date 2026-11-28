import THREE from 'three';
import { World } from './world.js';
import { Input } from './input.js';

const clock = new THREE.Clock();
const WIN_PLANTS = 6;

let renderer;
let scene;
let camera;
let world;
let input;

let state = 'title'; // title | playing | falling | won
let fallTime = 0;
let titleAngle = 0;

const $ = (id) => document.getElementById(id);

function init() {
  const canvas = $('game');

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fd0ff);
  scene.fog = new THREE.Fog(0x8fd0ff, 60, 140);

  scene.add(new THREE.HemisphereLight(0xd8efff, 0x4c6b3c, 1.0));

  const sun = new THREE.DirectionalLight(0xfff2d0, 2.0);
  sun.position.set(42, 70, 26);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -60;
  sun.shadow.camera.right = 60;
  sun.shadow.camera.top = 60;
  sun.shadow.camera.bottom = -60;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 200;
  sun.shadow.bias = -0.0008;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);

  camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 400);

  world = new World(scene, 8);

  const spawn = world.spawnPoint();
  camera.position.set(spawn.x, spawn.y, spawn.z);

  input = new Input(camera, canvas, world);
  input.yaw = spawn.yaw;
  input.pitch = spawn.pitch;
  input.applyRotation();

  // The island is visible immediately: the camera sits on it from frame one,
  // and the title screen renders on top of the live scene.
  frameTitleCamera(0);

  $('startBtn').addEventListener('click', startGame);
  $('restartBtn').addEventListener('click', () => {
    resetWorld();
    startGame();
  });
  $('winRestartBtn').addEventListener('click', () => {
    resetWorld();
    startGame();
  });

  input.onRestart = () => {
    resetWorld();
    startGame();
  };

  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && state === 'playing') {
      // release the mouse so the player can interact with the page again
      if (document.exitPointerLock) document.exitPointerLock();
    }
  });

  updateHUD();
  animate();
}

function onResize() {
  if (!renderer || !camera) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function frameTitleCamera(dt) {
  titleAngle += dt * 0.12;
  const c = world.center;
  camera.position.set(c + Math.sin(titleAngle) * 30, 25, c + Math.cos(titleAngle) * 30);
  camera.lookAt(c, 12, c);
}

function startGame() {
  input.unlockAudio();
  $('title').classList.add('hidden');
  $('failOverlay').classList.add('hidden');
  $('winOverlay').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('controls').classList.remove('hidden');
  $('crosshair').classList.remove('hidden');

  const spawn = world.spawnPoint();
  camera.position.set(spawn.x, spawn.y, spawn.z);
  input.yaw = spawn.yaw;
  input.pitch = spawn.pitch;
  input.velY = 0;
  input.onGround = false;
  input.applyRotation();
  input.enabled = true;

  fallTime = 0;
  state = 'playing';

  const canvas = $('game');
  if (canvas.requestPointerLock) {
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => { input.lockFailed = true; });
    } catch {
      input.lockFailed = true;
    }
  }
}

function resetWorld() {
  world.reset();
  $('failOverlay').classList.add('hidden');
  $('winOverlay').classList.add('hidden');
  updateHUD();
}

function showFail() {
  state = 'falling';
  fallTime = 0;
  input.enabled = false;
  if (document.exitPointerLock) document.exitPointerLock();
  $('failOverlay').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('controls').classList.add('hidden');
  $('crosshair').classList.add('hidden');
  input.playSound('fall');
}

function showWin() {
  state = 'won';
  input.enabled = false;
  if (document.exitPointerLock) document.exitPointerLock();
  $('winOverlay').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('controls').classList.add('hidden');
  $('crosshair').classList.add('hidden');
  input.playSound('win');
}

function updateHUD() {
  $('seedsPanel').textContent = `Starbloom seeds: ${world.seedsFound} / 6`;
  $('plantedPanel').textContent = `Planted on the altar: ${world.seedsPlanted} / 6`;

  // twist HUD lines
  $('seedsPanel').textContent = `Seeds planted: ${world.seedsPlanted} / 6`;
  const grownCount = world.blocks.size - world.seedsPlanted; // approximate grown blocks
  $('goalPanel').textContent = `Grown into blocks: ${Math.floor(grownCount)}`;

  const inv = $('inventoryPanel');
  const counts = [
    ['W', world.inventory.wood],
    ['S', world.inventory.stone],
    ['C', world.inventory.crystal],
    ['L', world.inventory.leaf],
    ['★', world.inventory.starbloom],
  ];
  inv.innerHTML = '';
  for (const [label, count] of counts) {
    const slot = document.createElement('div');
    slot.className = 'inv-slot';
    slot.textContent = count > 0 ? `${label}${count}` : '';
    inv.appendChild(slot);
  }
}

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);

  // update progress bar scales for growing seeds
  for (const [key, bar] of [...world.progressBarMeshes]) {
    const b = world.blocks.get(key);
    if (b && b.stage !== undefined && b.stage < 3) {
      const growTime = b.growTime || 2.2;
      const progress = Math.min(1, b.t / growTime);
      bar.scale.x = progress;
    }
  }

  if (state === 'title') {
    frameTitleCamera(dt);
    world.update(dt);
  } else if (state === 'playing') {
    input.update(dt);
    world.update(dt);
    updateHUD();

    // The camera is the eye; falling well below the island means a wipe-out.
    if (camera.position.y < -4) showFail();

    if (world.seedsPlanted >= WIN_PLANTS) showWin();
  } else if (state === 'falling') {
    fallTime += dt;
    world.update(dt);
    if (fallTime > 2.2) {
      resetWorld();
      startGame();
    }
  } else {
    world.update(dt);
  }

  renderer.render(scene, camera);
}

init();
import * as THREE from 'three';
import { World } from './world.js';
import { Input } from './input.js';

const WORLD_SIZE = 64;
const SEA_LEVEL = 8;

let world;
let input;
let renderer;
let scene;
let camera;
let clock = new THREE.Clock();

let gameState = 'title'; // title, playing, paused, gameover, resting
let seedsFound = 0;
let seedsPlanted = 0;
let inventory = { wood: 0, stone: 0, crystal: 0, leaf: 0, starbloom: 0 };
let failTimer = 0;
const FAIL_DELAY = 3000; // seconds to wait before restart after falling

function init() {
  const canvas = document.getElementById('game');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87CEEB);
  scene.fog = new THREE.Fog(0x87CEEB, 20, 60); // atmospheric fog

  // Add ambient lighting
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambientLight);

  // Add directional light (sun) with shadows
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
  dirLight.position.set(10, 20, 10);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.width = 1024;
  dirLight.shadow.mapSize.height = 1024;
  dirLight.shadow.bias = -0.0001;
  scene.add(dirLight);

  // Create a ground plane for shadow reception
  const groundGeo = new THREE.PlaneGeometry(100, 100);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x555555, transparent: true, opacity: 0.001 });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(8, 4, 8);

  world = new World(scene, SEA_LEVEL);
  world.generateIsland();

  input = new Input(camera, renderer.domElement);

  // UI elements
  const startBtn = document.getElementById('startBtn');
  const restartBtn = document.getElementById('restartBtn');
  const seedsPanel = document.getElementById('seedsPanel');
  const goalPanel = document.getElementById('goalPanel');
  const inventoryPanel = document.getElementById('inventoryPanel');
  const titleScreen = document.getElementById('title');
  const uiOverlay = document.getElementById('ui');
  const failOverlay = document.getElementById('failOverlay');

  // Start button
  startBtn.addEventListener('click', () => {
    document.getElementById('title').style.display = 'none';
    gameState = 'playing';
    failTimer = 0;
  });

  // Restart button (from fail state)
  restartBtn.addEventListener('click', () => {
    gameState = 'title';
    document.getElementById('title').style.display = 'block';
    document.getElementById('failOverlay').style.display = 'none';
    seedsFound = 0;
    seedsPlanted = 0;
    inventory = { wood: 0, stone: 0, crystal: 0, leaf: 0, starbloom: 0 };
    world.reset();
  });

  // Fail overlay timeout
  setInterval(() => {
    if (gameState === 'playing' && failTimer > 0) {
      failTimer -= 50;
      if (failTimer <= 0) {
        // Player is still falling - trigger restart
        gameState = 'title';
        document.getElementById('title').style.display = 'block';
        document.getElementById('failOverlay').style.display = 'none';
        seedsFound = 0;
        seedsPlanted = 0;
        inventory = { wood: 0, stone: 0, crystal: 0, leaf: 0, starbloom: 0 };
        world.reset();
      }
    }
  }, 50);

  function updateHUD() {
    seedsPanel.textContent = `Seeds found: ${seedsFound} / 6 | Seeds planted: ${seedsPlanted}`;
    goalPanel.textContent = seedsFound >= 6 ? 'Goal: Plant Starbloom seeds on the summit altar' : 'Goal: Collect 6 Starbloom seeds';

    // Update inventory display
    inventoryPanel.innerHTML = '';
    for (const [type, count] of Object.entries(inventory)) {
      const slot = document.createElement('div');
      slot.className = 'inv-slot';
      slot.textContent = count > 0 ? type[0].toUpperCase() : '';
      slot.title = `${type}: ${count}`;
      inventoryPanel.appendChild(slot);
    }
  }

  // Win condition check
  setInterval(() => {
    if (seedsFound >= 6 && seedsPlanted >= 6) {
      alert('You win! You planted all 6 Starbloom seeds on the altar.');
      gameState = 'title';
      document.getElementById('title').style.display = 'block';
      seedsFound = 0;
      seedsPlanted = 0;
      inventory = { wood: 0, stone: 0, crystal: 0, leaf: 0, starbloom: 0 };
      updateHUD();
      world.reset();
    }
  }, 500);

  // Fall detection - check if player fell below the island
  setInterval(() => {
    if (gameState === 'playing') {
      const playerBottom = camera.position.y - 1.6;
      // If player fell below ground level (sea level is ~8, island is at y=6-11)
      // and there's no solid block underneath
      if (playerBottom < 2 && !world.isSolid(Math.floor(camera.position.x), Math.floor(playerBottom), Math.floor(camera.position.z))) {
        failTimer = FAIL_DELAY;
        gameState = 'falling';
        document.getElementById('ui').style.display = 'none';
        document.getElementById('failOverlay').style.display = 'block';
        // Sound: indicate fall
        input.playSound('harvest'); // reuse a sound slot
      }
    }
  }, 100);

  animate();
}

function animate() {
  requestAnimationFrame(animate);

  const delta = clock.getDelta();
  if (gameState === 'playing') {
    world.update(delta);
    input.update(delta);
  } else if (gameState === 'falling') {
    // During fall state, continue rendering but no game logic
  }

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
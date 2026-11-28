export class Input {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.keys = { w: false, a: false, s: false, d: false, space: false };
    this.mouse = { x: 0, y: 0, yaw: 0, pitch: 0 };
    this.break = false;
    this.place = false;
    this.hoveredBlock = null;
    this.canJump = true;

    this.initEventListeners();
  }

  initEventListeners() {
    const element = this.domElement;

    // Mouse move - look around (first-person mouse delta)
    element.addEventListener('mousemove', (event) => {
      const rect = element.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;

      this.mouse.x = x / (rect.width / 2);
      this.mouse.y = y / (rect.height / 2);

      // Rotate camera based on mouse movement (first-person)
      const sensitivity = 0.005;
      this.camera.rotation.y -= this.mouse.x * sensitivity;
      this.camera.rotation.x -= this.mouse.y * sensitivity;
      this.camera.rotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.camera.rotation.x));
    });

    // Mouse click - break or place
    element.addEventListener('click', (event) => {
      const hit = this.raycastFromMouse(event.clientX, event.clientY);
      if (!hit) return;

      const { position, faceNormal } = hit;

      if (this.break) {
        // Break block
        world.harvestBlock(position.x, position.y, position.z);
        // Sound: harvest
        this.playSound('harvest');
      } else if (this.place) {
        // Place block from inventory
        const blockType = this.getBlockToPlace();
        if (blockType && world.placeBlock(position.x, position.y, position.z, blockType)) {
          // Sound: place
          this.playSound('place');
        }
      }
    });

    // Keyboard
    window.addEventListener('keydown', (event) => {
      if (event.key === 'w') this.keys.w = true;
      if (event.key === 'a') this.keys.a = true;
      if (event.key === 's') this.keys.s = true;
      if (event.key === 'd') this.keys.d = true;
      if (event.key === ' ') {
        this.keys.space = true;
        this.tryJump();
      }
      if (event.key === 'Escape') {
        const ui = document.getElementById('ui');
        ui.style.display = ui.style.display === 'none' ? 'block' : 'none';
      }
    });

    window.addEventListener('keyup', (event) => {
      if (event.key === 'w') this.keys.w = false;
      if (event.key === 'a') this.keys.a = false;
      if (event.key === 's') this.keys.s = false;
      if (event.key === 'd') this.keys.d = false;
      if (event.key === ' ') {
        this.keys.space = false;
        this.canJump = true;
      }
    });
  }

  tryJump() {
    // Simple ground check
    const bottomY = this.camera.position.y - 1.6;
    if (bottomY <= 2 && this.canJump) {
      this.camera.position.y += 2;
      this.canJump = false;
    }
  }

  raycastFromMouse(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    const x = (clientX - rect.left) / rect.width * 2 - 1;
    const y = -(clientY - rect.top) / rect.height * 2 + 1;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);

    const intersects = raycaster.intersectObjects(this.scene.children, true);
    if (intersects.length > 0) {
      const hit = intersects[0];
      this.hoveredBlock = hit.object;

      return {
        position: hit.point,
        faceNormal: hit.face.normal,
        distance: hit.distance,
        object: hit.object
      };
    }
    this.hoveredBlock = null;
    return null;
  }

  getBlockToPlace() {
    // Return first available block type from inventory
    if (inventory.wood > 0) return 'wood';
    if (inventory.stone > 0) return 'stone';
    if (inventory.crystal > 0) return 'crystal';
    if (inventory.leaf > 0) return 'leaf';
    if (inventory.starbloom > 0) return 'starbloom';
    return null;
  }

  update(delta) {
    // Handle keyboard movement - first-person FPS style
    const speed = delta * 5;

    // Calculate movement direction based on camera rotation
    const moveX = (this.keys.d ? 1 : 0) + (this.keys.a ? -1 : 0);
    const moveZ = (this.keys.s ? 1 : 0) + (this.keys.w ? -1 : 0);

    // Apply movement relative to camera rotation
    if (moveX !== 0 || moveZ !== 0) {
      const angle = this.camera.rotation.y;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      this.camera.position.x += (moveX * cos - moveZ * sin) * speed;
      this.camera.position.z += (moveX * sin + moveZ * cos) * speed;
    }

    if (this.keys.space && this.canJump) {
      this.camera.position.y += 2;
      this.canJump = false;
    }

    // Auto-stop falling when on ground
    const bottomY = this.camera.position.y - 1.6;
    if (bottomY <= 2) {
      this.camera.position.y = bottomY + 1.6;
      this.canJump = true;
    }
  }

  isPlayerInHole() {
    const underY = this.camera.position.y - 1.8;
    const underBlock = world.getBlock(Math.floor(this.camera.position.x), Math.floor(underY), Math.floor(this.camera.position.z));
    return underBlock.type.id <= 1; // air or soil
  }

  playSound(type) {
    // Create WebAudio bleep in the canvas context
    try {
      const ctx = (renderer.domElement.context || window.AudioContext || window.webkitAudioContext);
      if (!ctx) return;

      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();

      oscillator.type = this.getOscillatorType(type);
      oscillator.frequency.value = this.getFrequency(type);
      oscillator.connect(gainNode).connect(ctx.destination);
      oscillator.start();

      gainNode.gain.setTargetAtTime(0.1, 0, 0.05);
      gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
    } catch (e) {
      // WebAudio not available, silently skip
    }
  }

  getOscillatorType(type) {
    const types = {
      plant: 'sine',
      grow: 'triangle',
      harvest: 'square',
      place: 'sine',
      win: 'sine'
    };
    return types[type] || 'sine';
  }

  getFrequency(type) {
    const freqs = {
      plant: 440,
      grow: 392,
      harvest: 523,
      place: 349,
      win: 523
    };
    return freqs[type] || 440;
  }
}
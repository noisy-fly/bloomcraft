// The vendored build in game/vendor/three.min.js is the classic UMD bundle
// (r160). Importing it for its side effect registers the library on
// globalThis.THREE; this module exposes that as a normal ES module default
// export so the rest of the game can simply `import THREE from 'three'`.
import '../vendor/three.min.js';

const THREE = globalThis.THREE;

if (!THREE || typeof THREE.WebGLRenderer !== 'function') {
  throw new Error('Three.js failed to initialise from vendor/three.min.js');
}

export default THREE;

// keyboard-move — walk with WASD or the arrow keys in the direction the viewer is looking.
//
// A-Frame's own wasd-controls moves along the axes of its entity. On a camera rig that ignores
// where the head looks, so "forward" would be wrong as soon as the viewer turns around.
//
// Use (on the camera rig):  <a-entity id="rig" keyboard-move="speed: 2"> …
const THREE = AFRAME.THREE;

const directions = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

AFRAME.registerComponent('keyboard-move', {
  schema: {
    speed: { default: 2 }, // metres per second
  },

  init() {
    this.keys = new Set();
    this.forward = new THREE.Vector3(); // reused every frame
    this.right = new THREE.Vector3();
    this.step = new THREE.Vector3();
    this.events = new AbortController();
    const options = { signal: this.events.signal };
    window.addEventListener(
      'keydown',
      (event) => {
        if (!directions[event.code] || event.ctrlKey || event.metaKey || event.altKey) return;
        // Leave the keys alone while the viewer is typing.
        if (event.target.closest?.('input:not([type="checkbox"]), textarea, dialog')) return;
        this.keys.add(event.code);
        if (event.code.startsWith('Arrow')) event.preventDefault(); // no page scrolling
      },
      options,
    );
    window.addEventListener('keyup', (event) => this.keys.delete(event.code), options);
    window.addEventListener('blur', () => this.keys.clear(), options);
  },

  tick(time, dt) {
    const { camera } = this.el.sceneEl;
    if (!this.keys.size || !camera) return;
    camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    this.forward.normalize();
    this.right.crossVectors(this.forward, THREE.Object3D.DEFAULT_UP);
    this.step.set(0, 0, 0);
    for (const key of this.keys) {
      const [x, z] = directions[key];
      this.step.addScaledVector(this.right, x).addScaledVector(this.forward, z);
    }
    if (this.step.lengthSq() < 0.0001) return; // opposite keys cancel out
    // Cap dt so that a short freeze does not turn into a jump.
    this.step.setLength((this.data.speed * Math.min(dt, 100)) / 1000);
    this.el.object3D.position.add(this.step);
  },

  remove() {
    this.events.abort();
  },
});

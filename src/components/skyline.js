// skyline — the ground and a ring of pale high-rises in the distance, all around the viewer.
//
// The colors stay close to the background, so the notes remain the most visible part. All
// buildings share one mesh and one small window texture, which keeps the scene light for headsets.
//
// Use:  <a-entity skyline hide-on-enter-ar></a-entity>
const THREE = AFRAME.THREE;

const groundColor = '#f2e6e5';
const haze = new THREE.Color('#f6ebe9'); // the buildings fade into this towards the ground
const tints = ['#e6d3e0', '#dccfe6', '#f0d5d8', '#d5dcea', '#eeddd0'].map(
  (color) => new THREE.Color(color),
);
// From far to near: distance and height in metres, and how much haze covers the buildings.
const rings = [
  { count: 46, distance: [34, 38], height: [7, 15], width: [2.6, 4.4], fade: 0.6 },
  { count: 30, distance: [26, 30], height: [3.5, 9], width: [2.4, 4], fade: 0.25 },
];
const windowSize = [0.9, 1.1]; // metres per window, including the wall around it

// Always the same "random" numbers, so the city looks the same on every visit.
function randomNumbers(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function windowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 64, 64);
  context.fillStyle = '#f5edf3';
  context.fillRect(18, 16, 28, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

AFRAME.registerComponent('skyline', {
  init() {
    const random = randomNumbers(11);
    const between = ([low, high]) => low + random() * (high - low);
    const positions = [];
    const colors = [];
    const uvs = [];

    // corners: bottom left, bottom right, top right, top left, as seen from outside
    const face = (corners, bottom, top, columns, rows) => {
      for (const index of [0, 1, 2, 0, 2, 3]) {
        const color = index < 2 ? bottom : top;
        positions.push(...corners[index]);
        colors.push(color.r, color.g, color.b);
        uvs.push(index === 1 || index === 2 ? columns : 0, index < 2 ? 0 : rows);
      }
    };

    const block = (angle, distance, width, depth, base, height, color) => {
      const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
      const point = (x, y, z) => [
        sin * (distance - z) + cos * x,
        y,
        -cos * (distance - z) + sin * x,
      ];
      const [x, z, top] = [width / 2, depth / 2, base + height];
      const corners = [
        [-x, z],
        [x, z],
        [x, -z],
        [-x, -z],
      ];
      // Only the ground floor of the city is in the haze, so blocks on a roof keep their color.
      const bottom = base ? color : color.clone().lerp(haze, 0.75);
      const rows = Math.max(1, Math.round(height / windowSize[1]));
      corners.forEach(([x1, z1], side) => {
        const [x2, z2] = corners[(side + 1) % 4];
        const columns = Math.max(1, Math.round((side % 2 ? depth : width) / windowSize[0]));
        const shade = side % 2 ? 0.95 : 1; // the sides are a little darker than the front
        face(
          [point(x1, base, z1), point(x2, base, z2), point(x2, top, z2), point(x1, top, z1)],
          bottom.clone().multiplyScalar(shade),
          color.clone().multiplyScalar(shade),
          columns,
          rows,
        );
      });
      const roof = corners.map(([cx, cz]) => point(cx, top, cz));
      face(roof, color, color, 0, 0);
    };

    for (const { count, distance, height, width, fade } of rings) {
      for (let index = 0; index < count; index++) {
        if (random() < 0.12) continue; // gaps let the sky through
        const angle = ((index + random() * 0.5) / count) * Math.PI * 2;
        const color = tints[Math.floor(random() * tints.length)].clone().lerp(haze, fade);
        const [away, wide, deep, tall] = [distance, width, width, height].map(between);
        block(angle, away, wide, deep, 0, tall, color);
        // Some towers have a narrower top.
        if (random() < 0.4) block(angle, away, wide * 0.6, deep * 0.6, tall, tall * 0.18, color);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    const material = new THREE.MeshBasicMaterial({ map: windowTexture(), vertexColors: true });
    this.el.setObject3D('mesh', new THREE.Mesh(geometry, material));

    // The ground is drawn first and leaves no depth, so it can never cover a note or a building.
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: groundColor, depthWrite: false }),
    );
    ground.renderOrder = -1;
    this.el.setObject3D('ground', ground);
  },

  remove() {
    for (const name of ['mesh', 'ground']) {
      const { geometry, material } = this.el.getObject3D(name);
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
      this.el.removeObject3D(name);
    }
  },
});

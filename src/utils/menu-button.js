// Buttons for the menu in the scene: a rounded tile with an icon (or color swatch) and a label.
import { roundedRect } from './rounded-rect.js';

const THREE = AFRAME.THREE;

// Line icons on a 24 x 24 grid, written as SVG paths.
const icons = {
  'new-note': 'M12 5v14M5 12h14',
  speak:
    'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6',
  edit: 'M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5ZM13.5 7l3.5 3.5',
  delete: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.2 10.5v6M13.8 10.5v6',
  connect:
    'M2.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M14.5 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M9.5 12h5',
  color: 'M12 3.5C8.5 7.8 6 11 6 14.5a6 6 0 0 0 12 0C18 11 15.5 7.8 12 3.5Z',
  priority: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8Z',
  suggest: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z',
  undo: 'M8 5L4 9l4 4M4 9h10.5a5 5 0 0 1 0 10H11',
  redo: 'M16 5l4 4-4 4M20 9H9.5a5 5 0 0 0 0 10H13',
  follow: 'M12 3.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M5 20.5a7 7 0 0 1 14 0',
  'adjust-map':
    'M4 8h8M18 8h2M4 16h2M12 16h8M12 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 16a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  'ai-setting': 'M9 18h6M10 21h4M9 15C6.8 13.6 6 12 6 9.5a6 6 0 0 1 12 0c0 2.5-.8 4.1-3 5.5Z',
  'map-smaller': 'M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M15.3 15.3L20 20M7.5 10.5h6',
  'map-larger':
    'M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0-13 0M15.3 15.3L20 20M7.5 10.5h6M10.5 7.5v6',
  'map-lower': 'M12 4v16M6 14l6 6 6-6',
  'map-higher': 'M12 20V4M6 10l6-6 6 6',
  'map-turn-left': 'M4 4v6h6M4.6 10a8 8 0 1 1-.4 4',
  'map-turn-right': 'M20 4v6h-6M19.4 10a8 8 0 1 0 .4 4',
  'bring-here': 'M12 3v9M8 8.5l4 4 4-4M4 14.5c0 3.5 3.6 5.5 8 5.5s8-2 8-5.5',
  'map-center': 'M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0M12 2v5M12 17v5M2 12h5M17 12h5',
  'finish-adjustment': 'M5 12.5l4.5 4.5L19 7.5',
  'open-intro': 'M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.5v.1',
  'toggle-body-menu': 'M6 12h12',
};

const tones = {
  normal: { fill: '#f8ecf3', border: '#ead3e0', ink: '#4b2c43' },
  hover: { fill: '#efd5e4', border: '#c995b3', ink: '#382436' },
  active: { fill: '#783e65', border: '#783e65', ink: '#ffffff' },
  activeHover: { fill: '#8d4d78', border: '#8d4d78', ink: '#ffffff' },
  disabled: { fill: '#fbf6f8', border: '#f1e5eb', ink: '#c2aebb' },
};

// Adds the button to `el` and returns its clickable `surface` and an `update` function.
// Options: width, height, label, icon (a key of `icons`), swatch ({ fill, line }), fontSize.
export function menuButton(
  el,
  { width, height, radius = 0.045, label = '', icon, swatch, fontSize = 0.04 },
) {
  const flat = (geometry) =>
    new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const surface = flat(roundedRect(width, height, radius));
  const border = flat(roundedRect(width, height, radius, Math.min(0.004, height * 0.03)));
  border.position.z = 0.002;

  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = Math.round((canvas.width * height) / width);
  const context = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const content = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  content.position.z = 0.004;
  el.setObject3D('mesh', surface);
  el.setObject3D('border', border);
  el.setObject3D('label', content);

  const state = { label, active: false, enabled: true, hover: false };
  let drawn;
  const draw = () => {
    const { active, enabled, hover } = state;
    // A chosen swatch is framed instead of filled, so its color stays easy to judge.
    const filled = active && !swatch;
    const tone = !enabled
      ? tones.disabled
      : filled
        ? tones[hover ? 'activeHover' : 'active']
        : tones[hover ? 'hover' : 'normal'];
    surface.material.color.set(tone.fill);
    border.material.color.set(active && swatch ? tones.active.fill : tone.border);

    const key = `${tone.ink}|${active}|${state.label}`;
    if (key === drawn) return;
    drawn = key;
    const unit = canvas.width / width; // pixels per menu unit
    const middle = canvas.width / 2;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = context.strokeStyle = tone.ink;
    context.lineCap = context.lineJoin = 'round';
    const pictureY = canvas.height * (state.label ? 0.37 : 0.5);
    if (swatch) {
      context.beginPath();
      context.arc(middle, pictureY, 0.042 * unit, 0, 2 * Math.PI);
      context.fillStyle = swatch.fill;
      context.fill();
      context.lineWidth = 0.006 * unit;
      context.strokeStyle = swatch.line;
      context.stroke();
      context.fillStyle = context.strokeStyle = tone.ink;
    }
    const picture = swatch ? active && icons['finish-adjustment'] : icons[icon];
    if (picture) {
      const size = (swatch ? 0.05 : 0.078) * unit;
      context.save();
      context.translate(middle - size / 2, pictureY - size / 2);
      context.scale(size / 24, size / 24);
      context.lineWidth = swatch ? 3 : 1.9;
      context.stroke(new Path2D(picture));
      context.restore();
    }
    if (state.label) {
      context.font = `650 ${Math.round(fontSize * unit)}px system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      const labelY = canvas.height * (picture || swatch ? 0.77 : 0.52);
      context.fillText(state.label, middle, labelY, canvas.width * 0.9);
    }
    texture.needsUpdate = true;
  };
  draw();
  const update = (changes) => {
    Object.assign(state, changes);
    draw();
  };
  el.addEventListener('mouseenter', () => update({ hover: true }));
  el.addEventListener('mouseleave', () => update({ hover: false }));
  return { el, surface, update };
}

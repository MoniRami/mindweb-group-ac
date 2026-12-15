// guide-panel — a text panel with buttons that stays in front of the viewer in a headset.
// Web pages and dialogs are invisible during an XR session, so the introduction and the demo
// use this panel there.
//
// Use:  <a-entity id="guide" guide-panel></a-entity>, then call show() and hide() on the component.
import { inHeadset } from '../utils/headset.js';
import { menuButton } from '../utils/menu-button.js';
import { roundedRect } from '../utils/rounded-rect.js';

const THREE = AFRAME.THREE;
const width = 0.8; // all sizes are in metres
const padding = 0.05;
const distance = 1.3;
const pixels = 1300; // per metre
const styles = {
  progress: { size: 0.02, line: 0.034, weight: 700, color: '#783e65' },
  title: { size: 0.038, line: 0.058, weight: 750, color: '#382436' },
  text: { size: 0.026, line: 0.038, weight: 500, color: '#5d4557' },
};

function wrap(context, text, maxWidth) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (lines.at(-1) && context.measureText(next).width > maxWidth) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}

AFRAME.registerComponent('guide-panel', {
  init() {
    this.forward = new THREE.Vector3(); // reused every frame
    this.head = new THREE.Vector3();
    this.el.object3D.visible = false;
    this.el.addEventListener('loaded', () => (this.el.object3D.visible = Boolean(this.panel)));
  },

  /** buttons: [{ label, primary, onClick }]. `raised` leaves the view of the map free. */
  show({ progress = '', title, text, buttons = [], raised = false }) {
    this.hide();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const font = ({ weight, size }) => `${weight} ${size * pixels}px system-ui, sans-serif`;
    const lines = [];
    for (const [name, value] of Object.entries({ progress, title, text })) {
      if (!value) continue;
      context.font = font(styles[name]);
      for (const line of wrap(context, value, (width - 2 * padding) * pixels))
        lines.push({ line, style: styles[name] });
    }
    const textHeight = lines.reduce((sum, { style }) => sum + style.line, 0);
    const buttonHeight = 0.075;
    const height = 2 * padding + textHeight + (buttons.length ? 0.03 + buttonHeight : 0);

    canvas.width = width * pixels;
    canvas.height = Math.ceil(textHeight * pixels);
    context.textBaseline = 'middle';
    let y = 0;
    for (const { line, style } of lines) {
      context.font = font(style);
      context.fillStyle = style.color;
      context.fillText(line, padding * pixels, (y + style.line / 2) * pixels);
      y += style.line;
    }

    const panel = document.createElement('a-entity');
    panel.classList.add('interactive'); // so that the laser does not click through it
    const flat = (geometry, color, z) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
      mesh.position.z = z;
      return mesh;
    };
    panel.setObject3D('mesh', flat(roundedRect(width, height, 0.04), '#fffbfa', -0.006));
    panel.setObject3D(
      'frame',
      flat(roundedRect(width + 0.006, height + 0.006, 0.043, 0.003), '#d9b6ca', -0.006),
    );
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(width, textHeight),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    );
    label.position.y = height / 2 - padding - textHeight / 2;
    panel.setObject3D('label', label);

    const gap = 0.02;
    const buttonWidth = (width - 2 * padding - gap * (buttons.length - 1)) / buttons.length;
    buttons.forEach(({ label: name, primary, onClick }, index) => {
      const el = document.createElement('a-entity');
      const x = -width / 2 + padding + buttonWidth / 2 + index * (buttonWidth + gap);
      el.setAttribute('position', { x, y: -height / 2 + padding + buttonHeight / 2, z: 0 });
      el.classList.add('interactive');
      el.dataset.guide = name;
      const { update } = menuButton(el, {
        width: buttonWidth,
        height: buttonHeight,
        radius: buttonHeight / 2,
        label: name,
        fontSize: 0.025,
      });
      update({ active: Boolean(primary) });
      el.addEventListener('click', (event) => {
        event.stopPropagation();
        onClick();
      });
      panel.appendChild(el);
    });

    this.panel = panel;
    this.content = { progress, title, text };
    this.raised = raised;
    this.el.appendChild(panel);
    this.el.object3D.visible = true;
    this.place(1);
    this.refreshLasers();
  },

  hide() {
    if (!this.panel) return;
    this.panel.object3D.traverse(({ geometry, material }) => {
      geometry?.dispose();
      material?.map?.dispose();
      material?.dispose();
    });
    this.panel.remove();
    this.panel = undefined;
    this.content = undefined;
    this.el.object3D.visible = false;
    this.refreshLasers();
  },

  refreshLasers() {
    this.el.sceneEl
      .querySelectorAll('[raycaster]')
      .forEach((el) => el.components.raycaster?.refreshObjects());
  },

  // Turn around the viewer by `share` of the way, 1 = be in front at once.
  place(share) {
    const { camera } = this.el.sceneEl;
    if (!camera) return;
    camera.getWorldPosition(this.head);
    camera.getWorldDirection(this.forward);
    const heading = Math.atan2(-this.forward.x, -this.forward.z);
    const { position, rotation } = this.el.object3D;
    const offset = THREE.MathUtils.euclideanModulo(heading - this.heading + Math.PI, 2 * Math.PI);
    this.heading = share === 1 ? heading : this.heading + (offset - Math.PI) * share;
    position.set(
      this.head.x - Math.sin(this.heading) * distance,
      this.head.y + (this.raised ? 0.48 : -0.02),
      this.head.z - Math.cos(this.heading) * distance,
    );
    rotation.set(this.raised ? 0.35 : 0, this.heading, 0, 'YXZ');
  },

  tick(time, deltaTime) {
    if (!this.panel) return;
    const { camera } = this.el.sceneEl;
    if (!camera || !inHeadset(this.el.sceneEl)) return;
    camera.getWorldDirection(this.forward);
    const heading = Math.atan2(-this.forward.x, -this.forward.z);
    const offset =
      THREE.MathUtils.euclideanModulo(heading - this.heading + Math.PI, 2 * Math.PI) - Math.PI;
    // Stay put for small head movements, otherwise the buttons would be hard to hit.
    if (Math.abs(offset) > 0.45) this.catchingUp = true;
    if (Math.abs(offset) < 0.05) this.catchingUp = false;
    this.place(this.catchingUp ? 1 - Math.exp(-deltaTime / 250) : 0);
  },

  remove() {
    this.hide();
  },
});

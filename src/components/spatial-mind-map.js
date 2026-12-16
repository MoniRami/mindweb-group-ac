import { askForText, hasKeyboard, inHeadset } from '../utils/headset.js';
import { otherHeadsetMode, startMode, switchHeadsetMode } from '../xr-mode.js'; // AI-generated with Codex.
import { ideasFor } from '../utils/ai-ideas.js';
import { summarize } from '../utils/map-summary.js';
import { menuButton } from '../utils/menu-button.js';
import { roundedRect } from '../utils/rounded-rect.js';
import { settings, saveSettings } from '../utils/settings.js';
import { listen, speechSupported, toTitle } from '../utils/speech.js';
import { param } from '../utils/url-params.js';

const THREE = AFRAME.THREE;
const ink = '#382436';
const accent = '#783e65';
const outlinePadding = 0.005;
const mapRadius = 2.35;
const centerClearance = 1.2;
const linkSegments = 32;
const branchAngle = 15; // degrees between the root and its main branches
const branchStep = 13; // degrees between a note and the column of its children
const siblingGap = 0.26;
// `line` is the stronger shade for a note's outline, dot and links.
const palette = [
  { name: 'Lavender', fill: '#e8dbf4', line: '#9a7fc0' },
  { name: 'Mint', fill: '#d5efe0', line: '#5aa882' },
  { name: 'Yellow', fill: '#fbecc0', line: '#d0a437' },
  { name: 'Blue', fill: '#d9e6f7', line: '#5b8cc5' },
  { name: 'Pink', fill: '#f4c6d9', line: '#a0587e' },
  { name: 'Peach', fill: '#fbdabf', line: '#d88a4e' },
  { name: 'Turquoise', fill: '#c9eeee', line: '#3d9ea2' },
  { name: 'Coral', fill: '#f9cbc5', line: '#cc665d' },
  { name: 'Lime', fill: '#e4efb9', line: '#8ea338' },
  { name: 'Sand', fill: '#e9ddce', line: '#9c8060' },
];
const colors = palette.map(({ fill }) => fill);
const lineColors = Object.fromEntries(palette.map(({ fill, line }) => [fill, line]));
// Look of a note by its distance from the root: root, main branch, detail.
const noteStyles = [
  { width: 0.56, height: 0.21, weight: 800 },
  { width: 0.44, height: 0.14, weight: 700, linkRadius: 0.006 },
  { width: 0.42, height: 0.11, weight: 600, linkRadius: 0.0035 },
];

function ringPosition(angle, height, radius = mapRadius) {
  return [Math.sin(angle) * radius, height, -Math.cos(angle) * radius];
}

const bearing = ([x, , z]) => Math.atan2(x, -z);
const degrees = THREE.MathUtils.degToRad;
const branchPosition = (side, height) => ringPosition(side * degrees(branchAngle), height);

const rootId = 1; // the note in the center
const initialMap = {
  notes: [
    { id: 1, title: 'Startup', position: ringPosition(0, 0), color: colors[4] },
    { id: 2, title: 'Management', position: branchPosition(-1, 0.3), color: colors[0] },
    { id: 3, title: 'Marketing', position: branchPosition(1, 0.3), color: colors[1] },
    { id: 4, title: 'Product', position: branchPosition(-1, -0.3), color: colors[2] },
    { id: 5, title: 'Finances', position: branchPosition(1, -0.3), color: colors[3] },
  ],
  links: [
    [1, 2],
    [1, 3],
    [1, 4],
    [1, 5],
  ],
};

function isFree(notes, position) {
  return notes.every(
    ({ position: [x, y, z] }) =>
      Math.abs(y - position[1]) >= 0.24 || Math.hypot(x - position[0], z - position[2]) >= 0.52,
  );
}

// -1 = left of the root note, 1 = right of it.
function sideOfRoot(note, root) {
  const turn = bearing(note.position) - bearing(root.position);
  return Math.sin(turn) < 0 ? -1 : 1;
}

// Branches grow sideways, away from the root. Siblings stack in a column next to their parent.
function findBranchPosition({ notes, links }, parent) {
  const root = notes.find(({ id }) => id === 1);
  let side;
  if (parent === root) {
    // Keep both halves of the map balanced.
    const balance = notes
      .filter(({ id }) => links.some(([a, b]) => (a === 1 && b === id) || (b === 1 && a === id)))
      .reduce((sum, note) => sum + sideOfRoot(note, root), 0);
    side = balance > 0 ? -1 : 1;
  } else {
    // The main branch decides, so a long branch keeps its direction even behind the viewer.
    side = sideOfRoot(pathToRoot({ notes, links }, parent).at(-2) ?? parent, root);
  }
  const angle = bearing(parent.position);
  const step = parent === root ? branchAngle : branchStep;
  const parentHeight = THREE.MathUtils.clamp(parent.position[1], -0.65, 0.65);
  const outward = parentHeight < 0 ? -1 : 1;
  for (const column of [1, 2, 3, 4]) {
    for (const row of parent === root ? [0, 2, -2, 3, -3] : [1, 0, 2, -1, -2, 3, -3]) {
      const height = parentHeight + row * outward * siblingGap;
      if (Math.abs(height) > 0.85) continue;
      const position = ringPosition(angle + side * degrees(column * step), height);
      if (isFree(notes, position)) return position;
    }
  }
  return findOpenPosition(notes, angle + side * degrees(step), parentHeight);
}

function findOpenPosition(notes, angle, preferredHeight) {
  for (const offset of [0, -14, 14, -28, 28, -42, 42]) {
    for (const height of [preferredHeight, 0.42, -0.42, 0.7, -0.7]) {
      const position = ringPosition(angle + degrees(offset), height);
      if (isFree(notes, position)) return position;
    }
  }
  const outerRadius = Math.max(
    mapRadius,
    ...notes.map(({ position: [x, , z] }) => Math.hypot(x, z)),
  );
  return ringPosition(angle, preferredHeight, outerRadius + 0.54);
}

// Number of links between each note and the root. Notes without a path to it are missing.
function noteLevels(links) {
  const levels = new Map([[1, 0]]);
  for (const [id, level] of levels) {
    for (const [a, b] of links) {
      const next = a === id ? b : b === id ? a : undefined;
      if (next !== undefined && !levels.has(next)) levels.set(next, level + 1);
    }
  }
  return levels;
}

// The note itself, then each note on the way to the root. Loose notes have no way there.
function pathToRoot({ notes, links }, note) {
  const levels = noteLevels(links);
  const path = [note];
  while (levels.get(path.at(-1).id) > 0) {
    const { id: current } = path.at(-1);
    path.push(
      notes.find(
        ({ id }) =>
          levels.get(id) === levels.get(current) - 1 &&
          links.some(([a, b]) => (a === id && b === current) || (b === id && a === current)),
      ),
    );
  }
  return path;
}

// S-shaped path between two notes: it leaves and arrives sideways. Links follow the circle
// around the viewer, so even long ones never cut through the place where the viewer stands.
function linkPoint(start, end, t, target) {
  const across = 1.5 * t * (1 - t) + t ** 3;
  const y = THREE.MathUtils.lerp(start.y, end.y, t * t * (3 - 2 * t));
  const startRadius = Math.hypot(start.x, start.z);
  const endRadius = Math.hypot(end.x, end.z);
  if (Math.min(startRadius, endRadius) <= centerClearance) {
    return target.lerpVectors(start, end, across).setY(y);
  }
  const startAngle = Math.atan2(start.x, -start.z);
  const endAngle = Math.atan2(end.x, -end.z);
  const turn =
    THREE.MathUtils.euclideanModulo(endAngle - startAngle + Math.PI, 2 * Math.PI) - Math.PI;
  const angle = startAngle + across * turn;
  const radius = THREE.MathUtils.lerp(startRadius, endRadius, across);
  return target.set(Math.sin(angle) * radius, y, -Math.cos(angle) * radius);
}

function entity(parent, position = [0, 0, 0]) {
  const el = document.createElement('a-entity');
  el.setAttribute('position', { x: position[0], y: position[1], z: position[2] });
  parent.appendChild(el);
  el.object3D.position.fromArray(position);
  return el;
}

function canvasLabel(
  el,
  width,
  height,
  { maxLines = 1, weight = 600, align = 'center', color = ink, resolution = 512 } = {},
) {
  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = Math.round((canvas.width * height) / width);
  const context = canvas.getContext('2d');
  const fontSize = Math.round((canvas.height * 0.38) / maxLines);
  context.fillStyle = color;
  context.font = `${weight} ${fontSize}px system-ui, sans-serif`;
  context.textAlign = align;
  context.textBaseline = 'middle';

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const lettering = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  lettering.position.z = 0.007;
  el.setObject3D('label', lettering);
  let previous;
  const setText = (value) => {
    if (value === previous) return;
    previous = value;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const maxWidth = canvas.width * 0.93;
    const lines = [''];
    for (const word of value.split(' ')) {
      const last = lines.length - 1;
      const next = lines[last] ? `${lines[last]} ${word}` : word;
      if (lines[last] && lines.length < maxLines && context.measureText(next).width > maxWidth) {
        lines.push(word);
      } else {
        lines[last] = next;
      }
    }
    lines.forEach((line, index) => {
      const y = canvas.height / 2 + (index - (lines.length - 1) / 2) * fontSize * 1.24;
      context.fillText(line, align === 'left' ? 4 : canvas.width / 2, y, maxWidth);
    });
    texture.needsUpdate = true;
  };
  return { lettering, setText };
}

function flatMesh(geometry, color, z = 0) {
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
  );
  mesh.position.z = z;
  return mesh;
}

// A pill-shaped ring that starts `gap` outside (or, if negative, inside) the note's edge.
function pillRing(width, height, gap, thickness, color, z) {
  const outer = 2 * (gap + thickness);
  return flatMesh(
    roundedRect(width + outer, height + outer, (height + outer) / 2, thickness),
    color,
    z,
  );
}

function glowMesh(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  const { r, g, b } = new THREE.Color(color).getRGB({}, THREE.SRGBColorSpace);
  const rgb = [r, g, b].map((value) => Math.round(value * 255)).join(', ');
  gradient.addColorStop(0, `rgba(${rgb}, 0.8)`);
  gradient.addColorStop(0.5, `rgba(${rgb}, 0.35)`);
  gradient.addColorStop(1, `rgba(${rgb}, 0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.16, 0.8),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  glow.position.z = -0.05;
  glow.raycast = () => {}; // only the note itself is clickable
  return glow;
}

function noteCard(parent, note, level) {
  const { width, height, weight } = noteStyles[Math.min(level, 2)];
  const isRoot = level === 0;
  const isDetail = level >= 2;
  const line = lineColors[note.color];
  const el = entity(parent, note.position);
  const surface = flatMesh(
    roundedRect(width, height, height / 2),
    isDetail ? '#ffffff' : note.color,
  );
  el.setObject3D('mesh', surface);
  el.setObject3D('outline', pillRing(width, height, 0, outlinePadding, line));
  const focus = pillRing(width, height, outlinePadding + 0.007, 0.006, accent);
  el.setObject3D('focus', focus);

  if (isRoot) {
    const light = new THREE.Color(note.color).lerp(new THREE.Color('#ffffff'), 0.2);
    const dark = new THREE.Color(note.color).lerp(new THREE.Color(line), 0.2);
    const { position } = surface.geometry.attributes;
    const shade = new THREE.Color();
    const shades = new Float32Array(position.count * 3);
    for (let index = 0; index < position.count; index++) {
      const t = 0.5 + (position.getX(index) / width - position.getY(index) / height) / 2;
      shade.lerpColors(light, dark, t).toArray(shades, index * 3);
    }
    surface.geometry.setAttribute('color', new THREE.BufferAttribute(shades, 3));
    surface.material.setValues({ color: '#ffffff', vertexColors: true });
    const highlight = pillRing(width, height, -0.021, 0.003, '#ffffff', 0.003);
    highlight.material.setValues({ transparent: true, opacity: 0.6 });
    el.setObject3D('highlight', highlight);
    el.setObject3D('glow', glowMesh(note.color));
  }
  if (isDetail) {
    const dot = flatMesh(new THREE.CircleGeometry(0.0125, 24), line, 0.003);
    dot.position.x = -width / 2 + 0.043;
    el.setObject3D('dot', dot);
    const backDot = new THREE.Mesh(dot.geometry, dot.material);
    backDot.position.set(dot.position.x, 0, -dot.position.z);
    el.setObject3D('back-dot', backDot);
  }

  const { lettering, setText } = canvasLabel(el, isDetail ? width - 0.09 : width * 0.88, height, {
    weight,
  });
  if (isDetail) lettering.position.x = 0.022;
  // The viewer can walk around the map, so the text is readable from behind as well.
  const backLettering = new THREE.Mesh(lettering.geometry, lettering.material);
  backLettering.position.set(lettering.position.x, 0, -lettering.position.z);
  backLettering.rotation.y = Math.PI;
  el.setObject3D('back-label', backLettering);
  setText(note.priority ? `★ ${note.title}` : note.title);
  return { el, surface, focus, width, height };
}

function disposeMeshes(el) {
  el.object3D.traverse(({ geometry, material }) => {
    geometry?.dispose();
    material?.map?.dispose();
    material?.dispose();
  });
}

// Links end slightly inside the outline, hidden behind the note.
function isUnderNote({ width, height }, { x, y }) {
  const radius = height / 2;
  return Math.hypot(Math.max(0, Math.abs(x) - (width / 2 - radius)), y) < radius - 0.01;
}

// Menu pages: [action, label, x, y]. All sizes are in menu units.
const menuWidth = 1.26; // of the content, the panel is a little wider
const column = (index, count) => (index - (count - 1) / 2) * (menuWidth / count);
const tileRow = (y, count, tiles) =>
  tiles.map(([action, label], index) => [
    action,
    label,
    column(index, count),
    y,
    menuWidth / count,
  ]);
const menuPages = {
  main: {
    title: 'Map tools',
    bottom: -0.75,
    // Grouped by what the viewer wants to do: create something, change a note, or use the map.
    buttons: [
      ...tileRow(0.06, 4, [
        ['new-note', 'New note'],
        ['speak', 'Speak'],
        ['suggest', 'AI ideas'],
        ['summary', 'Summary'],
      ]),
      ...tileRow(-0.27, 5, [
        ['edit', 'Edit'],
        ['connect', 'Connect'],
        ['color', 'Color'],
        ['priority', 'Priority'],
        ['delete', 'Delete'],
      ]),
      ...tileRow(-0.6, 5, [
        ['undo', 'Undo'],
        ['redo', 'Redo'],
        ['follow', 'Follow me'],
        ['bring-here', 'Bring here'],
        ['adjust-map', 'Adjust'],
      ]),
    ],
  },
  idea: { title: 'AI idea', bottom: -0.19, buttons: [] },
  summary: { title: 'AI summary', bottom: -0.72, buttons: [] },
  adjust: {
    title: 'Adjust map',
    bottom: -0.29,
    buttons: [
      ...tileRow(0.1, 4, [
        ['map-smaller', 'Smaller'],
        ['map-larger', 'Larger'],
        ['map-lower', 'Lower'],
        ['map-higher', 'Higher'],
      ]),
      ...tileRow(-0.13, 4, [
        ['map-turn-left', 'Turn left'],
        ['map-turn-right', 'Turn right'],
        ['map-center', 'Center here'],
        ['finish-adjustment', 'Done'],
      ]),
    ],
  },
  color: {
    title: 'Note color',
    bottom: -0.43,
    buttons: [0, 5].flatMap((start) =>
      tileRow(
        start ? -0.13 : 0.1,
        5,
        palette.slice(start, start + 5).map(({ name }, index) => [`color-${start + index}`, name]),
      ),
    ),
  },
};
const explanationBottom = -0.31; // the explanation opens below the buttons, so they stay in place
// Buttons without an icon: [action, label, x, y, page]
const textButtons = [
  ['accept', 'Add', column(0, 4), -0.08, 'idea'],
  ['skip', 'Skip', column(1, 4), -0.08, 'idea'],
  ['why', 'Why?', column(2, 4), -0.08, 'idea'],
  ['close-idea', 'Close', column(3, 4), -0.08, 'idea'],
  ['summary-ideas', 'Get ideas', column(2, 4), -0.61, 'summary'],
  ['close-summary', 'Close', column(3, 4), -0.61, 'summary'],
  ['finish-color', 'Done', column(3, 4), -0.32, 'color'],
];

AFRAME.registerComponent('spatial-mind-map', {
  init() {
    this.map = structuredClone(initialMap);
    this.nextId = 6;
    this.selected = 1;
    this.past = [];
    this.future = [];
    this.aiEnabled = settings.ai;
    this.stopListening = undefined; // set while the microphone is on
    this.skippedIdeas = new Map(); // note id -> titles skipped for that note
    this.followViewer = false;
    this.bodyMenuOpen = false;
    this.adjustMapOpen = false;
    this.colorsOpen = false;
    this.bodyOrigin = new THREE.Vector3();
    this.bodyForward = new THREE.Vector3(0, 0, -1);
    this.bodyRight = new THREE.Vector3();
    this.menuPosition = new THREE.Vector3();
    this.followPosition = new THREE.Vector3();
    this.cards = new Map();
    this.edges = [];
    this.status = 'Select a note to work with it.';
    this.scene = this.el.sceneEl;
    this.graph = entity(this.el);
    this.graph.id = 'map-graph';
    this.dom = Object.fromEntries(
      [
        'note-editor',
        'note-editor-title',
        'note-text',
        'save-note',
        'speak-note',
        'speech-language',
        'speech-status',
        'map-status',
      ].map((id) => [id, document.getElementById(id)]),
    );

    this.events = new AbortController();
    const options = { signal: this.events.signal };
    if (param('input') !== 'gaze') this.bindPointer(options);
    this.el
      .closest('.viewport')
      .querySelectorAll('[data-look-direction]')
      .forEach((button) => {
        button.addEventListener(
          'click',
          () => {
            const look = this.scene.querySelector('[look-controls]')?.components['look-controls'];
            if (!look || inHeadset(this.scene)) return;
            look.yawObject.rotation.y = -degrees(Number(button.dataset.lookDirection));
            look.pitchObject.rotation.x = 0;
            look.updateOrientation();
            this.updateBodyMenuPose();
          },
          options,
        );
      });
    document.getElementById('note-form').addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        const input = event.currentTarget.elements.title;
        const title = input.value.trim();
        if (!title) return;
        const { editing } = this;
        this.dom['note-editor'].close();
        if (editing) this.renameNote(editing, title);
        else this.addNote(title);
      },
      options,
    );
    document
      .getElementById('cancel-note')
      .addEventListener('click', () => this.dom['note-editor'].close(), options);
    this.dom['note-editor'].addEventListener(
      'close',
      () => {
        if (this.dom['speak-note'].getAttribute('aria-pressed') === 'true') this.cancelListening();
        this.updateUi();
      },
      options,
    );
    this.dom['speak-note'].addEventListener(
      'click',
      () => {
        if (this.stopListening) this.cancelListening();
        else this.dictateIntoEditor();
      },
      options,
    );
    this.dom['speech-language'].value = settings.language;
    this.dom['speech-language'].addEventListener(
      'change',
      (event) => {
        this.cancelListening();
        saveSettings({ language: event.currentTarget.value });
      },
      options,
    );
    document.addEventListener(
      'mindweb-settings',
      () => {
        if (settings.ai !== this.aiEnabled) this.setAiEnabled(settings.ai);
        if (!settings.microphone) this.cancelListening();
        this.updateUi();
      },
      options,
    );
    this.scene.addEventListener('enter-vr', () => this.updateUi(), options);
    this.scene.addEventListener(
      'exit-vr',
      () => {
        this.cancelListening();
        this.release();
        this.updateUi();
      },
      options,
    );
    this.scene.querySelectorAll('[laser-controls]').forEach((hand) => {
      hand.addEventListener('gripdown', () => this.grab(hand), options);
      hand.addEventListener(
        'gripup',
        () => {
          if (this.held?.hand === hand) this.release();
        },
        options,
      );
      hand.addEventListener(
        'controllerdisconnected',
        () => {
          if (this.held?.hand === hand) this.release();
        },
        options,
      );
    });

    this.buildBodyMenu();
    this.drawGraph();
    this.updateUi();
  },

  bindPointer(options) {
    const pointer = new THREE.Vector2();
    const ray = new THREE.Raycaster();
    const canPick = (event) => event.target === this.scene.canvas && !inHeadset(this.scene);
    const pick = (event) => {
      const bounds = this.scene.canvas.getBoundingClientRect();
      pointer.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((event.clientY - bounds.top) / bounds.height) * 2,
      );
      this.scene.object3D.updateMatrixWorld();
      ray.setFromCamera(pointer, this.scene.camera);
      const targets = [...this.cards.values()].map(({ surface }) => surface);
      if (this.menuPanel.object3D.visible) {
        targets.push(this.menuPanel.getObject3D('backdrop'));
        this.menuButtons.forEach(({ el, surface }) => {
          if (el.object3D.visible) targets.push(surface);
        });
      } else if (this.menuBadge.el.object3D.visible) {
        targets.push(this.menuBadge.surface);
      }
      return ray.intersectObjects(targets)[0]?.object.el;
    };
    let press = null;
    let hovered;
    let lastClick = {}; // to notice a double click on a note

    // Notes without a connection can be dragged. They stay at the same distance from the screen.
    const dragPlane = new THREE.Plane();
    const dragPoint = new THREE.Vector3();
    const look = document.getElementById('head');
    const startPress = (event) => {
      press = { id: event.pointerId, x: event.clientX, y: event.clientY };
      const target = pick(event);
      if (!this.canDrag(target)) return;
      look.setAttribute('look-controls', 'enabled', false); // otherwise the view turns as well
      this.scene.canvas.setPointerCapture(event.pointerId); // also follow it outside the window
      const center = target.object3D.getWorldPosition(new THREE.Vector3());
      const direction = this.scene.camera.getWorldDirection(new THREE.Vector3());
      dragPlane.setFromNormalAndCoplanarPoint(direction, center);
      const offset = center.clone().sub(ray.ray.intersectPlane(dragPlane, dragPoint) ?? center);
      press.drag = { target, offset };
    };
    const moved = (event) => Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5;
    const drag = (event) => {
      if (!press.drag || press.id !== event.pointerId) return;
      const { target, offset } = press.drag;
      if (!this.held) {
        if (!moved(event)) return;
        this.hold(target, 'Release the mouse button to place the note.');
        this.scene.canvas.style.cursor = 'grabbing';
      }
      pick(event); // aims the ray
      if (!ray.ray.intersectPlane(dragPlane, dragPoint)) return;
      target.object3D.position.copy(this.graph.object3D.worldToLocal(dragPoint.add(offset)));
    };
    // Ends a press and returns it, with `dragged` set if it has moved a note.
    const endPress = () => {
      const ended = press;
      press = null;
      if (!ended?.drag) return ended;
      look.setAttribute('look-controls', 'enabled', true);
      ended.dragged = Boolean(this.held);
      this.release();
      this.scene.canvas.style.cursor = '';
      return ended;
    };
    this.scene.addEventListener(
      'pointermove',
      (event) => {
        if (!this.scene.camera) return;
        if (press) {
          drag(event);
          return;
        }
        const hit = canPick(event) ? pick(event) : undefined;
        const target = hit?.classList.contains('interactive') ? hit : undefined;
        if (target === hovered) return;
        hovered?.emit('mouseleave', undefined, false);
        target?.emit('mouseenter', undefined, false);
        hovered = target;
        const cursor = this.canDrag(target) ? 'grab' : 'pointer';
        this.scene.canvas.style.cursor = target ? cursor : '';
      },
      options,
    );
    this.scene.addEventListener(
      'pointerdown',
      (event) => {
        if (!canPick(event) || event.button !== 0) return;
        endPress(); // in case the last release happened outside the scene
        startPress(event);
      },
      options,
    );
    this.scene.addEventListener('pointercancel', endPress, options);
    this.scene.addEventListener(
      'pointerup',
      (event) => {
        if (press?.id !== event.pointerId) return;
        const isClick = canPick(event) && !moved(event);
        if (endPress().dragged || !isClick) return;

        const hit = pick(event);
        const id = Number(hit?.dataset.noteId);
        const isDouble =
          Boolean(id) && id === lastClick.id && event.timeStamp - lastClick.time < 400;
        lastClick = id && !isDouble && !this.connecting ? { id, time: event.timeStamp } : {};
        if (isDouble) this.openNoteEditor(id);
        else if (id) this.select(id);
        if (hit?.dataset.mapAction && hit.classList.contains('interactive')) {
          this.act(hit.dataset.mapAction);
        }
      },
      options,
    );
  },

  buildBodyMenu() {
    const addButton = (parent, action, [x, y], options) => {
      const el = entity(parent, [x, y, 0]);
      el.dataset.mapAction = action;
      el.addEventListener('click', () => {
        if (el.classList.contains('interactive')) this.act(action);
      });
      return menuButton(el, options);
    };
    this.menuBadge = addButton(this.el, 'toggle-body-menu', [0, 0], {
      width: 0.125,
      height: 0.05,
      radius: 0.025,
      label: 'Menu +',
      fontSize: 0.02,
    });
    this.menuBadge.el.id = 'body-menu-toggle';
    this.menuBadge.update({ active: true });

    const tools = entity(this.el);
    tools.id = 'body-menu-panel';
    tools.object3D.scale.setScalar(0.39);
    this.menuPanel = tools;

    const text = (y, width, height, options) =>
      canvasLabel(entity(tools, [(width - menuWidth) / 2, y, 0]), width, height, {
        align: 'left',
        ...options,
      });
    const muted = '#8a7084';
    this.menuTitle = text(0.37, 0.85, 0.15, { weight: 750 });
    this.menuStatus = text(0.275, 1.11, 0.1, { color: muted });
    // One caption above each row of the main page.
    this.menuCaptions = [0.195, -0.135, -0.465].map((y) =>
      text(y, 1.11, 0.085, { weight: 700, color: accent }),
    );
    // Heading and text for each line of the summary.
    this.menuSummary = [0.185, -0.005, -0.195, -0.385].map((y) => [
      text(y, menuWidth, 0.1, { weight: 700, color: accent, resolution: 1024 }),
      text(y - 0.078, menuWidth, 0.125, { resolution: 1024 }),
    ]);
    this.menuIdea = text(0.085, menuWidth, 0.155, { weight: 700, resolution: 1024 });
    this.menuWhy = text(-0.215, menuWidth, 0.21, { maxLines: 2, resolution: 1024 });

    this.menuButtons = new Map();
    const register = (page, action, position, options) =>
      this.menuButtons.set(action, { ...addButton(tools, action, position, options), page });
    for (const [page, { buttons }] of Object.entries(menuPages)) {
      for (const [action, label, x, y, width] of buttons) {
        const swatch = palette[/^color-(\d+)$/.exec(action)?.[1]];
        const options = { width: width - 0.022, height: 0.208, label, icon: action, swatch };
        register(page, action, [x, y], options);
      }
    }
    for (const [action, label, x, y, page] of textButtons) {
      register(page, action, [x, y], {
        width: menuWidth / 4 - 0.022,
        height: 0.115,
        radius: 0.0575,
        label,
      });
    }
    // AI-generated with Codex. The switch is available from every immersive menu page.
    register(undefined, 'switch-xr', [menuWidth / 2 - 0.45, 0.36], {
      width: 0.32,
      height: 0.12,
      radius: 0.06,
      fontSize: 0.035,
    });
    // Outside a headset the menu offers both modes in the same place.
    [
      ['enter-ar', 'AR', 0.53],
      ['enter-vr', 'VR', 0.37],
    ].forEach(([action, label, fromRight]) =>
      register(undefined, action, [menuWidth / 2 - fromRight, 0.36], {
        width: 0.15,
        height: 0.12,
        radius: 0.06,
        label,
      }),
    );
    register(undefined, 'open-intro', [menuWidth / 2 - 0.2, 0.36], {
      width: 0.12,
      height: 0.12,
      radius: 0.06,
      icon: 'open-intro',
    });
    register(undefined, 'toggle-body-menu', [menuWidth / 2 - 0.06, 0.36], {
      width: 0.12,
      height: 0.12,
      radius: 0.06,
      icon: 'toggle-body-menu',
    });
  },

  // The panel is only as tall as its content.
  resizeMenu(bottom) {
    if (bottom === this.menuBottom) return;
    this.menuBottom = bottom;
    const top = 0.47;
    const height = top - bottom;
    const shape = {
      backdrop: [roundedRect(menuWidth + 0.11, height, 0.085), '#fffbfa', -0.015],
      frame: [roundedRect(menuWidth + 0.122, height + 0.012, 0.091, 0.006), '#e3c9d8', -0.015],
    };
    for (const [name, [geometry, color, z]] of Object.entries(shape)) {
      const previous = this.menuPanel.getObject3D(name);
      if (previous) {
        previous.geometry.dispose();
        previous.geometry = geometry;
      } else {
        this.menuPanel.setObject3D(name, flatMesh(geometry, color, z));
      }
      this.menuPanel.getObject3D(name).position.y = (top + bottom) / 2;
    }
  },

  updateBodyMenuPose() {
    const camera = this.scene.camera;
    if (!camera) return;
    camera.getWorldPosition(this.bodyOrigin);
    camera.getWorldDirection(this.bodyRight);
    this.bodyRight.y = 0;
    // Keep the last heading when the viewer looks straight up or down.
    if (this.bodyRight.lengthSq() > 0.0001) this.bodyForward.copy(this.bodyRight).normalize();
    this.bodyRight.crossVectors(this.bodyForward, THREE.Object3D.DEFAULT_UP);

    const open = this.bodyMenuOpen;
    const target = open ? this.menuPanel.object3D : this.menuBadge.el.object3D;
    const side = Math.min(open ? 0.34 : 0.35, (open ? 0.15 : 0.22) * camera.aspect);
    this.menuPosition
      .copy(this.bodyOrigin)
      .addScaledVector(this.bodyForward, open ? 1.08 : 0.79)
      .addScaledVector(this.bodyRight, -side);
    this.menuPosition.y -= open ? 0.14 : 0.25;
    target.position.copy(this.el.object3D.worldToLocal(this.menuPosition));
    if (inHeadset(this.scene)) {
      target.lookAt(this.bodyOrigin);
    } else {
      // On a flat screen, a menu parallel to the view looks straight instead of skewed.
      target.rotation.set(0, Math.atan2(-this.bodyForward.x, -this.bodyForward.z), 0);
    }
  },

  updateFollowPosition() {
    if (this.followViewer) this.centerMapOnViewer();
  },

  // Put the front of the map where the viewer looks, unless it is roughly there already.
  bringMapIntoView() {
    const map = this.graph.object3D;
    const heading = Math.atan2(-this.bodyForward.x, -this.bodyForward.z);
    const offset =
      THREE.MathUtils.euclideanModulo(heading - map.rotation.y + Math.PI, 2 * Math.PI) - Math.PI;
    if (Math.abs(offset) > degrees(25)) map.rotation.y = heading;
  },

  // Viewers sit, stand and differ in height, so put the root note at their eye level.
  matchEyeLevel() {
    const eyes = this.scene.camera.getWorldPosition(this.followPosition).y;
    const height = eyes - this.el.object3D.position.y;
    this.graph.object3D.position.y = THREE.MathUtils.clamp(height, -0.9, 0.6);
  },

  centerMapOnViewer() {
    const camera = this.scene.camera;
    if (!camera) return;
    const position = this.el.object3D.worldToLocal(camera.getWorldPosition(this.followPosition));
    const map = this.graph.object3D.position;
    map.x = position.x;
    map.z = position.z;
  },

  adjustMap(action) {
    const map = this.graph.object3D;
    const clamp = THREE.MathUtils.clamp;
    switch (action) {
      case 'map-smaller':
      case 'map-larger': {
        const step = action === 'map-larger' ? 0.1 : -0.1;
        const size = clamp(Math.round((map.scale.x + step) * 100) / 100, 0.75, 1.45);
        map.scale.setScalar(size);
        this.status = `Map size: ${Math.round(size * 100)}%.`;
        break;
      }
      case 'map-lower':
      case 'map-higher': {
        const step = action === 'map-higher' ? 0.15 : -0.15;
        map.position.y = clamp(Math.round((map.position.y + step) * 100) / 100, -0.6, 0.6);
        this.status = `Height adjustment: ${Math.round(map.position.y * 100)} cm.`;
        break;
      }
      case 'map-turn-left':
      case 'map-turn-right': {
        const left = action === 'map-turn-left';
        map.rotation.y += degrees(left ? 15 : -15);
        this.status = left ? 'Map turned left.' : 'Map turned right.';
        break;
      }
      case 'map-center':
        this.centerMapOnViewer();
        this.status = 'Map centered on you.';
        break;
    }
  },

  drawGraph() {
    for (const { el } of [...this.cards.values(), ...this.edges]) {
      disposeMeshes(el);
      el.remove();
    }
    this.cards.clear();

    const levels = noteLevels(this.map.links);
    const levelOf = (note) => levels.get(note.id) ?? 2;
    this.map.notes.forEach((note) => {
      const card = noteCard(this.graph, note, levelOf(note));
      const { el } = card;
      if (note.rotation) el.object3D.quaternion.fromArray(note.rotation);
      else el.object3D.rotation.y = -bearing(note.position);
      el.dataset.noteId = note.id;
      el.classList.add('interactive');
      el.addEventListener('click', () => this.select(note.id));
      this.cards.set(note.id, card);
    });

    this.edges = this.map.links.map(([from, to]) => {
      const el = entity(this.graph);
      // The note further from the root gives the link its color and thickness.
      const [outer] = [from, to]
        .map((id) => this.map.notes.find((note) => note.id === id))
        .sort((a, b) => levelOf(b) - levelOf(a));
      const mesh = flatMesh(new THREE.BufferGeometry(), lineColors[outer.color]);
      el.setObject3D('mesh', mesh);
      const radius = noteStyles[Math.min(levelOf(outer), 2)].linkRadius;
      return { from, to, el, mesh, radius, points: [] };
    });
    this.updateLinks();
  },

  updateLinks(movedNoteId) {
    const point = new THREE.Vector3();
    const inverseRotation = new THREE.Quaternion();
    const toLocal = ({ el: { object3D } }, vector) =>
      vector
        .sub(object3D.position)
        .applyQuaternion(inverseRotation.copy(object3D.quaternion).invert());

    this.edges.forEach((edge) => {
      const { from, to, mesh, radius } = edge;
      if (movedNoteId !== undefined && from !== movedNoteId && to !== movedNoteId) return;
      const startCard = this.cards.get(from);
      const endCard = this.cards.get(to);
      const start = startCard.el.object3D.position;
      const end = endCard.el.object3D.position;

      // Find where the path comes out from under a note, walking from t = origin.
      const leaveNote = (card, origin) => {
        const at = (distance) => Math.abs(origin - distance);
        const covered = (distance) =>
          isUnderNote(card, toLocal(card, linkPoint(start, end, at(distance), point)));
        let outside = 0;
        while (outside < 1 && covered(outside)) outside += 1 / 64;
        let inside = Math.max(0, outside - 1 / 64);
        for (let step = 0; step < 6; step++) {
          const middle = (inside + outside) / 2;
          if (covered(middle)) inside = middle;
          else outside = middle;
        }
        return at(outside);
      };
      const first = leaveNote(startCard, 0);
      const last = leaveNote(endCard, 1);
      mesh.visible = first < last;
      if (!mesh.visible) return;

      const points = Array.from({ length: linkSegments + 1 }, (_, index) =>
        linkPoint(
          start,
          end,
          THREE.MathUtils.lerp(first, last, index / linkSegments),
          new THREE.Vector3(),
        ),
      );
      // Ease both ends to just behind their note, also when the note is tilted.
      const behind = (card, vector) => {
        const depth = toLocal(card, point.copy(vector)).z;
        return new THREE.Vector3(0, 0, -0.01 - depth).applyQuaternion(card.el.object3D.quaternion);
      };
      const startShift = behind(startCard, points[0]);
      const endShift = behind(endCard, points[linkSegments]);
      points.forEach((vector, index) => {
        const t = index / linkSegments;
        vector.addScaledVector(startShift, 1 - t).addScaledVector(endShift, t);
      });
      edge.points = points;
      mesh.geometry.dispose();
      mesh.geometry = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(points),
        linkSegments,
        radius,
        8,
      );
      mesh.frustumCulled = false;
    });
  },

  select(id) {
    if (this.held) return;
    this.suggestion = null;
    if (!this.connecting) {
      this.selected = id;
      this.status = 'Note selected.';
    } else if (id === this.selected) {
      this.status = 'Choose a different note to connect.';
    } else if (
      this.map.links.some(
        ([a, b]) => (a === this.selected && b === id) || (b === this.selected && a === id),
      )
    ) {
      this.status = 'These notes are already connected.';
    } else {
      this.save();
      const levels = noteLevels(this.map.links);
      const [source, target] = [this.selected, id].map((noteId) =>
        this.map.notes.find((note) => note.id === noteId),
      );
      // A loose note takes on the color of the branch it joins.
      if (!levels.has(source.id) && levels.get(target.id) > 0) source.color = target.color;
      if (!levels.has(target.id) && levels.get(source.id) > 0) target.color = source.color;
      this.map.links.push([this.selected, id]);
      this.connecting = false;
      this.status = 'Notes connected.';
      this.drawGraph();
    }
    this.updateUi();
  },

  addNote(title, from) {
    if (this.held) return;
    this.save();
    const id = this.nextId++;
    const index = id - initialMap.notes.length - 1;
    const parent = this.map.notes.find((note) => note.id === from);
    const mapRotation = this.graph.object3D.getWorldQuaternion(new THREE.Quaternion());
    const localHeading = this.bodyForward.clone().applyQuaternion(mapRotation.invert());
    const position = parent
      ? findBranchPosition(this.map, parent)
      : findOpenPosition(this.map.notes, Math.atan2(localHeading.x, -localHeading.z), -0.32);
    this.map.notes.push({
      id,
      title,
      position,
      color: parent && parent.id !== 1 ? parent.color : colors[index % colors.length],
    });
    if (from) this.map.links.push([from, id]);
    this.selected = id;
    this.connecting = false;
    this.suggestion = null;
    this.status = from ? 'Suggestion added and linked.' : 'Note added. Choose Connect to link it.';
    this.drawGraph();
    this.updateUi();
  },

  renameNote(id, title) {
    const note = this.map.notes.find((item) => item.id === id);
    if (!note || !title || title === note.title) {
      this.status = 'Note not changed.';
    } else {
      this.save();
      note.title = title;
      this.selected = id;
      this.suggestion = null; // it belonged to the previous text
      this.status = 'Note changed.';
      this.drawGraph();
    }
    this.updateUi();
  },

  // Removes one note with its connections. Notes that were attached to it stay as loose notes.
  deleteNote(id) {
    if (id === rootId) {
      this.status = 'The note in the center cannot be deleted.';
      return;
    }
    this.save();
    const { notes, links } = this.map;
    const [, parent] = pathToRoot(
      this.map,
      notes.find((note) => note.id === id),
    );
    this.map.notes = notes.filter((note) => note.id !== id);
    this.map.links = links.filter((link) => !link.includes(id));
    this.selected = parent?.id ?? rootId;
    this.connecting = false;
    this.suggestion = null;
    this.status = 'Note deleted. Undo brings it back.';
    this.drawGraph();
  },

  save() {
    this.past.push(structuredClone(this.map));
    this.future = [];
  },

  restore(source, destination, status) {
    if (!source.length) return;
    destination.push(this.map);
    this.map = source.pop();
    if (!this.map.notes.some((note) => note.id === this.selected)) this.selected = 1;
    this.connecting = false;
    this.suggestion = null;
    this.status = status;
    this.drawGraph();
  },

  setAiEnabled(enabled) {
    this.aiEnabled = enabled;
    if (settings.ai !== enabled) saveSettings({ ai: enabled });
    this.suggestion = null;
    this.summaryOpen = false;
    this.connecting = false;
    this.status = enabled ? 'AI suggestions enabled.' : 'AI suggestions paused.';
    this.updateUi();
  },

  // Write a new note or, with the id of a note, change its text.
  openNoteEditor(id) {
    this.bodyMenuOpen = false;
    this.editing = id;
    const title = id ? this.map.notes.find((note) => note.id === id).title : '';
    this.dom['note-editor-title'].textContent = id ? 'Edit note' : 'New note';
    this.dom['save-note'].textContent = id ? 'Save' : 'Add';
    this.dom['note-text'].value = title;
    this.dom['speech-status'].textContent = '';
    if (!this.dom['note-editor'].open) this.dom['note-editor'].showModal();
    this.dom['note-text'].select();
    this.updateUi();
  },

  // Why voice input cannot start, or undefined if it can.
  speechProblem() {
    if (!speechSupported) return 'This browser does not support voice input.';
    if (!settings.microphone) return 'Allow voice input under Demo & privacy first.';
    return undefined;
  },

  cancelListening() {
    this.stopListening?.();
    this.stopListening = undefined;
    const button = this.dom['speak-note'];
    if (button.getAttribute('aria-pressed') === 'true') this.dom['speech-status'].textContent = '';
    button.textContent = 'Speak';
    button.setAttribute('aria-pressed', 'false');
  },

  // The text lands in the input first, so the viewer can correct it before adding the note.
  dictateIntoEditor() {
    const status = this.dom['speech-status'];
    const problem = this.speechProblem();
    if (problem) {
      status.textContent = problem;
      if (speechSupported) {
        this.dom['note-editor'].close();
        document.dispatchEvent(new CustomEvent('mindweb-open-intro'));
      }
      return;
    }
    const button = this.dom['speak-note'];
    const input = this.dom['note-text'];
    button.textContent = 'Stop';
    button.setAttribute('aria-pressed', 'true');
    status.textContent = 'Listening… say your idea.';
    this.stopListening = listen({
      language: settings.language,
      onText: (text) => {
        input.value = toTitle(text);
      },
      onEnd: ({ text, problem: failure }) => {
        this.cancelListening();
        status.textContent =
          failure ??
          (text.trim().length > 32
            ? 'Shortened to fit on the note.'
            : `Check the text, then ${this.editing ? 'save' : 'add'} it.`);
        input.focus();
      },
    });
  },

  // There is no text field in the scene, so spoken or written notes are added directly.
  addFromHeadset(text) {
    this.cancelListening();
    if (text) this.addNote(toTitle(text));
    else this.status = 'No note added.';
    this.updateUi();
  },

  editInHeadset() {
    if (this.stopListening) {
      this.cancelListening();
      this.status = 'Input stopped.';
      return;
    }
    if (!hasKeyboard(this.scene)) {
      this.status = 'This headset browser has no keyboard for editing.';
      return;
    }
    const { id, title } = this.map.notes.find((note) => note.id === this.selected);
    this.status = 'Change the text, then close the keyboard.';
    this.stopListening = askForText({
      session: this.scene.xrSession, // AI-generated with Codex for Quest keyboard dismissal.
      initial: title,
      onText: (text) => {
        this.status = text;
        this.menuStatus.setText(text);
      },
      onDone: (text) => {
        this.cancelListening();
        this.renameNote(id, text === title ? title : toTitle(text));
      },
    });
  },

  writeInHeadset(hint) {
    if (this.stopListening) {
      this.cancelListening();
      this.status = 'Input stopped.';
      return;
    }
    if (!hasKeyboard(this.scene)) {
      this.addNote('New idea');
      return;
    }
    this.status = hint;
    this.stopListening = askForText({
      session: this.scene.xrSession, // AI-generated with Codex for Quest keyboard dismissal.
      onText: (text) => {
        this.status = text || hint;
        this.menuStatus.setText(this.status);
      },
      onDone: (text) => this.addFromHeadset(text),
    });
  },

  dictateInHeadset() {
    // AI-generated with Codex based on the group's Quest test.
    const keyboardHint = 'Tap the keyboard microphone, speak, then select Done.';
    if (this.stopListening) {
      this.cancelListening();
      this.status = 'Voice input stopped.';
    } else if (!settings.microphone) {
      this.status = 'Voice input is off. Allow it with ? above.';
    } else if (speechSupported && !this.speechFailed) {
      this.status = 'Listening… say your idea.';
      this.stopListening = listen({
        language: settings.language,
        onEnd: ({ text, problem, silent }) => {
          if (text) {
            this.addFromHeadset(text);
            return;
          }
          this.cancelListening();
          this.status = problem;
          // Some headset browsers offer speech recognition that never works.
          if (!silent && hasKeyboard(this.scene)) {
            this.speechFailed = true;
            this.writeInHeadset(keyboardHint);
          }
          this.updateUi();
        },
      });
    } else if (hasKeyboard(this.scene)) {
      this.writeInHeadset(keyboardHint);
    } else {
      this.status = 'This headset browser does not support voice input.';
    }
  },

  // Offer the next idea for the selected note that is neither on the map nor skipped.
  summary() {
    const topicOf = (note) => pathToRoot(this.map, note).at(-2);
    return summarize(this.map, noteLevels(this.map.links), topicOf);
  },

  suggestNext() {
    const note = this.map.notes.find(({ id }) => id === this.selected);
    const titles = pathToRoot(this.map, note).map(({ title }) => title);
    const ideas = ideasFor(titles).filter(
      ([title]) => !this.map.notes.some((item) => item.title === title),
    );
    if (!this.skippedIdeas.has(note.id)) this.skippedIdeas.set(note.id, new Set());
    const skipped = this.skippedIdeas.get(note.id);
    const index = ideas.findIndex(([title]) => !skipped.has(title));
    if (index < 0) {
      skipped.clear(); // asking again starts over
      this.suggestion = null;
      this.status = 'No more ideas. Choose AI ideas to start over.';
      return;
    }
    const [title, why] = ideas[index];
    this.suggestion = { title, why, from: note.id };
    this.status = `Idea ${index + 1} of ${ideas.length}. Add it or skip to the next.`;
  },

  setColor({ name, fill }) {
    const note = this.map.notes.find(({ id }) => id === this.selected);
    if (note.color === fill) return;
    this.save();
    note.color = fill;
    this.status = `Note color: ${name}.`;
    this.drawGraph();
  },

  act(action) {
    if (this.held) return;
    const color = /^color-(\d+)$/.exec(action);
    if (color) {
      this.setColor(palette[Number(color[1])]);
      this.updateUi();
      return;
    }
    switch (action) {
      case 'toggle-body-menu':
        this.bodyMenuOpen = !this.bodyMenuOpen;
        if (!this.bodyMenuOpen) {
          this.adjustMapOpen = false;
          this.colorsOpen = false;
          this.summaryOpen = false;
        }
        break;
      case 'follow':
        this.followViewer = !this.followViewer;
        if (this.followViewer) this.bringMapIntoView();
        this.status = this.followViewer
          ? 'The map follows you as you walk.'
          : 'The map stays here.';
        break;
      case 'adjust-map':
        this.adjustMapOpen = !this.adjustMapOpen;
        this.colorsOpen = false;
        this.status = this.adjustMapOpen ? 'Choose how to adjust the map.' : 'Map tools ready.';
        break;
      case 'finish-adjustment':
        this.adjustMapOpen = false;
        this.status = 'Map tools ready.';
        break;
      case 'map-smaller':
      case 'map-larger':
      case 'map-lower':
      case 'map-higher':
      case 'map-turn-left':
      case 'map-turn-right':
      case 'map-center':
        this.adjustMap(action);
        break;
      case 'connect':
        this.connecting = !this.connecting;
        this.suggestion = null;
        this.status = this.connecting ? 'Select another note to link it.' : 'Connection cancelled.';
        if (this.connecting) this.bodyMenuOpen = false;
        break;
      case 'new-note':
        if (inHeadset(this.scene)) {
          this.writeInHeadset('Write your idea, then close the keyboard.');
          break;
        } else {
          this.openNoteEditor();
        }
        return;
      case 'edit':
        this.connecting = false;
        if (inHeadset(this.scene)) {
          this.editInHeadset();
          break;
        }
        this.openNoteEditor(this.selected);
        return;
      case 'speak':
        if (inHeadset(this.scene)) {
          this.dictateInHeadset();
          break;
        }
        this.openNoteEditor();
        this.dictateIntoEditor();
        return;
      case 'open-intro':
        this.bodyMenuOpen = false;
        document.dispatchEvent(new CustomEvent('mindweb-open-intro'));
        break;
      case 'switch-xr': // AI-generated with Codex.
        switchHeadsetMode().then((problem) => {
          if (!problem) return;
          this.status = problem;
          this.updateUi();
        });
        return;
      case 'enter-ar':
      case 'enter-vr':
        this.status = startMode(action.slice(-2)) || this.status;
        break;
      case 'bring-here':
        this.centerMapOnViewer();
        this.bringMapIntoView();
        if (inHeadset(this.scene)) this.matchEyeLevel();
        this.status = 'The map is in front of you.';
        break;
      case 'delete':
        this.deleteNote(this.selected);
        break;
      case 'undo':
        this.restore(this.past, this.future, 'Last change undone.');
        break;
      case 'redo':
        this.restore(this.future, this.past, 'Last change restored.');
        break;
      case 'color':
        this.colorsOpen = !this.colorsOpen;
        this.adjustMapOpen = false;
        this.status = this.colorsOpen ? 'Choose a color for the note.' : 'Map tools ready.';
        break;
      case 'finish-color':
        this.colorsOpen = false;
        this.status = 'Map tools ready.';
        break;
      case 'priority': {
        const note = this.map.notes.find(({ id }) => id === this.selected);
        this.save();
        note.priority = !note.priority;
        this.status = note.priority ? 'Note marked as a priority.' : 'Priority removed.';
        this.drawGraph();
        break;
      }
      case 'suggest':
        if (!this.aiEnabled) this.setAiEnabled(true); // can be turned off again with ?
        this.connecting = false;
        this.suggestNext();
        break;
      case 'summary':
        if (!this.aiEnabled) this.setAiEnabled(true);
        this.connecting = false;
        this.suggestion = null;
        this.summaryOpen = true;
        this.status = 'Made from the notes on your map.';
        break;
      case 'summary-ideas':
        this.selected = this.summary().next;
        this.summaryOpen = false;
        this.suggestNext();
        break;
      case 'close-summary':
        this.summaryOpen = false;
        this.status = 'Map tools ready.';
        break;
      case 'close-idea':
        this.suggestion = null;
        this.status = 'Map tools ready.';
        break;
      case 'accept':
        if (this.suggestion) this.addNote(this.suggestion.title, this.suggestion.from);
        return;
      case 'skip':
        if (!this.suggestion) return;
        this.skippedIdeas.get(this.suggestion.from).add(this.suggestion.title);
        this.suggestNext();
        break;
      case 'why':
        if (this.suggestion) this.suggestion.explained = !this.suggestion.explained;
        break;
    }
    this.updateUi();
  },

  updateUi() {
    const selected = this.map.notes.find((note) => note.id === this.selected);
    this.cards.forEach(({ focus }, id) => {
      focus.visible = id === this.selected;
    });
    this.dom['map-status'].textContent = this.status;

    const showBodyTools = inHeadset(this.scene) || !this.dom['note-editor'].open;
    const showPanel = showBodyTools && this.bodyMenuOpen;
    const showBadge = showBodyTools && !this.bodyMenuOpen;
    this.menuBadge.update({ label: this.connecting ? 'Pick a note' : 'Menu +' });
    this.menuBadge.el.setAttribute('visible', showBadge);
    this.menuBadge.el.classList.toggle('interactive', showBadge);
    this.menuPanel.setAttribute('visible', showPanel);
    this.menuPanel.classList.toggle('interactive', showPanel);
    this.updateBodyMenuPose();
    this.updateFollowPosition();
    const idea = this.suggestion;
    let openPage = 'main';
    if (this.colorsOpen) openPage = 'color';
    else if (this.adjustMapOpen) openPage = 'adjust';
    else if (this.summaryOpen) openPage = 'summary';
    else if (idea) openPage = 'idea';
    const { title, bottom } = menuPages[openPage];
    this.resizeMenu(openPage === 'idea' && idea.explained ? explanationBottom : bottom);
    this.menuTitle.setText(title);
    this.menuStatus.setText(this.status);
    const captions = {
      main: ['Create', `Note · ${selected.title}`, 'Map'],
      idea: [`For · ${selected.title}`],
    };
    this.menuCaptions.forEach(({ setText }, index) => setText(captions[openPage]?.[index] ?? ''));
    const summary = openPage === 'summary' ? this.summary().lines : [];
    this.menuSummary.forEach((labels, index) =>
      labels.forEach(({ setText }, part) => setText(summary[index]?.[part] ?? '')),
    );
    this.menuIdea.setText(openPage === 'idea' ? idea.title : '');
    this.menuWhy.setText(openPage === 'idea' && idea.explained ? idea.why : '');
    this.menuButtons.forEach(({ el, update, page }, action) => {
      // AI-generated with Codex. The switch is for headsets, a computer shows AR and VR instead.
      const visible =
        showPanel &&
        (page === undefined || page === openPage) &&
        (action !== 'switch-xr' || inHeadset(this.scene)) &&
        (!['enter-ar', 'enter-vr'].includes(action) || !inHeadset(this.scene));
      const enabled =
        visible &&
        (action !== 'undo' || this.past.length > 0) &&
        (action !== 'redo' || this.future.length > 0) &&
        (action !== 'delete' || this.selected !== rootId);
      el.setAttribute('visible', visible);
      el.classList.toggle('interactive', enabled);
      const active =
        (action === 'connect' && this.connecting) ||
        (action === 'speak' && Boolean(this.stopListening)) ||
        (action === 'why' && Boolean(idea?.explained)) ||
        (action === 'follow' && this.followViewer) ||
        (action === 'priority' && Boolean(selected.priority)) ||
        action === `color-${colors.indexOf(selected.color)}` ||
        ['accept', 'summary-ideas', 'finish-color', 'finish-adjustment'].includes(action);
      update({ active, enabled, ...(!enabled && { hover: false }) });
    });
    this.menuButtons.get('follow').update({ label: this.followViewer ? 'Following' : 'Follow me' });
    // AI-generated with Codex.
    this.menuButtons
      .get('switch-xr')
      .update({ label: `Switch to ${otherHeadsetMode().toUpperCase()}` });
    this.scene
      .querySelectorAll('[raycaster]')
      .forEach((el) => el.components.raycaster?.refreshObjects());
  },

  grab(hand) {
    if (this.held) return;
    const target = hand.components.raycaster?.intersectedEls.find((el) => el.dataset.noteId);
    if (!target) return;
    hand.object3D.updateWorldMatrix(true, false);
    target.object3D.updateWorldMatrix(true, false);
    const offset = hand.object3D.matrixWorld.clone().invert().multiply(target.object3D.matrixWorld);
    this.hold(target, 'Release Grip to place the note.', {
      hand,
      offset,
      transform: new THREE.Matrix4(),
    });
  },

  // With the mouse only notes without a connection can be moved, so branches keep their layout.
  canDrag(target) {
    const id = Number(target?.dataset.noteId);
    return Boolean(id) && !this.map.links.some((link) => link.includes(id));
  },

  hold(target, status, grip) {
    const id = Number(target.dataset.noteId);
    this.held = { target, note: this.map.notes.find((item) => item.id === id), ...grip };
    this.selected = id;
    this.suggestion = null;
    this.connecting = false;
    this.status = status;
    this.updateUi();
  },

  tick() {
    this.updateBodyMenuPose();
    this.updateFollowPosition();
    if (!this.held?.hand) return; // a note held with the mouse is moved by bindPointer
    const { hand, target, note, offset, transform } = this.held;
    const graph = this.graph.object3D;
    const object = target.object3D;
    graph.updateWorldMatrix(true, false);
    hand.object3D.updateWorldMatrix(true, false);
    transform.copy(graph.matrixWorld).invert().multiply(hand.object3D.matrixWorld).multiply(offset);
    transform.decompose(object.position, object.quaternion, object.scale);
    this.updateLinks(note.id);
  },

  release() {
    if (!this.held) return;
    const { target, note } = this.held;
    this.save();
    note.position = target.object3D.position.toArray();
    note.rotation = target.object3D.quaternion.toArray();
    this.held = null;
    this.status = 'Note placed.';
    this.updateUi();
  },

  remove() {
    this.cancelListening();
    this.events.abort();
  },
});

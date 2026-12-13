import { roundedRect } from '../utils/rounded-rect.js';
import { param } from '../utils/url-params.js';

const THREE = AFRAME.THREE;
const ink = '#382436';
const accent = '#783e65';
const outlinePadding = 0.0065;
const linkRadius = 0.0035;
const noteOpacity = 0.86;
const mapRadius = 2.1;
const centerClearance = 1.2;
const arcSegments = 16;
const colors = ['#e7d6f7', '#d2efdc', '#fceab9', '#d7e8fc', '#f8ccdd'];

function ringPosition(angle, height, radius = mapRadius) {
  return [Math.sin(angle) * radius, height, -Math.cos(angle) * radius];
}

const bearing = ([x, , z]) => Math.atan2(x, -z);
const degrees = THREE.MathUtils.degToRad;
const frontFacing = [0, 0, 0, 1];

const initialMap = {
  notes: [
    { id: 1, title: 'Startup', position: [0, 0, -2.35], color: colors[4] },
    { id: 2, title: 'Management', position: [-0.49, 0.245, -2.47], color: colors[0] },
    { id: 3, title: 'Marketing', position: [0.49, 0.24, -2.265], color: colors[1] },
    { id: 4, title: 'Product', position: [-0.5, -0.23, -2.23], color: colors[2] },
    { id: 5, title: 'Finances', position: [0.49, -0.235, -2.445], color: colors[3] },
  ].map((note) => ({ ...note, rotation: frontFacing })),
  links: [
    [1, 2],
    [1, 3],
    [1, 4],
    [1, 5],
  ],
};

function findOpenPosition(notes, angle, preferredHeight) {
  for (const offset of [0, -14, 14, -28, 28, -42, 42]) {
    for (const height of [preferredHeight, 0.42, -0.42, 0.7, -0.7]) {
      const position = ringPosition(angle + degrees(offset), height);
      const free = notes.every(
        ({ position: [x, y, z] }) =>
          Math.abs(y - position[1]) >= 0.24 || Math.hypot(x - position[0], z - position[2]) >= 0.52,
      );
      if (free) return position;
    }
  }
  const outerRadius = Math.max(
    mapRadius,
    ...notes.map(({ position: [x, , z] }) => Math.hypot(x, z)),
  );
  return ringPosition(angle, preferredHeight, outerRadius + 0.54);
}

function crossesCenter(start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  if (
    !lengthSquared ||
    Math.min(Math.hypot(start.x, start.z), Math.hypot(end.x, end.z)) <= centerClearance
  ) {
    return false;
  }
  const t = THREE.MathUtils.clamp(-(start.x * dx + start.z * dz) / lengthSquared, 0, 1);
  return Math.hypot(start.x + dx * t, start.z + dz * t) < centerClearance;
}

const demoIdeas = {
  startup: ['Customer interviews', 'Talk to potential users before committing to a direction.'],
  management: [
    'Team responsibilities',
    'Name an owner for each task so the team knows who can help.',
  ],
  marketing: [
    'Target audience',
    'Choose who you want to reach before you decide where to promote the startup.',
  ],
  product: [
    'Clickable prototype',
    'Test one key interaction with users before building the full product.',
  ],
  finances: ['Monthly costs', 'List recurring expenses to estimate how much runway you have.'],
};

function entity(parent, position = [0, 0, 0]) {
  const el = document.createElement('a-entity');
  el.setAttribute('position', { x: position[0], y: position[1], z: position[2] });
  parent.appendChild(el);
  el.object3D.position.fromArray(position);
  return el;
}

function canvasLabel(el, width, height, maxLines = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((canvas.width * height) / width);
  const context = canvas.getContext('2d');
  const fontSize = Math.round((canvas.height * 0.38) / maxLines);
  context.fillStyle = ink;
  context.font = `600 ${fontSize}px system-ui, sans-serif`;
  context.textAlign = 'center';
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
      context.fillText(line, canvas.width / 2, y, maxWidth);
    });
    texture.needsUpdate = true;
  };
  return { lettering, setText };
}

function panel(parent, position, width, height, color, label) {
  const el = entity(parent, position);
  const surface = new THREE.Mesh(
    roundedRect(width, height, height * 0.3),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
  );
  el.setObject3D('mesh', surface);
  const { lettering, setText } = canvasLabel(el, width * 0.91, height);
  setText(label);
  return { el, surface, lettering, setText };
}

function distanceToOutline(card, direction) {
  const x = Math.abs(direction.x);
  const y = Math.abs(direction.y);
  const halfWidth = card.width / 2 + outlinePadding;
  const halfHeight = card.height / 2 + outlinePadding;
  const radius = card.height * 0.3 + outlinePadding;
  const edge = Math.min(halfWidth / x, halfHeight / y);
  const cornerX = halfWidth - radius;
  const cornerY = halfHeight - radius;
  if (x * edge <= cornerX || y * edge <= cornerY || !Number.isFinite(edge)) return edge;
  const squared = x * x + y * y;
  const dot = x * cornerX + y * cornerY;
  const corner = cornerX * cornerX + cornerY * cornerY - radius * radius;
  return (dot + Math.sqrt(Math.max(0, dot * dot - squared * corner))) / squared;
}

const bodyMenuButtons = [
  ['connect', 'Connect', -0.5, 0.1],
  ['new-note', 'New note', -0.25, 0.1],
  ['undo', 'Undo', 0, 0.1],
  ['redo', 'Redo', 0.25, 0.1],
  ['suggest', 'AI demo', 0.5, 0.1],
  ['color', 'Color', -0.5, -0.03],
  ['priority', 'Priority', -0.25, -0.03],
  ['ai-setting', 'AI toggle', 0, -0.03],
  ['follow', 'Follow me', 0.25, -0.03],
  ['adjust-map', 'Adjust', 0.5, -0.03],
  ['accept', 'Add', -0.25, -0.34],
  ['skip', 'Skip', 0, -0.34],
  ['why', 'Why?', 0.25, -0.34],
  ['toggle-body-menu', '−', 0.5, 0.35],
];

const adjustmentButtons = [
  ['map-smaller', 'Smaller', -0.375, 0.1],
  ['map-larger', 'Larger', -0.125, 0.1],
  ['map-lower', 'Lower', 0.125, 0.1],
  ['map-higher', 'Higher', 0.375, 0.1],
  ['map-turn-left', 'Turn left', -0.375, -0.04],
  ['map-turn-right', 'Turn right', -0.125, -0.04],
  ['map-center', 'Center here', 0.125, -0.04],
  ['finish-adjustment', 'Done', 0.375, -0.04],
];

AFRAME.registerComponent('spatial-mind-map', {
  init() {
    this.map = structuredClone(initialMap);
    this.nextId = 6;
    this.selected = 1;
    this.past = [];
    this.future = [];
    this.aiEnabled = false;
    this.followViewer = false;
    this.bodyMenuOpen = false;
    this.adjustMapOpen = false;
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
        'ai-enabled',
        'adjust-map-controls',
        'desktop-tools-toggle',
        'map-tools',
        'note-editor',
        'selected-note',
        'map-status',
        'suggestion-intro',
        'suggestion-result',
        'suggestion-title',
        'suggestion-why',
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
            if (!look || this.scene.is('vr-mode') || this.scene.is('ar-mode')) return;
            look.yawObject.rotation.y = -degrees(Number(button.dataset.lookDirection));
            look.pitchObject.rotation.x = 0;
            look.updateOrientation();
            this.updateBodyMenuPose();
          },
          options,
        );
      });
    this.dom['desktop-tools-toggle'].addEventListener(
      'click',
      () => this.setDesktopTools(this.dom['map-tools'].hidden),
      options,
    );
    this.dom['ai-enabled'].addEventListener(
      'change',
      (event) => this.setAiEnabled(event.currentTarget.checked),
      options,
    );
    const inspector = document.querySelector('.inspector');
    inspector.addEventListener(
      'click',
      (event) => {
        const action = event.target.closest('[data-map-action]')?.dataset.mapAction;
        if (action) this.act(action);
      },
      options,
    );
    document.getElementById('note-form').addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        const input = event.currentTarget.elements.title;
        const title = input.value.trim();
        if (!title) return;
        this.dom['note-editor'].close();
        this.addNote(title);
        event.currentTarget.reset();
      },
      options,
    );
    document
      .getElementById('cancel-note')
      .addEventListener('click', () => this.dom['note-editor'].close(), options);
    this.dom['note-editor'].addEventListener('close', () => this.updateUi(), options);
    this.scene.addEventListener('enter-vr', () => this.updateUi(), options);
    this.scene.addEventListener(
      'exit-vr',
      () => {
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
    const canPick = (event) =>
      event.target === this.scene.canvas && !this.scene.is('vr-mode') && !this.scene.is('ar-mode');
    let press = null;
    this.scene.addEventListener(
      'pointerdown',
      (event) => {
        if (canPick(event) && event.button === 0) {
          press = { id: event.pointerId, x: event.clientX, y: event.clientY };
        }
      },
      options,
    );
    this.scene.addEventListener(
      'pointercancel',
      () => {
        press = null;
      },
      options,
    );
    this.scene.addEventListener(
      'pointerup',
      (event) => {
        const start = press;
        press = null;
        if (
          !start ||
          start.id !== event.pointerId ||
          !canPick(event) ||
          Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5
        )
          return;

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
        const hit = ray.intersectObjects(targets)[0]?.object.el;
        if (hit?.dataset.noteId) this.select(Number(hit.dataset.noteId));
        if (hit?.dataset.mapAction && hit.classList.contains('interactive')) {
          this.act(hit.dataset.mapAction);
        }
      },
      options,
    );
  },

  buildBodyMenu() {
    this.menuBadge = panel(this.el, [0, 0, 0], 0.115, 0.052, '#edcce0', 'Menu +');
    this.menuBadge.el.id = 'body-menu-toggle';
    this.menuBadge.el.dataset.mapAction = 'toggle-body-menu';
    this.menuBadge.el.addEventListener('click', () => {
      if (this.menuBadge.el.classList.contains('interactive')) this.act('toggle-body-menu');
    });

    const tools = entity(this.el);
    tools.id = 'body-menu-panel';
    tools.object3D.scale.setScalar(0.39);
    this.menuPanel = tools;
    const backdrop = new THREE.Mesh(
      roundedRect(1.34, 0.93, 0.085),
      new THREE.MeshBasicMaterial({ color: '#fffbfa' }),
    );
    backdrop.position.z = -0.015;
    tools.setObject3D('backdrop', backdrop);
    this.menuTitle = canvasLabel(entity(tools, [-0.12, 0.35, 0]), 0.72, 0.14);
    this.menuStatus = canvasLabel(entity(tools, [0, 0.22, 0]), 1.12, 0.12);
    this.menuIdea = canvasLabel(entity(tools, [0, -0.18, 0]), 1.12, 0.22, 2);
    this.menuButtons = new Map();
    [...bodyMenuButtons, ...adjustmentButtons].forEach(([action, label, x, y], index) => {
      const { el, surface, setText } = panel(tools, [x, y, 0], 0.22, 0.1, '#f3dbe9', label);
      el.dataset.mapAction = action;
      el.addEventListener('click', () => {
        if (el.classList.contains('interactive')) this.act(action);
      });
      this.menuButtons.set(action, {
        el,
        surface,
        setText,
        adjustment: index >= bodyMenuButtons.length,
      });
    });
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
    const side = Math.min(open ? 0.29 : 0.35, (open ? 0.13 : 0.22) * camera.aspect);
    this.menuPosition
      .copy(this.bodyOrigin)
      .addScaledVector(this.bodyForward, open ? 1.08 : 0.79)
      .addScaledVector(this.bodyRight, -side);
    this.menuPosition.y -= open ? 0.14 : 0.25;
    target.position.copy(this.el.object3D.worldToLocal(this.menuPosition));
    target.lookAt(this.bodyOrigin);
  },

  setDesktopTools(open) {
    if (open) {
      this.bodyMenuOpen = false;
      this.adjustMapOpen = false;
    }
    this.dom['map-tools'].hidden = !open;
    this.dom['desktop-tools-toggle'].setAttribute('aria-expanded', String(open));
    if (this.scene.renderer) this.scene.resize();
    this.updateUi();
  },

  updateFollowPosition() {
    if (this.followViewer) this.centerMapOnViewer();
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
    this.cards.forEach(({ el, surface, outline, lettering }) => {
      el.remove();
      lettering.material.map.dispose();
      for (const mesh of [surface, outline, lettering]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    });
    this.cards.clear();
    this.edges.forEach(({ el, mesh, arc }) => {
      el.remove();
      mesh.geometry.dispose();
      mesh.material.dispose();
      arc.geometry.dispose();
      arc.material.dispose();
    });

    this.map.notes.forEach((note) => {
      const isRoot = note.id === 1;
      const width = isRoot ? 0.54 : 0.44;
      const height = isRoot ? 0.2 : 0.15;
      const { el, surface, lettering } = panel(
        this.graph,
        note.position,
        width,
        height,
        note.color,
        note.priority ? `★ ${note.title}` : note.title,
      );
      surface.material.setValues({ transparent: true, opacity: noteOpacity, depthWrite: false });
      const outline = new THREE.Mesh(
        roundedRect(
          width + 2 * outlinePadding,
          height + 2 * outlinePadding,
          height * 0.3 + outlinePadding,
          outlinePadding,
        ),
        new THREE.MeshBasicMaterial({ color: '#b88fa5', side: THREE.DoubleSide }),
      );
      el.setObject3D('outline', outline);
      if (note.rotation) el.object3D.quaternion.fromArray(note.rotation);
      else el.object3D.rotation.y = -bearing(note.position);
      el.dataset.noteId = note.id;
      el.classList.add('interactive');
      el.addEventListener('click', () => this.select(note.id));
      this.cards.set(note.id, { el, surface, outline, lettering, width, height });
    });

    this.edges = this.map.links.map(([from, to]) => {
      const el = entity(this.graph);
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(linkRadius, linkRadius, 1, 8),
        new THREE.MeshBasicMaterial({ color: '#a77f99' }),
      );
      const arcGeometry = new THREE.BufferGeometry();
      arcGeometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array((arcSegments + 1) * 3), 3),
      );
      const arc = new THREE.Line(
        arcGeometry,
        new THREE.LineBasicMaterial({ color: '#a77f99', transparent: true, opacity: 0.78 }),
      );
      arc.frustumCulled = false;
      el.setObject3D('mesh', mesh);
      el.setObject3D('arc', arc);
      return { from, to, el, mesh, arc };
    });
    this.updateLinks();
  },

  updateLinks(movedNoteId) {
    const direction = new THREE.Vector3();
    const localDirection = new THREE.Vector3();
    const inverseRotation = new THREE.Quaternion();
    const startPoint = new THREE.Vector3();
    const endPoint = new THREE.Vector3();
    const up = THREE.Object3D.DEFAULT_UP;
    const putOnEdge = (card, sign, point) => {
      const { position, quaternion } = card.el.object3D;
      inverseRotation.copy(quaternion).invert();
      localDirection.copy(direction).multiplyScalar(sign).applyQuaternion(inverseRotation);
      const distance = distanceToOutline(card, localDirection);
      if (Number.isFinite(distance)) {
        point
          .set(localDirection.x * distance, localDirection.y * distance, -outlinePadding)
          .applyQuaternion(quaternion)
          .add(position);
      }
      return distance;
    };
    this.edges.forEach(({ from, to, mesh: line, arc }) => {
      if (movedNoteId !== undefined && from !== movedNoteId && to !== movedNoteId) return;
      const startCard = this.cards.get(from);
      const endCard = this.cards.get(to);
      const start = startCard.el.object3D.position;
      const end = endCard.el.object3D.position;
      if (crossesCenter(start, end)) {
        // Long branches wrap around the outside of the room instead of crossing the viewer.
        const points = arc.geometry.attributes.position;
        const startAngle = Math.atan2(start.x, -start.z);
        const endAngle = Math.atan2(end.x, -end.z);
        const turn =
          THREE.MathUtils.euclideanModulo(endAngle - startAngle + Math.PI, 2 * Math.PI) - Math.PI;
        const startRadius = Math.hypot(start.x, start.z);
        const endRadius = Math.hypot(end.x, end.z);
        for (let index = 0; index <= arcSegments; index++) {
          const t = index / arcSegments;
          const angle = startAngle + t * turn;
          const radius = THREE.MathUtils.lerp(startRadius, endRadius, t);
          points.setXYZ(
            index,
            Math.sin(angle) * radius,
            THREE.MathUtils.lerp(start.y, end.y, t),
            -Math.cos(angle) * radius,
          );
        }
        direction.fromBufferAttribute(points, 1).sub(start).normalize();
        const startTrim = putOnEdge(startCard, 1, startPoint);
        direction
          .copy(end)
          .sub(localDirection.fromBufferAttribute(points, arcSegments - 1))
          .normalize();
        const endTrim = putOnEdge(endCard, -1, endPoint);
        points.setXYZ(0, startPoint.x, startPoint.y, startPoint.z);
        points.setXYZ(arcSegments, endPoint.x, endPoint.y, endPoint.z);
        points.needsUpdate = true;
        line.visible = false;
        arc.visible = Number.isFinite(startTrim + endTrim);
        return;
      }

      arc.visible = false;
      direction.subVectors(end, start);
      const length = direction.length();
      if (length === 0) {
        line.visible = false;
        return;
      }
      direction.divideScalar(length);
      const startTrim = putOnEdge(startCard, 1, startPoint);
      const endTrim = putOnEdge(endCard, -1, endPoint);
      line.visible = startTrim + endTrim < length;
      if (!line.visible) return;
      direction.subVectors(endPoint, startPoint);
      line.position.copy(startPoint).lerp(endPoint, 0.5);
      line.scale.y = direction.length();
      line.quaternion.setFromUnitVectors(up, direction.normalize());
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
    const index = this.map.notes.length - initialMap.notes.length;
    const parent = this.map.notes.find((note) => note.id === from);
    const mapRotation = this.graph.object3D.getWorldQuaternion(new THREE.Quaternion());
    const localHeading = this.bodyForward.clone().applyQuaternion(mapRotation.invert());
    const angle = parent ? bearing(parent.position) : Math.atan2(localHeading.x, -localHeading.z);
    const preferredHeight = parent
      ? THREE.MathUtils.clamp(parent.position[1] + 0.28, -0.65, 0.65)
      : -0.32;
    const position = findOpenPosition(this.map.notes, angle, preferredHeight);
    this.map.notes.push({
      id,
      title,
      position,
      color: colors[index % colors.length],
    });
    if (from) this.map.links.push([from, id]);
    this.selected = id;
    this.connecting = false;
    this.suggestion = null;
    this.status = from ? 'Suggestion added and linked.' : 'Note added. Choose Connect to link it.';
    this.drawGraph();
    this.updateUi();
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
    this.suggestion = null;
    this.connecting = false;
    this.status = enabled ? 'Demo suggestions enabled.' : 'Demo suggestions paused.';
    this.updateUi();
  },

  act(action) {
    if (this.held) return;
    switch (action) {
      case 'toggle-body-menu':
        this.bodyMenuOpen = !this.bodyMenuOpen;
        if (!this.bodyMenuOpen) this.adjustMapOpen = false;
        break;
      case 'follow':
        this.followViewer = !this.followViewer;
        this.status = this.followViewer
          ? 'The map follows you as you walk.'
          : 'The map stays here.';
        break;
      case 'adjust-map':
        this.adjustMapOpen = !this.adjustMapOpen;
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
        if (this.scene.is('vr-mode') || this.scene.is('ar-mode')) {
          this.addNote('New idea');
        } else {
          this.bodyMenuOpen = false;
          if (!this.dom['note-editor'].open) this.dom['note-editor'].showModal();
          this.updateUi();
        }
        return;
      case 'undo':
        this.restore(this.past, this.future, 'Last change undone.');
        break;
      case 'redo':
        this.restore(this.future, this.past, 'Last change restored.');
        break;
      case 'color':
      case 'priority': {
        const note = this.map.notes.find(({ id }) => id === this.selected);
        this.save();
        if (action === 'color') {
          note.color = colors[(colors.indexOf(note.color) + 1) % colors.length];
          this.status = 'Note color changed.';
        } else {
          note.priority = !note.priority;
          this.status = note.priority ? 'Note marked as a priority.' : 'Priority removed.';
        }
        this.drawGraph();
        break;
      }
      case 'ai-setting':
        this.setAiEnabled(!this.aiEnabled);
        return;
      case 'suggest': {
        if (!this.aiEnabled) return;
        const note = this.map.notes.find(({ id }) => id === this.selected);
        const key = note.title.toLowerCase();
        const contextual = Object.hasOwn(demoIdeas, key) ? demoIdeas[key] : undefined;
        const ideas = [
          contextual,
          ['Next experiment', 'Pick one assumption you can test with a small experiment.'],
          ['Success metric', 'Choose a measurable outcome so you can tell if the idea worked.'],
          ['Open question', 'Write down what you still need to learn about this idea.'],
        ].filter(Boolean);
        const idea = ideas.find(([title]) => !this.map.notes.some((item) => item.title === title));
        this.connecting = false;
        this.suggestion = idea ? { title: idea[0], why: idea[1], from: note.id } : null;
        this.status = idea
          ? 'Review the suggestion before adding it.'
          : 'All demo ideas are already on the map.';
        break;
      }
      case 'accept':
        if (this.suggestion) this.addNote(this.suggestion.title, this.suggestion.from);
        return;
      case 'skip':
        this.suggestion = null;
        this.status = 'Suggestion skipped.';
        break;
      case 'why':
        if (this.suggestion) this.suggestion.explained = !this.suggestion.explained;
        break;
    }
    this.updateUi();
  },

  updateUi() {
    const selected = this.map.notes.find((note) => note.id === this.selected);
    this.cards.forEach(({ outline }, id) =>
      outline.material.color.set(id === this.selected ? accent : '#b88fa5'),
    );
    const dom = this.dom;
    dom['selected-note'].textContent = selected.priority ? `★ ${selected.title}` : selected.title;
    dom['ai-enabled'].checked = this.aiEnabled;
    dom['map-status'].textContent = this.status;
    dom['suggestion-intro'].hidden = !this.aiEnabled || Boolean(this.suggestion);
    dom['suggestion-result'].hidden = !this.suggestion;
    dom['suggestion-title'].textContent = this.suggestion?.title ?? '';
    dom['suggestion-why'].textContent = this.suggestion?.why ?? '';
    dom['suggestion-why'].hidden = !this.suggestion?.explained;
    const button = (action) => document.querySelector(`.inspector [data-map-action="${action}"]`);
    button('connect').textContent = this.connecting ? 'Cancel link' : 'Connect';
    button('undo').disabled = !this.past.length;
    button('redo').disabled = !this.future.length;
    button('follow').setAttribute('aria-pressed', String(this.followViewer));
    button('adjust-map').setAttribute('aria-expanded', String(this.adjustMapOpen));
    dom['adjust-map-controls'].hidden = !this.adjustMapOpen;
    button('priority').setAttribute('aria-pressed', String(Boolean(selected.priority)));
    button('suggest').hidden = !this.aiEnabled || Boolean(this.suggestion);
    button('why').setAttribute('aria-expanded', String(Boolean(this.suggestion?.explained)));

    const showBodyTools =
      this.scene.is('vr-mode') ||
      this.scene.is('ar-mode') ||
      (dom['map-tools'].hidden && !dom['note-editor'].open);
    const showPanel = showBodyTools && this.bodyMenuOpen;
    const showBadge = showBodyTools && !this.bodyMenuOpen;
    this.menuBadge.el.setAttribute('visible', showBadge);
    this.menuBadge.el.classList.toggle('interactive', showBadge);
    this.menuPanel.setAttribute('visible', showPanel);
    this.menuPanel.classList.toggle('interactive', showPanel);
    this.updateBodyMenuPose();
    this.updateFollowPosition();
    this.menuTitle.setText(this.adjustMapOpen ? 'Adjust map' : 'Map tools');
    this.menuStatus.setText(this.status);
    const ideaText = this.suggestion?.explained
      ? this.suggestion.why
      : (this.suggestion?.title ?? '');
    this.menuIdea.setText(this.adjustMapOpen ? '' : ideaText);
    this.menuButtons.forEach(({ el, surface, setText, adjustment }, action) => {
      const suggestionAction = ['accept', 'skip', 'why'].includes(action);
      const visible =
        showPanel &&
        (action === 'toggle-body-menu' || adjustment === this.adjustMapOpen) &&
        (!suggestionAction || Boolean(this.suggestion)) &&
        (action !== 'suggest' || this.aiEnabled);
      const enabled =
        visible &&
        (action !== 'undo' || this.past.length > 0) &&
        (action !== 'redo' || this.future.length > 0);
      el.setAttribute('visible', visible);
      el.classList.toggle('interactive', enabled);
      const highlighted =
        (action === 'connect' && this.connecting) ||
        (action === 'ai-setting' && this.aiEnabled) ||
        (action === 'follow' && this.followViewer) ||
        (action === 'priority' && selected.priority);
      if (action === 'follow') setText(this.followViewer ? 'Following' : 'Follow me');
      surface.material.color.set(highlighted ? '#dbaecc' : enabled ? '#f3dbe9' : '#f3ebed');
    });
    this.scene
      .querySelectorAll('[raycaster]')
      .forEach((el) => el.components.raycaster?.refreshObjects());
  },

  grab(hand) {
    if (this.held) return;
    const target = hand.components.raycaster?.intersectedEls.find((el) => el.dataset.noteId);
    if (!target) return;
    const id = Number(target.dataset.noteId);
    const note = this.map.notes.find((item) => item.id === id);
    hand.object3D.updateWorldMatrix(true, false);
    target.object3D.updateWorldMatrix(true, false);
    const offset = hand.object3D.matrixWorld.clone().invert().multiply(target.object3D.matrixWorld);
    this.held = { hand, target, note, offset, transform: new THREE.Matrix4() };
    this.selected = id;
    this.suggestion = null;
    this.connecting = false;
    this.status = 'Release Grip to place the note.';
    this.updateUi();
  },

  tick() {
    this.updateBodyMenuPose();
    this.updateFollowPosition();
    if (!this.held) return;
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
    this.events.abort();
  },
});

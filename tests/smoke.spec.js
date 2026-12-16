import { test, expect } from '@playwright/test';
import { enterHeadset } from '../src/utils/headset.js';

// Most tests start behind the introduction. Tests named "first visit" see it.
test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.title.startsWith('first visit')) return;
  await page.addInitScript(() => {
    if (!localStorage.getItem('mindweb-settings'))
      localStorage.setItem('mindweb-settings', JSON.stringify({ introSeen: true }));
  });
});

// A stand-in for the browser's speech recognition that "hears" window.spoken.
const fakeSpeech = () => {
  window.SpeechRecognition = class {
    start() {
      window.listening = this;
      setTimeout(() => {
        const text = window.spoken;
        if (text) this.onresult({ results: [[{ transcript: text }]] });
        else this.onerror({ error: 'not-allowed' });
        this.onend();
      }, 200);
    }
    abort() {}
  };
};

async function openMap(page) {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.goto('/mindweb/');
  await expect(page.locator('[data-note-id]')).toHaveCount(5);
  return problems;
}

async function clickSceneEntity(page, selector) {
  const point = await page.locator(selector).evaluate(async (entity) => {
    // Menus move and open in the next frame, so wait for it before aiming.
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    const scene = document.querySelector('a-scene');
    const rect = scene.canvas.getBoundingClientRect();
    const position = entity.object3D
      .getWorldPosition(new AFRAME.THREE.Vector3())
      .project(scene.camera);
    return {
      x: rect.x + ((position.x + 1) * rect.width) / 2,
      y: rect.y + ((1 - position.y) * rect.height) / 2,
    };
  });
  await page.mouse.click(point.x, point.y);
}

// Use a tool of the menu in the scene, opening the menu if necessary.
async function useTool(page, action) {
  const panel = page.locator('#body-menu-panel');
  if (!(await panel.evaluate((el) => el.object3D.visible)))
    await clickSceneEntity(page, '#body-menu-toggle');
  await clickSceneEntity(page, `#body-menu-panel [data-map-action="${action}"]`);
}
// A value of the mind map component, such as its status.
const read = (page, key) =>
  page.locator('#mind-map').evaluate((el, name) => el.components['spatial-mind-map'][name], key);
const selectedTitle = async (page) => {
  const id = await read(page, 'selected');
  return (await graph(page)).notes.find((note) => note.id === id).title;
};

const selectNote = (page, id) => clickSceneEntity(page, `[data-note-id="${id}"]`);
const screenshot = (page, name) => page.screenshot({ path: `test-results/${name}.png` });
const graph = (page) =>
  page.evaluate(() => document.getElementById('mind-map').components['spatial-mind-map'].map);

test('guided workflow: open the map, create and connect notes, then review a suggestion', async ({
  page,
}) => {
  const external = [];
  page.on('request', (request) => {
    if (!/^(https:\/\/localhost:4173\/|data:|blob:)/.test(request.url()))
      external.push(request.url());
  });
  await page.goto('/');
  await page.getByRole('link', { name: /Start App/i }).click();
  // The start page always leads to the introduction, where viewers can start the demo.
  await expect(page).toHaveURL(/\/mindweb\/\?demo=1$/);
  const intro = page.getByRole('dialog', { name: 'Before you start' });
  await expect(intro.getByRole('button', { name: 'Start demo' })).toBeVisible();
  await intro.getByRole('button', { name: 'Continue without demo' }).click();
  await expect(intro).toBeHidden();
  await expect(page.locator('[data-note-id]')).toHaveCount(5);
  const links = await page.locator('#mind-map').evaluate((el) => {
    const map = el.components['spatial-mind-map'];
    return map.edges.map(({ mesh, points, from, to }) => {
      const endDepth = (id, point) => {
        const world = map.graph.object3D.localToWorld(point.clone());
        return map.cards.get(id).el.object3D.worldToLocal(world).z;
      };
      return {
        length: points[0].distanceTo(points.at(-1)),
        depths: [endDepth(from, points[0]), endDepth(to, points.at(-1))],
        visible: mesh.visible,
      };
    });
  });
  const linkLengths = links.map(({ length }) => length);
  expect(links).toHaveLength(4);
  expect(Math.min(...linkLengths)).toBeGreaterThan(0.08);
  expect(Math.max(...linkLengths)).toBeLessThan(0.4);
  for (const { depths, visible } of links) {
    expect(visible).toBe(true);
    for (const depth of depths) {
      expect(depth).toBeGreaterThan(-0.02);
      expect(depth).toBeLessThan(0);
    }
  }
  await screenshot(page, '01-open-map');
  await clickSceneEntity(page, '#body-menu-toggle');
  await expect
    .poll(() => page.locator('#body-menu-panel').evaluate((el) => el.object3D.visible))
    .toBe(true);
  await clickSceneEntity(page, '#body-menu-panel [data-map-action="new-note"]');
  await expect(page.getByRole('dialog', { name: 'New note' })).toBeVisible();
  await screenshot(page, '08-new-note');
  await page.getByRole('textbox', { name: 'New note' }).fill('Pilot users');
  await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  expect(await selectedTitle(page)).toBe('Pilot users');
  await useTool(page, 'connect');
  await expect(page.locator('#map-status')).toHaveText('Select another note to link it.');
  await selectNote(page, 4);
  await expect(page.locator('#map-status')).toHaveText('Notes connected.');
  expect((await graph(page)).links).toContainEqual([6, 4]);
  await useTool(page, 'undo');
  expect((await graph(page)).links).toHaveLength(4);
  await useTool(page, 'redo');
  expect((await graph(page)).links).toHaveLength(5);
  await useTool(page, 'toggle-body-menu');
  await screenshot(page, '02-connect-notes');

  await selectNote(page, 3);
  expect(await selectedTitle(page)).toBe('Marketing');
  expect(await read(page, 'aiEnabled')).toBe(false);
  await useTool(page, 'suggest'); // the viewer's choice also turns suggestions on
  expect(await read(page, 'aiEnabled')).toBe(true);
  await useTool(page, 'why');
  expect(await read(page, 'suggestion')).toMatchObject({
    title: 'Target audience',
    explained: true,
  });
  await screenshot(page, '03-review-suggestion');
  await useTool(page, 'skip');
  expect((await read(page, 'suggestion')).title).toBe('Core message');
  await expect(page.locator('[data-note-id]')).toHaveCount(6);
  await useTool(page, 'accept');
  expect((await graph(page)).links).toContainEqual([3, 7]);
  const previousColor = (await graph(page)).notes.at(-1).color;
  await useTool(page, 'color');
  await useTool(page, 'color-4');
  expect((await graph(page)).notes.at(-1).color).not.toBe(previousColor);
  await screenshot(page, '11-color-palette');
  await useTool(page, 'finish-color');
  await useTool(page, 'priority');
  expect((await graph(page)).notes.at(-1)).toMatchObject({ title: 'Core message', priority: true });
  await screenshot(page, '04-mark-priority');
  await useTool(page, 'undo');
  expect((await graph(page)).notes.at(-1).priority).toBeFalsy();
  await useTool(page, 'suggest');
  expect(await read(page, 'suggestion')).toBeTruthy();
  await useTool(page, 'close-idea');
  expect(await read(page, 'suggestion')).toBeFalsy();
  expect(external).toEqual([]);
});

test('the summary describes the current map and leads to ideas', async ({ page }) => {
  const problems = await openMap(page);
  const summary = () =>
    page
      .locator('#mind-map')
      .evaluate((el) => Object.fromEntries(el.components['spatial-mind-map'].summary().lines));
  expect(await summary()).toEqual({
    'At a glance': '4 main topics, 5 notes',
    'Most developed': 'No topic has notes of its own yet',
    Priority: 'Nothing marked yet',
    'Next step': 'Add ideas to Management, Marketing and 2 more',
  });

  await page.locator('#mind-map').evaluate((el) => {
    const map = el.components['spatial-mind-map'];
    map.addNote('Target audience', 3);
    map.addNote('Students in Berlin', 6); // belongs to Marketing through the note above
    map.addNote('Team', 2);
    map.addNote('Loose idea');
    map.selected = 6;
    map.act('priority');
  });
  await useTool(page, 'summary');
  expect(await read(page, 'aiEnabled')).toBe(true);
  expect(await summary()).toEqual({
    'At a glance': '4 main topics, 9 notes, 1 not connected',
    'Most developed': 'Marketing: Target audience and 1 more',
    Priority: 'Target audience',
    'Next step': 'Add ideas to Product and Finances',
  });
  await expect(page.locator('#map-status')).toHaveText('Simulated for this prototype.');
  await screenshot(page, '22-summary');
  await useTool(page, 'summary-ideas');
  expect(await selectedTitle(page)).toBe('Product');
  expect(await read(page, 'suggestion')).toBeTruthy();
  await useTool(page, 'close-idea');
  await useTool(page, 'summary');
  await useTool(page, 'close-summary');
  expect(await read(page, 'summaryOpen')).toBe(false);
  expect(problems).toEqual([]);
});

test('suggested notes branch out to the left and right, away from the root', async ({ page }) => {
  const problems = await openMap(page);
  const branches = await page.locator('#mind-map').evaluate((el) => {
    const component = el.components['spatial-mind-map'];
    for (const parent of [2, 3, 4, 5]) {
      component.addNote(`First ${parent}`, parent);
      component.addNote(`Second ${parent}`, parent);
    }
    const x = (id) => component.map.notes.find((note) => note.id === id).position[0];
    return component.map.links.slice(4).map(([from, to]) => ({ parent: x(from), child: x(to) }));
  });
  await screenshot(page, '09-branches');
  expect(branches).toHaveLength(8);
  for (const { parent, child } of branches) {
    expect(Math.sign(child)).toBe(Math.sign(parent));
    expect(Math.abs(child) - Math.abs(parent)).toBeGreaterThan(0.3);
  }
  expect(problems).toEqual([]);
});

test('a long branch keeps growing in one direction around the viewer', async ({ page }) => {
  const problems = await openMap(page);
  const turns = await page.locator('#mind-map').evaluate((el) => {
    const component = el.components['spatial-mind-map'];
    let parent = 3;
    for (let index = 0; index < 16; index++) {
      component.addNote(`Step ${index}`, parent);
      parent = component.selected;
    }
    const angles = component.map.notes
      .filter(({ id }) => id === 3 || id > 5)
      .map(({ position: [x, , z] }) => Math.atan2(x, -z));
    return angles.slice(1).map((angle, index) => Math.sin(angle - angles[index]));
  });
  expect(turns).toHaveLength(16);
  expect(Math.min(...turns)).toBeGreaterThan(0.1);
  await page.getByRole('button', { name: 'Behind' }).click();
  await screenshot(page, '10-long-branch-behind');
  expect(problems).toEqual([]);
});

test('XR input can grab, move and rotate a note, then undo the change', async ({ page }) => {
  const problems = await openMap(page);
  const original = (await graph(page)).notes.find(({ id }) => id === 3).position;
  const pose = await page.evaluate(async () => {
    const scene = document.querySelector('a-scene');
    if (!scene.hasLoaded)
      await new Promise((resolve) => scene.addEventListener('loaded', resolve, { once: true }));
    const map = document.getElementById('mind-map').components['spatial-mind-map'];
    const hand = document.getElementById('right-hand');
    const note = document.querySelector('[data-note-id="3"]');
    const initialRotation = note.object3D.quaternion.clone();
    hand.components.raycaster.intersectedEls = [note];
    hand.emit('gripdown');
    hand.object3D.position.x += 0.2;
    hand.object3D.rotateY(0.3);
    map.tick();
    hand.emit('gripup');
    return {
      note: map.map.notes.find(({ id }) => id === 3),
      angle: initialRotation.angleTo(note.object3D.quaternion),
    };
  });
  expect(pose.note.position[0]).not.toBeCloseTo(original[0]);
  expect(pose.angle).toBeCloseTo(0.3);
  await useTool(page, 'undo');
  expect((await graph(page)).notes.find(({ id }) => id === 3).position).toEqual(original);
  expect(problems).toEqual([]);
});

test('body menu starts compact, expands in the scene and stays with the viewer', async ({
  page,
}) => {
  const problems = await openMap(page);
  const badge = '#body-menu-toggle';
  const panel = '#body-menu-panel';
  const visible = (selector) => page.locator(selector).evaluate((el) => el.object3D.visible);
  await expect.poll(() => visible(badge)).toBe(true);
  await expect.poll(() => visible(panel)).toBe(false);
  await clickSceneEntity(page, badge);
  await expect.poll(() => visible(panel)).toBe(true);
  await expect.poll(() => visible(badge)).toBe(false);
  await screenshot(page, '05-body-menu-open');
  await clickSceneEntity(page, `${panel} [data-map-action="toggle-body-menu"]`);
  await expect.poll(() => visible(panel)).toBe(false);
  await expect.poll(() => visible(badge)).toBe(true);

  const movement = await page.evaluate(() => {
    const scene = document.querySelector('a-scene');
    const map = document.getElementById('mind-map').components['spatial-mind-map'];
    const hand = document.getElementById('left-hand');
    const badge = document.getElementById('body-menu-toggle');
    const panel = document.getElementById('body-menu-panel');
    const x = (el) => el.object3D.getWorldPosition(new AFRAME.THREE.Vector3()).x;
    scene.addState('vr-mode');
    const initialX = x(badge);
    hand.object3D.position.x += 0.2;
    map.tick();
    const handDelta = x(badge) - initialX;
    document.getElementById('rig').object3D.position.x += 0.3;
    map.tick();
    const rigDelta = x(badge) - initialX;
    badge.emit('click');
    return { handDelta, rigDelta, panelOpen: panel.object3D.visible };
  });
  expect(movement.handDelta).toBeCloseTo(0);
  expect(movement.rigDelta).toBeCloseTo(0.3);
  expect(movement.panelOpen).toBe(true);
  expect(problems).toEqual([]);
});

test('the 360 map stays in the room when the viewer walks and turns', async ({ page }) => {
  const problems = await openMap(page);
  const positions = () =>
    page.locator('#mind-map').evaluate((el) => {
      const map = el.components['spatial-mind-map'];
      const vector = new AFRAME.THREE.Vector3();
      return [...map.cards.values()].map(({ el }) =>
        el.object3D.getWorldPosition(vector).toArray(),
      );
    });
  const initial = await positions();
  expect(initial.every(([, , z]) => z < -2)).toBe(true);
  expect(initial.every(([x, , z]) => Math.hypot(x, z) > 2)).toBe(true);

  await selectNote(page, 5);
  expect(await selectedTitle(page)).toBe('Finances');
  await page.locator('#rig').evaluate((rig) => rig.object3D.position.set(0.4, 0.2, 0.25));
  await page.getByRole('button', { name: 'Front' }).click();
  expect(await positions()).toEqual(initial);

  await page.getByRole('button', { name: 'Behind' }).click();
  await useTool(page, 'new-note');
  await page.getByRole('textbox', { name: 'New note' }).fill('Idea behind me');
  await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  const added = (await graph(page)).notes.at(-1);
  expect(added.title).toBe('Idea behind me');
  expect(added.position[2]).toBeGreaterThan(1.8);
  await screenshot(page, '06-map-behind');
  await useTool(page, 'connect');
  await page.getByRole('button', { name: 'Front' }).click();
  await selectNote(page, 1);
  await expect(page.locator('#map-status')).toHaveText('Notes connected.');
  const wrapped = await page.locator('#mind-map').evaluate((el) => {
    const map = el.components['spatial-mind-map'];
    const { mesh, points } = map.edges.at(-1);
    return {
      visible: mesh.visible,
      minRadius: Math.min(...points.map(({ x, z }) => Math.hypot(x, z))),
    };
  });
  expect(wrapped.visible).toBe(true);
  expect(wrapped.minRadius).toBeGreaterThan(1.8);
  expect(problems).toEqual([]);
});

test('Follow me moves the map horizontally without turning and can pin it again', async ({
  page,
}) => {
  const problems = await openMap(page);
  const offset = () => page.locator('#map-graph').evaluate((el) => el.object3D.position.toArray());
  const moveViewer = (x, y, z) =>
    page.locator('#rig').evaluate(
      (rig, position) => {
        rig.object3D.position.fromArray(position);
        document.getElementById('mind-map').components['spatial-mind-map'].tick();
      },
      [x, y, z],
    );
  const switchInScene = '#body-menu-panel [data-map-action="follow"]';
  const pose = () =>
    page.locator('#map-graph').evaluate((el) => ({
      offset: el.object3D.position.toArray(),
      rotation: el.object3D.quaternion.toArray(),
    }));
  const initial = await pose();

  await moveViewer(0.35, 0.2, -0.5);
  expect(await offset()).toEqual(initial.offset);
  await clickSceneEntity(page, '#body-menu-toggle');
  await clickSceneEntity(page, switchInScene);
  await expect.poll(offset).toEqual([0.35, 0, -0.5]);
  await moveViewer(0.7, 0.45, -0.85);
  await expect.poll(offset).toEqual([0.7, 0, -0.85]);
  await page.getByRole('button', { name: 'Behind' }).click();
  expect(await pose()).toEqual({ offset: [0.7, 0, -0.85], rotation: initial.rotation });

  expect(await read(page, 'followViewer')).toBe(true);
  // Walking still works right after clicking a button.
  const rigPosition = () => page.locator('#rig').evaluate((el) => el.object3D.position.toArray());
  const beforeWalk = await rigPosition();
  await page.keyboard.press('KeyW', { delay: 300 });
  expect(await rigPosition()).not.toEqual(beforeWalk);
  await useTool(page, 'follow');
  expect(await read(page, 'followViewer')).toBe(false);
  const pinned = await pose();
  await moveViewer(-0.2, 0.15, 0.4);
  expect(await pose()).toEqual(pinned);
  expect(problems).toEqual([]);
});

test('after turning around, W walks forward and Follow me brings the map into view', async ({
  page,
}) => {
  const problems = await openMap(page);
  await page.getByRole('button', { name: 'Behind' }).click();
  const rigZ = () => page.locator('#rig').evaluate((el) => el.object3D.position.z);
  // Hold the key until the viewer has moved, because the frame rate of test machines varies.
  const walkTo = async (z) => {
    await page.keyboard.down('KeyW');
    await expect.poll(rigZ).toBeGreaterThan(z);
    await page.keyboard.up('KeyW');
  };
  await walkTo(0.1);

  await useTool(page, 'follow');
  const root = () =>
    page.locator('[data-note-id="1"]').evaluate((el) => {
      const { Vector3, MathUtils } = AFRAME.THREE;
      const { camera } = document.querySelector('a-scene');
      const offset = el.object3D
        .getWorldPosition(new Vector3())
        .sub(camera.getWorldPosition(new Vector3()));
      return {
        distance: offset.length(),
        angle: MathUtils.radToDeg(offset.angleTo(camera.getWorldDirection(new Vector3()))),
      };
    });
  await expect.poll(async () => (await root()).angle).toBeLessThan(12);
  const before = await root();
  const start = await rigZ();
  await walkTo(start + 0.1);
  await expect.poll(async () => (await root()).distance).toBeCloseTo(before.distance);
  expect(problems).toEqual([]);
});

test('the mouse drags notes without a connection, the others stay in place', async ({ page }) => {
  const problems = await openMap(page);
  await clickSceneEntity(page, '#body-menu-toggle');
  await clickSceneEntity(page, '#body-menu-panel [data-map-action="new-note"]');
  await page.getByRole('textbox', { name: 'New note' }).fill('Loose idea');
  await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  await expect(page.locator('[data-note-id="6"]')).toBeAttached();

  const onScreen = (id) =>
    page.locator(`[data-note-id="${id}"]`).evaluate((el) => {
      const { canvas, camera } = document.querySelector('a-scene');
      const rect = canvas.getBoundingClientRect();
      const { x, y } = el.object3D.getWorldPosition(new AFRAME.THREE.Vector3()).project(camera);
      return {
        x: rect.x + ((x + 1) * rect.width) / 2,
        y: rect.y + ((1 - y) * rect.height) / 2,
      };
    });
  const yaw = () =>
    page.locator('#head').evaluate((el) => el.components['look-controls'].yawObject.rotation.y);
  const drag = async (id, x, y) => {
    const start = await onScreen(id);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + x, start.y + y, { steps: 6 });
    await page.mouse.up();
    return start;
  };

  const before = await graph(page);
  const heading = await yaw();
  const start = await drag(6, 60, -80);
  const end = await onScreen(6);
  expect(end.x - start.x).toBeCloseTo(60, 0);
  expect(end.y - start.y).toBeCloseTo(-80, 0);
  expect(await yaw()).toBe(heading);
  await screenshot(page, '18-drag-note');
  const after = await graph(page);
  expect(after.notes.slice(0, 5)).toEqual(before.notes.slice(0, 5));
  expect(after.notes[5].position).not.toEqual(before.notes[5].position);

  // Undo puts it back. Dragging a connected note still turns the view.
  await useTool(page, 'undo');
  expect(await graph(page)).toEqual(before);
  await drag(3, -60, 0);
  expect(await graph(page)).toEqual(before);
  expect(await yaw()).not.toBe(heading);
  expect(problems).toEqual([]);
});

test('existing notes can be edited from the menu, by double click and in a headset', async ({
  page,
}) => {
  const problems = await openMap(page);
  const original = await graph(page);
  const title = async (id) => (await graph(page)).notes.find((note) => note.id === id).title;
  const input = page.getByRole('textbox', { name: 'Edit note' });

  await selectNote(page, 3);
  await useTool(page, 'edit');
  await expect(input).toHaveValue('Marketing');
  await screenshot(page, '20-edit-note');
  await input.fill('Campus marketing');
  await page.getByRole('button', { name: 'Save' }).click();
  expect(await title(3)).toBe('Campus marketing');
  expect((await graph(page)).links).toEqual(original.links);
  await useTool(page, 'undo');
  expect(await graph(page)).toEqual(original);
  await useTool(page, 'toggle-body-menu');

  // A double click works as well, also on the note in the center. Cancel changes nothing.
  const center = await page.locator('[data-note-id="1"]').evaluate((el) => {
    const { canvas, camera } = document.querySelector('a-scene');
    const rect = canvas.getBoundingClientRect();
    const { x, y } = el.object3D.getWorldPosition(new AFRAME.THREE.Vector3()).project(camera);
    return [rect.x + ((x + 1) * rect.width) / 2, rect.y + ((1 - y) * rect.height) / 2];
  });
  await page.mouse.dblclick(...center);
  await expect(input).toHaveValue('Startup');
  await input.fill('Something else');
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await title(1)).toBe('Startup');
  await useTool(page, 'new-note');
  await expect(page.getByRole('textbox', { name: 'New note' })).toHaveValue('');
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Simulated headset: the keyboard starts with the current text.
  await selectNote(page, 5);
  await page.evaluate(() => {
    const scene = document.querySelector('a-scene');
    scene.xrSession = { isSystemKeyboardSupported: true, addEventListener() {} };
    scene.addState('vr-mode');
    document.getElementById('mind-map').components['spatial-mind-map'].act('edit');
  });
  await page.keyboard.press('End');
  await page.keyboard.type(' plan');
  await page.evaluate(() => document.activeElement.blur()); // closing the keyboard
  expect(await title(5)).toBe('Finances plan');
  expect((await graph(page)).notes).toHaveLength(5);
  expect(problems).toEqual([]);
});

test('notes can be deleted and brought back, except for the one in the center', async ({
  page,
}) => {
  const problems = await openMap(page);
  const original = await graph(page);
  const ids = async () => (await graph(page)).notes.map(({ id }) => id);
  const addNote = async (title) => {
    await useTool(page, 'new-note');
    await page.getByRole('textbox', { name: 'New note' }).fill(title);
    await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  };

  await useTool(page, 'delete'); // the center is selected at the start
  expect(await graph(page)).toEqual(original);
  await useTool(page, 'toggle-body-menu');

  await selectNote(page, 3);
  await useTool(page, 'delete');
  expect(await ids()).toEqual([1, 2, 4, 5]);
  expect((await graph(page)).links.flat()).not.toContain(3);
  await expect(page.locator('[data-note-id]')).toHaveCount(4);
  await expect(page.locator('#map-status')).toHaveText('Note deleted. Undo brings it back.');
  await screenshot(page, '21-delete-note');
  await addNote('After deleting');
  expect((await graph(page)).notes.at(-1).color).toBeTruthy();
  await useTool(page, 'undo');
  await useTool(page, 'undo');
  expect(await graph(page)).toEqual(original);

  // A note attached to a deleted one stays on the map.
  await addNote('Attached');
  const attached = (await ids()).at(-1);
  await useTool(page, 'connect');
  await selectNote(page, 5);
  await useTool(page, 'toggle-body-menu');
  await useTool(page, 'toggle-body-menu');
  await selectNote(page, 5);
  await useTool(page, 'delete');
  expect(await ids()).toEqual([1, 2, 3, 4, attached]);
  expect(problems).toEqual([]);
});

test('Adjust moves the whole map without changing its notes or connections', async ({ page }) => {
  const problems = await openMap(page);
  const original = await graph(page);
  const menu = '#body-menu-panel';
  const control = (action) => `${menu} [data-map-action="${action}"]`;
  const click = (action) => clickSceneEntity(page, control(action));
  const pose = () =>
    page.locator('#map-graph').evaluate((el) => ({
      position: el.object3D.position.toArray(),
      scale: el.object3D.scale.toArray(),
      turn: el.object3D.rotation.y,
    }));
  const adjustVisible = () =>
    page.locator(control('map-larger')).evaluate((el) => el.object3D.visible);

  await clickSceneEntity(page, '#body-menu-toggle');
  await click('adjust-map');
  await expect.poll(adjustVisible).toBe(true);
  await click('map-larger');
  await click('map-higher');
  await click('map-turn-left');
  expect(await pose()).toEqual({
    position: [0, 0.15, 0],
    scale: [1.1, 1.1, 1.1],
    turn: Math.PI / 12,
  });
  await screenshot(page, '07-adjust-map');

  await page.locator('#rig').evaluate((el) => el.object3D.position.set(0.6, 0.3, -0.4));
  await click('map-center');
  expect((await pose()).position).toEqual([0.6, 0.15, -0.4]);
  await click('finish-adjustment');
  await expect.poll(adjustVisible).toBe(false);
  expect(await graph(page)).toEqual(original);
  expect(problems).toEqual([]);
});

test('skipping walks through every idea once, then starts over', async ({ page }) => {
  const problems = await openMap(page);
  const seen = await page.locator('#mind-map').evaluate((el) => {
    const map = el.components['spatial-mind-map'];
    map.setAiEnabled(true);
    const walk = (id) => {
      map.select(id);
      map.act('suggest');
      const titles = [];
      while (map.suggestion && titles.length < 200) {
        titles.push(map.suggestion.title);
        map.act('skip');
      }
      return titles;
    };
    const byNote = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, walk(id)]));
    return { byNote, again: walk(3)[0] };
  });
  for (const titles of Object.values(seen.byNote)) {
    expect(titles.length).toBeGreaterThanOrEqual(50);
    expect(new Set(titles).size).toBe(titles.length);
    expect(Math.max(...titles.map((title) => title.length))).toBeLessThanOrEqual(32);
  }
  expect(seen.byNote[2][0]).toBe('Team responsibilities');
  expect(seen.byNote[5][0]).toBe('Monthly costs');
  expect(seen.again).toBe(seen.byNote[3][0]);
  expect(problems).toEqual([]);
});

test('the menu in the scene offers every color directly', async ({ page }) => {
  const problems = await openMap(page);
  const menu = '#body-menu-panel';
  const click = (action) => clickSceneEntity(page, `${menu} [data-map-action="${action}"]`);
  const visible = (action) =>
    page.locator(`${menu} [data-map-action="${action}"]`).evaluate((el) => el.object3D.visible);
  const colorOf = async (id) => (await graph(page)).notes.find((note) => note.id === id).color;
  await selectNote(page, 3);
  const original = await colorOf(3);
  await clickSceneEntity(page, '#body-menu-toggle');
  await click('color');
  await expect.poll(() => visible('color-7')).toBe(true);
  expect(await visible('connect')).toBe(false);
  await click('color-7');
  expect(await colorOf(3)).toBe('#f9cbc5');
  await screenshot(page, '12-color-menu');
  await click('finish-color');
  await expect.poll(() => visible('connect')).toBe(true);
  await click('undo');
  expect(await colorOf(3)).toBe(original);
  expect(problems).toEqual([]);
});

test('gaze mode replaces controller input', async ({ page }) => {
  await page.goto('/mindweb/?input=gaze');
  await expect(page.locator('[gaze-cursor]')).toHaveCount(1);
  await expect(page.locator('[laser-controls]')).toHaveCount(0);
});

test('first visit explains AI, microphone and data, then leads through the demo', async ({
  page,
}) => {
  const problems = await openMap(page);
  const intro = page.getByRole('dialog', { name: 'Before you start' });
  await expect(intro).toBeVisible();
  for (const heading of ['AI suggestions', 'Microphone', 'Your data'])
    await expect(intro.getByRole('heading', { name: heading })).toBeVisible();
  const ai = intro.getByRole('checkbox', { name: 'Show AI suggestions' });
  await expect(ai).not.toBeChecked();
  await expect(intro.getByRole('checkbox', { name: 'Allow voice input' })).not.toBeChecked();
  await screenshot(page, '13-intro');
  await ai.check();
  await intro.getByRole('button', { name: 'Start demo' }).click();

  const demo = page.locator('#demo');
  const step = (title) => expect(demo.locator('h2')).toHaveText(title);
  await step('Look around');
  // The demo describes the headset's controls, so the hint about keys is hidden meanwhile.
  await expect(page.locator('.controls-hint')).toBeHidden();
  await page.mouse.move(700, 700);
  await page.mouse.down();
  await page.mouse.move(400, 700, { steps: 8 });
  await page.mouse.up();
  await step('Walk');
  await page.keyboard.press('KeyW', { delay: 500 });
  await step('Select a note');
  await screenshot(page, '14-demo');
  await selectNote(page, 3);
  await step('Open the menu');
  await clickSceneEntity(page, '#body-menu-toggle');
  await step('Add your own note');
  await clickSceneEntity(page, '#body-menu-panel [data-map-action="new-note"]');
  await page.getByRole('textbox', { name: 'New note' }).fill('My idea');
  await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  await step('Connect it');
  await clickSceneEntity(page, '#body-menu-toggle');
  await clickSceneEntity(page, '#body-menu-panel [data-map-action="connect"]');
  await selectNote(page, 3);
  await step('You are ready');
  await demo.getByRole('button', { name: 'Finish' }).click();
  await expect(demo).toBeHidden();
  await expect(page.locator('.controls-hint')).toBeVisible();

  // The choices are remembered, the introduction does not come back by itself.
  await page.reload();
  await expect(page.locator('[data-note-id]')).toHaveCount(5);
  expect(await read(page, 'aiEnabled')).toBe(true);
  await expect(intro).toBeHidden();
  await page.getByRole('button', { name: 'Demo & privacy' }).click();
  await expect(ai).toBeChecked();
  expect(problems).toEqual([]);
});

test('voice input needs consent, then fills in the note', async ({ page }) => {
  await page.addInitScript(fakeSpeech);
  const problems = await openMap(page);
  const speak = async () => {
    await clickSceneEntity(page, '#body-menu-toggle');
    await clickSceneEntity(page, '#body-menu-panel [data-map-action="speak"]');
  };
  await speak();
  const intro = page.getByRole('dialog', { name: 'Before you start' });
  await expect(intro).toBeVisible();
  expect(await page.evaluate(() => window.listening)).toBeUndefined();
  await intro.getByRole('checkbox', { name: 'Allow voice input' }).check();
  await intro.getByRole('button', { name: 'Continue without demo' }).click();

  await page.evaluate(() => (window.spoken = 'ask ten students about their study habits'));
  await speak();
  const input = page.getByRole('textbox', { name: 'New note' });
  await expect(input).toHaveValue('Ask ten students about their…');
  await expect(page.locator('#speech-status')).toHaveText('Shortened to fit on the note.');
  await screenshot(page, '15-voice-input');
  await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  expect((await graph(page)).notes.at(-1).title).toBe('Ask ten students about their…');

  // Blocked by the browser: the viewer is told what to do.
  await page.evaluate(() => (window.spoken = ''));
  await speak();
  await expect(page.locator('#speech-status')).toContainText('blocked the microphone');
  await page.getByRole('button', { name: 'Cancel' }).click();

  // In a headset the note is added directly.
  await page.evaluate(() => {
    window.spoken = 'voice in VR';
    document.querySelector('a-scene').addState('vr-mode');
    document.getElementById('mind-map').components['spatial-mind-map'].act('speak');
  });
  await expect.poll(async () => (await graph(page)).notes.at(-1).title).toBe('Voice in VR');
  expect(problems).toEqual([]);
});

test('the first version of the group still works', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('/');
  await page.getByRole('link', { name: 'our first version' }).click();
  await expect(page).toHaveURL(/\/first-version\/$/);
  const hint = page.locator('#tutorial-hint');
  const step = () => hint.evaluate((el) => el.getAttribute('hint-card').text);
  await expect.poll(step).toBe('Add notes');
  await page
    .locator('#tutorial .interactive')
    .first()
    .evaluate((el) => el.emit('click'));
  await expect.poll(() => hint.evaluate((el) => el.object3D.visible)).toBe(true);
  await page.locator('#tutorial-next').evaluate((el) => el.emit('tutorial-next'));
  await expect.poll(step).toBe('Connect the notes');
  expect(problems).toEqual([]);
});

test('a headset starts in AR where it can, otherwise in VR', async () => {
  const start = async (supportsAR, enterAR) => {
    const calls = [];
    const scene = {
      enterAR: async () => {
        calls.push('AR');
        await enterAR?.();
      },
      enterVR: async () => calls.push('VR'),
    };
    await enterHeadset(scene, supportsAR);
    return calls;
  };
  expect(await start(true)).toEqual(['AR']);
  expect(await start(false)).toEqual(['VR']);
  expect(await start(true, () => Promise.reject(new Error('refused')))).toEqual(['AR', 'VR']);
});

test('the AR and VR buttons start their mode or explain what is missing', async ({ page }) => {
  // A device that supports VR but not AR.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'xr', {
      value: {
        isSessionSupported: async (mode) => mode === 'immersive-vr',
        addEventListener() {},
      },
    });
  });
  await openMap(page);
  await page.evaluate(() => {
    const scene = document.querySelector('a-scene');
    window.started = [];
    scene.enterAR = async () => window.started.push('AR');
    scene.enterVR = async () => window.started.push('VR');
  });
  await expect(page.locator('.xr-modes')).toBeHidden(); // the header stays free
  await expect(page.locator('.a-enter-vr')).toBeHidden();
  await page
    .locator('#mind-map')
    .evaluate((el) => el.components['spatial-mind-map'].act('toggle-body-menu'));
  const menuButton = (action) => page.locator(`[data-map-action="${action}"]`);
  await expect(menuButton('switch-xr')).not.toHaveClass(/interactive/);
  await menuButton('enter-ar').evaluate((el) => el.emit('click'));
  await expect(page.locator('#map-status')).toHaveText('AR needs a headset, such as Quest 3.');
  await screenshot(page, '19-ar-vr-buttons');
  await menuButton('enter-vr').evaluate((el) => el.emit('click'));
  expect(await page.evaluate(() => window.started)).toEqual(['VR']);
});

// AI-generated with Codex. Simulate both activation outcomes when switching immersive modes.
test('the headset menu switches between AR and VR without losing notes', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'xr', {
      value: { isSessionSupported: async () => true, addEventListener() {} },
    });
    Object.defineProperty(navigator, 'userActivation', { value: { isActive: false } });
    document.hasFocus = () => false; // Quest can report this while returning from XR.
  });
  await openMap(page);
  await page.evaluate(() => {
    const scene = document.querySelector('a-scene');
    const map = document.querySelector('#mind-map').components['spatial-mind-map'];
    window.modeChanges = [];
    const start = (mode) => {
      window.modeChanges.push(`start ${mode}`);
      scene.xrSession = {
        async end() {
          window.modeChanges.push(`end ${mode}`);
          scene.xrSession = undefined;
          scene.removeState(`${mode}-mode`);
          scene.emit('exit-vr');
        },
      };
      scene.addState(`${mode}-mode`);
      scene.emit('enter-vr');
    };
    scene.enterAR = async () => start('ar');
    scene.enterVR = async () => start('vr');
    map.addNote('Keep this note');
    map.act('toggle-body-menu');
    start('vr');
  });

  const switchMode = page.locator('[data-map-action="switch-xr"]');
  const clickSwitch = () => switchMode.evaluate((el) => el.emit('click'));
  const message = page.locator('#xr-message');
  const changes = () => page.evaluate(() => window.modeChanges);
  const before = await graph(page);

  await expect(switchMode).toHaveClass(/interactive/);
  await clickSwitch();
  await expect(message).toHaveText('Select AR to finish switching.');
  await expect(page.getByRole('button', { name: 'AR', exact: true })).toBeFocused();
  expect(await changes()).toEqual(['start vr', 'end vr']);
  await page.getByRole('button', { name: 'AR', exact: true }).click();
  expect(await changes()).toEqual(['start vr', 'end vr', 'start ar']);
  await expect(page.locator('.xr-modes')).toBeHidden();

  await page.evaluate(() => (navigator.userActivation.isActive = true));
  await clickSwitch();
  await expect.poll(changes).toEqual(['start vr', 'end vr', 'start ar', 'end ar', 'start vr']);
  await expect(message).toBeHidden();
  expect(await graph(page)).toEqual(before);
});

test('in AR the floor and the skyline disappear and the introduction shows up in the room', async ({
  page,
}) => {
  const problems = await openMap(page);
  const floorVisible = () =>
    page.locator('[hide-on-enter-ar]').evaluateAll((all) => all.map((el) => el.object3D.visible));
  expect(await floorVisible()).toEqual([true, true]);
  // Simulated session, as in the next test.
  await page.evaluate(() => {
    const scene = document.querySelector('a-scene');
    scene.addState('ar-mode');
    scene.emit('enter-vr');
    document.getElementById('mind-map').components['spatial-mind-map'].act('open-intro');
  });
  expect(await floorVisible()).toEqual([false, false]);
  await expect
    .poll(() =>
      page.locator('#guide').evaluate((el) => el.components['guide-panel'].content?.progress),
    )
    .toBe('Before you start · 1 of 3');
  await expect(page.getByRole('dialog', { name: 'Before you start' })).toBeHidden();
  expect(problems).toEqual([]);
});

test('in a headset the introduction, demo and keyboard work inside the scene', async ({ page }) => {
  const problems = await openMap(page);
  const button = (name) => page.locator(`#guide [data-guide="${name}"]`);
  const press = (locator) => locator.evaluate((el) => el.emit('click'));
  const menu = (action) => page.locator(`#body-menu-panel [data-map-action="${action}"]`);
  const component = (run, value) =>
    page
      .locator('#mind-map')
      .evaluate(
        (el, [source, argument]) =>
          new Function('map', 'value', source)(el.components['spatial-mind-map'], argument),
        [run, value],
      );
  const progress = () =>
    page.locator('#guide').evaluate((el) => el.components['guide-panel'].content?.progress);

  // Simulated session: no real headset, but the state and keyboard support of one.
  await page.evaluate(() => {
    const scene = document.querySelector('a-scene');
    // AI-generated with Codex to exercise Quest keyboard dismissal without blur.
    scene.xrSession = Object.assign(new EventTarget(), {
      isSystemKeyboardSupported: true,
      visibilityState: 'visible',
    });
    scene.addState('vr-mode');
  });
  await component("map.act('open-intro')");
  expect(await progress()).toBe('Before you start · 1 of 3');
  await screenshot(page, '16-headset-intro');
  await press(button('Turn on'));
  await press(button('Allow'));
  await press(button('Start demo'));
  expect(await progress()).toBe('Demo · 1 of 8');
  await screenshot(page, '17-headset-demo');
  await expect(page.locator('#demo')).toBeHidden();

  // Turning the head finishes the first step, the others are skipped up to the new note.
  await page.locator('#head').evaluate((el) => {
    el.components['look-controls'].yawObject.rotation.y = 1;
  });
  await expect.poll(progress).toBe('Demo · 2 of 8');
  for (let step = 2; step < 6; step++) await press(button('Next'));
  expect(await progress()).toBe('Demo · 6 of 8');

  await component("map.act('toggle-body-menu')");
  await press(menu('new-note'));
  await page.keyboard.type('campus survey');
  // AI-generated with Codex. Finish on XR visibility changes and ignore a later blur.
  await page.evaluate(() => {
    const field = document.activeElement;
    const { xrSession } = document.querySelector('a-scene');
    for (const state of ['visible-blurred', 'visible']) {
      xrSession.visibilityState = state;
      xrSession.dispatchEvent(new Event('visibilitychange'));
    }
    field.dispatchEvent(new Event('blur'));
  });
  expect((await graph(page)).notes).toHaveLength(6);
  expect((await graph(page)).notes.at(-1).title).toBe('Campus survey');
  await expect.poll(progress).toBe('Demo · 7 of 8');

  // Without speech recognition, Speak opens the keyboard, which can take dictation.
  await page.evaluate(() => {
    document.getElementById('mind-map').components['spatial-mind-map'].speechFailed = true;
  });
  await press(menu('speak'));
  await page.keyboard.type('spoken idea');
  await page.evaluate(() => document.activeElement.blur());
  await expect.poll(async () => (await graph(page)).notes.length).toBe(7);

  // Closing an empty keyboard adds nothing.
  await press(menu('new-note'));
  await page.evaluate(() => document.activeElement.blur());
  expect((await graph(page)).notes).toHaveLength(7);
  await press(button('End demo'));
  expect(await progress()).toBeUndefined();
  expect(problems).toEqual([]);
});

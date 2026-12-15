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
  const point = await page.locator(selector).evaluate((entity) => {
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
  await expect(page).toHaveURL(/\/mindweb\/$/);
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
  await expect(page.locator('#desktop-tools-toggle')).toHaveAttribute('aria-expanded', 'false');
  await screenshot(page, '08-new-note');
  await page.getByRole('textbox', { name: 'New note' }).fill('Pilot users');
  await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Desktop tools' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  await page.getByRole('button', { name: 'Desktop tools' }).click();
  const enableAI = page.getByRole('checkbox', { name: 'Enable AI suggestions' });
  const suggestionButton = page.getByRole('button', { name: 'Suggest an idea' });
  await expect(enableAI).not.toBeChecked();
  await expect(suggestionButton).toBeHidden();

  await expect(page.locator('#selected-note')).toHaveText('Pilot users');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Select another note to link it.');
  await selectNote(page, 4);
  await expect(page.getByRole('status')).toHaveText('Notes connected.');
  expect((await graph(page)).links).toContainEqual([6, 4]);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await graph(page)).links).toHaveLength(4);
  await page.getByRole('button', { name: 'Redo' }).click();
  expect((await graph(page)).links).toHaveLength(5);
  await screenshot(page, '02-connect-notes');

  await selectNote(page, 3);
  await expect(page.locator('#selected-note')).toHaveText('Marketing');
  await enableAI.check();
  await suggestionButton.click();
  await page.getByRole('button', { name: 'Why?' }).click();
  await expect(page.locator('#suggestion-title')).toHaveText('Target audience');
  await expect(page.locator('#suggestion-why')).toBeVisible();
  await screenshot(page, '03-review-suggestion');
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.locator('#suggestion-title')).toHaveText('Core message');
  await expect(page.locator('[data-note-id]')).toHaveCount(6);
  await page.locator('#suggestion-result').getByRole('button', { name: 'Add' }).click();
  expect((await graph(page)).links).toContainEqual([3, 7]);
  const previousColor = (await graph(page)).notes.at(-1).color;
  await page.getByRole('button', { name: 'Change color' }).click();
  const turquoise = page.getByRole('button', { name: 'Turquoise' });
  await turquoise.click();
  await expect(turquoise).toHaveAttribute('aria-pressed', 'true');
  expect((await graph(page)).notes.at(-1).color).not.toBe(previousColor);
  await screenshot(page, '11-color-palette');
  await page.getByRole('button', { name: 'Change color' }).click();
  await expect(turquoise).toBeHidden();
  const priority = page.getByRole('button', { name: 'Priority' });
  await priority.click();
  await expect(priority).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#selected-note')).toHaveText('★ Core message');
  await screenshot(page, '04-mark-priority');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(priority).toHaveAttribute('aria-pressed', 'false');
  await suggestionButton.click();
  await enableAI.uncheck();
  await expect(page.locator('#suggestion-result')).toBeHidden();
  await expect(suggestionButton).toBeHidden();
  expect(external).toEqual([]);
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
  await page.getByRole('button', { name: 'Desktop tools' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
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
  await expect(page.getByRole('button', { name: 'Desktop tools' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect.poll(() => visible(badge)).toBe(true);
  await expect.poll(() => visible(panel)).toBe(false);
  await clickSceneEntity(page, badge);
  await expect.poll(() => visible(panel)).toBe(true);
  await expect.poll(() => visible(badge)).toBe(false);
  await expect(page.getByRole('button', { name: 'Desktop tools' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await screenshot(page, '05-body-menu-open');
  await clickSceneEntity(page, `${panel} [data-map-action="toggle-body-menu"]`);
  await expect.poll(() => visible(panel)).toBe(false);
  await expect.poll(() => visible(badge)).toBe(true);
  await page.getByRole('button', { name: 'Desktop tools' }).click();
  await expect.poll(() => visible(badge)).toBe(false);
  await expect.poll(() => visible(panel)).toBe(false);
  await page.getByRole('button', { name: 'Desktop tools' }).click();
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
  await page.getByRole('button', { name: 'Desktop tools' }).click();
  await expect(page.locator('#selected-note')).toHaveText('Finances');
  await page.locator('#rig').evaluate((rig) => rig.object3D.position.set(0.4, 0.2, 0.25));
  await page.getByRole('button', { name: 'Front' }).click();
  expect(await positions()).toEqual(initial);

  await page.getByRole('button', { name: 'Behind' }).click();
  await page.getByRole('button', { name: 'New note', exact: true }).click();
  await page.getByRole('textbox', { name: 'New note' }).fill('Idea behind me');
  await page.locator('#note-form').getByRole('button', { name: 'Add' }).click();
  const added = (await graph(page)).notes.at(-1);
  expect(added.title).toBe('Idea behind me');
  expect(added.position[2]).toBeGreaterThan(1.8);
  await screenshot(page, '06-map-behind');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByRole('button', { name: 'Front' }).click();
  await selectNote(page, 1);
  await expect(page.getByRole('status')).toHaveText('Notes connected.');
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

  await page.getByRole('button', { name: 'Desktop tools' }).click();
  const switchInSidebar = page.getByRole('button', { name: 'Follow me' });
  await expect(switchInSidebar).toHaveAttribute('aria-pressed', 'true');
  // Walking still works right after clicking a button.
  const rigPosition = () => page.locator('#rig').evaluate((el) => el.object3D.position.toArray());
  const beforeWalk = await rigPosition();
  await page.keyboard.press('KeyW', { delay: 300 });
  expect(await rigPosition()).not.toEqual(beforeWalk);
  await switchInSidebar.click();
  await expect(switchInSidebar).toHaveAttribute('aria-pressed', 'false');
  const pinned = await pose();
  await moveViewer(-0.2, 0.15, 0.4);
  expect(await pose()).toEqual(pinned);
  expect(problems).toEqual([]);
});

test('after turning around, W walks forward and Follow me brings the map into view', async ({
  page,
}) => {
  const problems = await openMap(page);
  await page.getByRole('button', { name: 'Desktop tools' }).click();
  await page.getByRole('button', { name: 'Behind' }).click();
  const rigZ = () => page.locator('#rig').evaluate((el) => el.object3D.position.z);
  // Hold the key until the viewer has moved, because the frame rate of test machines varies.
  const walkTo = async (z) => {
    await page.keyboard.down('KeyW');
    await expect.poll(rigZ).toBeGreaterThan(z);
    await page.keyboard.up('KeyW');
  };
  await walkTo(0.1);

  await page.getByRole('button', { name: 'Follow me' }).click();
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
  await step('Move a note'); // needs a controller
  await demo.getByRole('button', { name: 'Next' }).click();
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
  await page.getByRole('button', { name: 'Desktop tools' }).click();
  await expect(page.getByRole('checkbox', { name: 'Enable AI suggestions' })).toBeChecked();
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

test('in AR the floor disappears and the introduction shows up in the room', async ({ page }) => {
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
    scene.xrSession = { isSystemKeyboardSupported: true, addEventListener() {} };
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
  await page.evaluate(() => document.activeElement.blur()); // closing the keyboard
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

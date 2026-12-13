import { test, expect } from '@playwright/test';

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
    const { Vector3 } = AFRAME.THREE;
    return map.edges.map(({ mesh, arc, from, to }) => {
      const axis = new Vector3(0, 1, 0).applyQuaternion(mesh.quaternion);
      const endDepth = (id, sign) => {
        const point = mesh.position.clone().addScaledVector(axis, (sign * mesh.scale.y) / 2);
        const world = map.graph.object3D.localToWorld(point);
        return map.cards.get(id).el.object3D.worldToLocal(world).z;
      };
      return {
        wrapped: arc.visible,
        length: mesh.scale.y,
        depths: [endDepth(from, -1), endDepth(to, 1)],
        visible: mesh.visible,
      };
    });
  });
  const linkLengths = links.map(({ length }) => length);
  expect(links).toHaveLength(4);
  expect(Math.min(...linkLengths)).toBeGreaterThan(0.08);
  expect(Math.max(...linkLengths)).toBeLessThan(0.2);
  for (const { depths, visible, wrapped } of links) {
    expect(visible).toBe(true);
    expect(wrapped).toBe(false);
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
  const enableAI = page.getByRole('checkbox', { name: 'Enable demo suggestions' });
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
  await expect(page.locator('[data-note-id]')).toHaveCount(6);
  await suggestionButton.click();
  await page.locator('#suggestion-result').getByRole('button', { name: 'Add' }).click();
  expect((await graph(page)).links).toContainEqual([3, 7]);
  const previousColor = (await graph(page)).notes.at(-1).color;
  await page.getByRole('button', { name: 'Change color' }).click();
  expect((await graph(page)).notes.at(-1).color).not.toBe(previousColor);
  const priority = page.getByRole('button', { name: 'Priority' });
  await priority.click();
  await expect(priority).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#selected-note')).toHaveText('★ Target audience');
  await screenshot(page, '04-mark-priority');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(priority).toHaveAttribute('aria-pressed', 'false');
  await suggestionButton.click();
  await enableAI.uncheck();
  await expect(page.locator('#suggestion-result')).toBeHidden();
  await expect(suggestionButton).toBeHidden();
  expect(external).toEqual([]);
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
    const { arc } = map.edges.at(-1);
    const points = arc.geometry.attributes.position;
    const minRadius = Math.min(
      ...Array.from({ length: points.count }, (_, index) =>
        Math.hypot(points.getX(index), points.getZ(index)),
      ),
    );
    return { visible: arc.visible, minRadius };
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
  await switchInSidebar.click();
  await expect(switchInSidebar).toHaveAttribute('aria-pressed', 'false');
  await moveViewer(-0.2, 0.15, 0.4);
  expect(await pose()).toEqual({ offset: [0.7, 0, -0.85], rotation: initial.rotation });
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

test('gaze mode replaces controller input', async ({ page }) => {
  await page.goto('/mindweb/?input=gaze');
  await expect(page.locator('[gaze-cursor]')).toHaveCount(1);
  await expect(page.locator('[laser-controls]')).toHaveCount(0);
});

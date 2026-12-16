// The start of the app: what viewers should know about AI ideas, voice input and their data,
// followed by a short demo in which they try the most important actions themselves.
// On a screen this uses the page, in a headset the guide-panel inside the scene.
import { enterHeadset, inHeadset } from './utils/headset.js';
import { settings, saveSettings } from './utils/settings.js';
import { speechSupported } from './utils/speech.js';
import { param } from './utils/url-params.js';

const { Vector3 } = AFRAME.THREE;
const dialog = document.getElementById('intro');
const form = document.getElementById('intro-form');
const card = document.getElementById('demo');
const find = (name) => card.querySelector(`[data-demo="${name}"]`);

const scene = document.querySelector('a-scene');
const rig = document.getElementById('rig');
const map = () => document.getElementById('mind-map').components['spatial-mind-map'];
const guide = () => document.getElementById('guide').components['guide-panel'];
const onHeadset = AFRAME.utils.device.isMobileVR(); // the page itself is open on a headset
const voicePossible = speechSupported || onHeadset;

// --- Introduction inside the headset -------------------------------------------------------

const pages = [
  {
    title: 'AI suggestions',
    text: 'MindWeb can suggest ideas that were generated with AI and match the topic of your note, and summarize your map. Both can be wrong, so check them before you rely on them. You decide what is added. Your notes are not sent to an AI service.',
    choices: [
      ['Turn on', { ai: true }],
      ['Leave off', { ai: false }],
    ],
  },
  {
    title: 'Microphone',
    text: 'MindWeb uses voice input only after you choose Speak. Your headset turns speech into text and may send the recording to its provider, such as Meta or Google. MindWeb receives only the text. Please do not dictate personal or confidential information.',
    choices: [
      ['Allow', { microphone: true }],
      ['Do not allow', { microphone: false }],
    ],
  },
  {
    title: 'Your data',
    text: 'Your notes stay in this tab and are gone when you close or reload it. MindWeb has no account and no tracking. Only your choices are saved in this browser. You can change them with the ? in the menu.',
    choices: [
      ['Start demo', { introSeen: true }, true],
      ['No demo', { introSeen: true }],
    ],
  },
];

function showPage(index) {
  showStep(-1);
  const { title, text, choices } = pages[index];
  guide().show({
    progress: `Before you start · ${index + 1} of ${pages.length}`,
    title,
    text,
    buttons: choices.map(([label, changes, startsDemo]) => ({
      label,
      primary: Boolean(startsDemo),
      onClick() {
        saveSettings(changes);
        if (pages[index + 1]) showPage(index + 1);
        else showStep(startsDemo ? 0 : -1);
      },
    })),
  });
}

// --- Demo -----------------------------------------------------------------------------------

// What the demo watches to notice that a step is done.
function observe() {
  const { notes, links } = map().map;
  const direction = scene.camera.getWorldDirection(new Vector3());
  return {
    direction: direction.setY(0).normalize(),
    position: scene.camera.getWorldPosition(new Vector3()).setY(0),
    walking: rig.components['keyboard-move'].keys.size > 0,
    selected: map().selected,
    menuOpen: map().bodyMenuOpen,
    layout: JSON.stringify(notes.map(({ id, position }) => [id, position])),
    notes: notes.length,
    links: links.length,
  };
}

// MindWeb is made for a headset, so the demo describes the headset's controls everywhere. On a
// screen, the same steps also react to mouse and keyboard, except for those marked headsetOnly.
const steps = [
  {
    title: 'Look around',
    text: 'Turn your head or your whole body. The map surrounds you, so you can turn all the way.',
    done: (now, start) => now.direction.angleTo(start.direction) > 0.5,
  },
  {
    title: 'Walk',
    text: 'Push the left thumbstick or take a step. You walk in the direction you are looking.',
    done: (now, start) => !now.walking && now.position.distanceTo(start.position) > 0.3,
  },
  {
    title: 'Select a note',
    text: 'The map is in front of you again. Point at a note and pull the trigger.',
    prepare() {
      if (inHeadset(scene)) {
        map().act('bring-here');
        return;
      }
      rig.object3D.position.set(0, 0, 0);
      document.querySelector('[data-look-direction="0"]').click();
    },
    done: (now, start) => now.selected !== start.selected,
  },
  {
    title: 'Move a note',
    headsetOnly: true, // needs a controller
    text: 'Point at a note and hold the grip button at the side. Move your hand, then let go.',
    done: (now, start) => now.notes === start.notes && now.layout !== start.layout,
  },
  {
    title: 'Open the menu',
    text: 'Look slightly down to the left. Point at Menu + and pull the trigger.',
    done: (now) => now.menuOpen,
  },
  {
    title: 'Add your own note',
    // AI-generated with Codex based on the group's Quest test.
    text: 'Choose New note to type, or Speak to dictate. For keyboard dictation, tap its microphone key. Select Done on the keyboard to add the note.',
    done: (now, start) => now.notes > start.notes,
  },
  {
    title: 'Connect it',
    text: 'Your new note is selected. Choose Connect in the menu, then the note it belongs to.',
    done: (now, start) => now.links > start.links,
  },
  {
    title: 'You are ready',
    text: 'Try Edit, Color, Priority and Follow me in the menu. Choose AI ideas to get suggestions you can add or skip, and Summary for an overview.',
  },
];

let current = -1;
let start;
let timer;
const available = () => steps.filter(({ headsetOnly }) => !headsetOnly || inHeadset(scene));

function showStep(index) {
  clearTimeout(timer);
  current = index;
  const step = available()[index];
  card.hidden = !step || inHeadset(scene);
  document.querySelector('.controls-hint').hidden = Boolean(step); // it names keys
  guide().hide();
  if (!step) {
    current = -1;
    return;
  }
  step.prepare?.();
  start = observe();
  drawStep(step);
  if (step.done) timer = setTimeout(watch, 150);
}

function drawStep(step, done = false) {
  const count = available().length;
  const isLast = current === count - 1;
  const progress = `Demo · ${current + 1} of ${count}`;
  const title = done ? `✓ ${step.title}` : step.title;
  if (inHeadset(scene)) {
    const next = { label: isLast ? 'Finish' : 'Next', onClick: () => showStep(current + 1) };
    const end = { label: 'End demo', onClick: () => showStep(-1) };
    guide().show({
      progress,
      title,
      text: step.text,
      raised: true,
      buttons: isLast ? [{ ...next, primary: true }] : [next, end],
    });
    return;
  }
  find('progress').textContent = progress;
  find('title').textContent = title;
  find('text').textContent = step.text;
  find('next').textContent = isLast ? 'Finish' : 'Next';
  find('end').hidden = isLast;
  card.classList.toggle('done', done);
}

function watch() {
  const step = available()[current];
  if (!step.done(observe(), start)) {
    timer = setTimeout(watch, 150);
    return;
  }
  drawStep(step, true);
  timer = setTimeout(() => showStep(current + 1), 1000);
}

// --- Introduction in the page ----------------------------------------------------------------

function openIntro() {
  if (inHeadset(scene)) {
    showPage(0);
    return;
  }
  if (dialog.open) return;
  showStep(-1);
  form.elements.ai.checked = settings.ai;
  form.elements.microphone.checked = settings.microphone && voicePossible;
  form.elements.microphone.disabled = !voicePossible;
  document.getElementById('speech-unsupported').hidden = voicePossible;
  dialog.showModal();
  dialog.scrollTop = 0;
}

let demoInHeadset = false;
form.addEventListener('submit', (event) => {
  event.preventDefault();
  saveSettings({
    introSeen: true,
    ai: form.elements.ai.checked,
    microphone: form.elements.microphone.checked,
  });
  dialog.close();
  if (event.submitter.value !== 'demo') return;
  if (onHeadset) {
    demoInHeadset = true;
    enterHeadset(scene); // allowed here because the viewer has just pressed a button
  } else {
    showStep(0);
  }
});
find('next').addEventListener('click', () => showStep(current + 1));
find('end').addEventListener('click', () => showStep(-1));
document.getElementById('open-intro').addEventListener('click', openIntro);
document.addEventListener('mindweb-open-intro', openIntro);

scene.addEventListener('enter-vr', () => {
  const runDemo = demoInHeadset || current >= 0;
  const runIntro = dialog.open || !settings.introSeen;
  demoInHeadset = false;
  dialog.close();
  showStep(-1);
  // The headset needs a moment until it reports where the viewer stands and looks.
  timer = setTimeout(() => {
    if (!inHeadset(scene)) return;
    map().act('bring-here');
    if (runIntro) showPage(0);
    else if (runDemo) showStep(0);
  }, 800);
});
scene.addEventListener('exit-vr', () => showStep(-1));

const begin = () => {
  if (inHeadset(scene)) return;
  if (!settings.introSeen || param('demo') !== null) openIntro();
};
if (scene.hasLoaded) begin();
else scene.addEventListener('loaded', begin, { once: true });

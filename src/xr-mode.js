// Starts AR and VR and switches between them. The viewer chooses a mode in the menu. The buttons
// in the header only appear when a headset needs another click on the page to finish a switch.
const scene = document.querySelector('a-scene');
const message = document.getElementById('xr-message');
const buttons = document.querySelector('.xr-modes');
scene.addEventListener('enter-vr', () => (buttons.hidden = true)); // A-Frame sends it for AR too
// AI-generated with Codex. Disable A-Frame's automatic session offers after scene setup.
const disableDefaultControls = () => scene.setAttribute('xr-mode-ui', 'enabled: false');
if (scene.hasLoaded) disableDefaultControls();
else scene.addEventListener('loaded', disableDefaultControls, { once: true });

const modes = {
  ar: {
    session: 'immersive-ar',
    button: document.getElementById('enter-ar'),
    enter: () => scene.enterAR(),
    missing: 'AR shows the map in your room. Open MindWeb on a headset with AR, such as Quest 3.',
  },
  vr: {
    session: 'immersive-vr',
    button: document.getElementById('enter-vr'),
    enter: () => scene.enterVR(),
    missing: 'VR shows the map in a virtual city. Open MindWeb on a VR headset.',
  },
};

let timer;
function show(text, persistent = false) {
  clearTimeout(timer);
  message.textContent = text;
  message.hidden = !text;
  if (text && !persistent) timer = setTimeout(() => show(''), 8000);
}

async function checkSupport() {
  for (const mode of Object.values(modes)) {
    try {
      mode.supported = Boolean(await navigator.xr?.isSessionSupported(mode.session));
    } catch {
      mode.supported = false; // for example blocked by the site that embeds the page
    }
    mode.button.classList.toggle('unavailable', !mode.supported);
  }
}

// AI-generated with Codex. End the old session before starting another in the same scene.
export const otherHeadsetMode = () => (scene.is('ar-mode') ? 'vr' : 'ar');

let switching = false;
export async function switchHeadsetMode() {
  const { xrSession } = scene;
  if (!xrSession || switching) return;
  const name = otherHeadsetMode();
  const mode = modes[name];
  if (!mode.supported) return `${name.toUpperCase()} is unavailable on this headset.`;

  const onExit = async () => {
    try {
      // AI-generated with Codex. Quest can report the browser tab as unfocused during XR handoff.
      if (navigator.userActivation?.isActive) {
        await mode.enter();
        return;
      }
    } catch (error) {
      console.warn('Mode switch needs another click.', error);
    } finally {
      switching = false;
    }
    buttons.hidden = false;
    show(`Select ${name.toUpperCase()} to finish switching.`, true);
    mode.button.focus();
  };

  switching = true;
  scene.addEventListener('exit-vr', onExit, { once: true });
  try {
    await xrSession.end();
  } catch (error) {
    scene.removeEventListener('exit-vr', onExit);
    switching = false;
    console.warn(error);
    return 'Could not leave this mode. Try again.';
  }
}

// For the menu outside a headset: does the same as the button in the header.
// Returns a short explanation if the mode is not available.
export function startMode(name) {
  const { button, supported } = modes[name];
  if (!supported) return `${name.toUpperCase()} needs a headset, such as Quest 3.`;
  button.click();
  return '';
}

for (const [name, mode] of Object.entries(modes)) {
  mode.button.addEventListener('click', async () => {
    if (!mode.supported) {
      show(mode.missing);
      return;
    }
    show('');
    try {
      await mode.enter(); // directly after the click, because browsers require it
    } catch (error) {
      console.warn(error);
      show(`${name.toUpperCase()} could not start. Please allow it and try again.`);
    }
  });
}
navigator.xr?.addEventListener?.('devicechange', checkSupport);
checkSupport();

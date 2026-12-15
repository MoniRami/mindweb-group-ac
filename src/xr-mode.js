// The AR and VR buttons in the header. Both are always shown. Where a mode is not available,
// for example on a laptop, the button explains what is needed.
const scene = document.querySelector('a-scene');
const message = document.getElementById('xr-message');
const modes = {
  ar: {
    session: 'immersive-ar',
    enter: () => scene.enterAR(),
    missing: 'AR shows the map in your room. Open MindWeb on a headset with AR, such as Quest 3.',
  },
  vr: {
    session: 'immersive-vr',
    enter: () => scene.enterVR(),
    missing: 'VR shows the map in a virtual city. Open MindWeb on a VR headset.',
  },
};

let timer;
function show(text) {
  clearTimeout(timer);
  message.textContent = text;
  message.hidden = !text;
  if (text) timer = setTimeout(() => show(''), 8000);
}

async function checkSupport() {
  for (const [name, mode] of Object.entries(modes)) {
    try {
      mode.supported = Boolean(await navigator.xr?.isSessionSupported(mode.session));
    } catch {
      mode.supported = false; // for example blocked by the site that embeds the page
    }
    document.getElementById(`enter-${name}`).classList.toggle('unavailable', !mode.supported);
  }
}

for (const [name, mode] of Object.entries(modes)) {
  document.getElementById(`enter-${name}`).addEventListener('click', async () => {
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

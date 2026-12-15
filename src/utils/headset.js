// Helpers for running inside a headset (VR or passthrough AR).

export const inHeadset = (scene) => scene.is('vr-mode') || scene.is('ar-mode');

/**
 * Start the session from a button press: passthrough AR where the headset supports it, such as
 * on a Quest 3, otherwise VR.
 */
export async function enterHeadset(scene, supportsAR = AFRAME.utils.device.checkARSupport()) {
  if (supportsAR) {
    try {
      await scene.enterAR();
      return;
    } catch (error) {
      console.warn('AR could not start, trying VR instead.', error);
    }
  }
  await scene.enterVR();
}

/** Can the headset show its own keyboard during the session? On a Quest it can also take dictation. */
export const hasKeyboard = (scene) => Boolean(scene.xrSession?.isSystemKeyboardSupported);

/**
 * Open the headset's keyboard. The text starts with `initial`. Calls onText(text) while the viewer writes and onDone(text) once
 * the keyboard is closed. Returns a function that closes it without calling onDone.
 */
export function askForText({ initial = '', onText, onDone }) {
  // The keyboard belongs to a text field in the page. The field stays invisible but inside the
  // window, because the page would scroll to it otherwise.
  const field = document.createElement('input');
  field.type = 'text';
  field.value = initial;
  field.setAttribute('aria-label', 'Text of the note');
  field.style.cssText =
    'position:fixed;top:50%;left:50%;width:1px;opacity:0;border:0;padding:0;pointer-events:none';
  document.body.append(field);
  let open = true;
  const close = () => {
    open = false;
    field.remove();
  };
  field.addEventListener('input', () => onText?.(field.value));
  field.addEventListener('blur', () => {
    if (!open) return;
    const text = field.value.trim();
    close();
    onDone(text);
  });
  field.focus();
  return close;
}

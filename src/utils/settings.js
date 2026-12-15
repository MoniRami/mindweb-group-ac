// The viewer's choices from the "Before you start" dialog, kept in this browser only.
const key = 'mindweb-settings';
const defaults = {
  introSeen: false,
  ai: false,
  microphone: false,
  language: navigator.language.startsWith('de') ? 'de-DE' : 'en-US', // for voice input
};

function load() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(key)) };
  } catch {
    return { ...defaults }; // storage is blocked or damaged
  }
}

export const settings = load();

export function saveSettings(changes) {
  Object.assign(settings, changes);
  try {
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {
    // Storage is blocked: the choices then last until the page is closed.
  }
  document.dispatchEvent(new CustomEvent('mindweb-settings'));
}

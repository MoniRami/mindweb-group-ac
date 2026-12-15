// Voice input with the browser's own speech recognition (Web Speech API).
//
// MindWeb never receives a recording, only the recognised text. Depending on the browser the
// audio is processed on the device or by the browser's provider, so ask for consent first.
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;

export const speechSupported = Boolean(Recognition);

const problems = {
  'not-allowed': 'The browser blocked the microphone. Allow it in the address bar.',
  'service-not-allowed': 'This browser does not allow speech recognition.',
  'audio-capture': 'No microphone found.',
  'no-speech': 'I did not hear anything. Please try again.',
  network: 'Speech recognition needs an internet connection in this browser.',
  'language-not-supported': 'This browser cannot recognise the chosen language.',
};

/** Shorten spoken text to a note title, if possible at the end of a word. */
export function toTitle(text, maxLength = 32) {
  const title = text.trim().replace(/[.。]$/, '');
  const capitalised = title.charAt(0).toUpperCase() + title.slice(1);
  if (capitalised.length <= maxLength) return capitalised;
  const cut = capitalised.slice(0, maxLength);
  const end = cut.lastIndexOf(' ');
  return `${cut.slice(0, end > 12 ? Math.min(end, maxLength - 1) : maxLength - 1)}…`;
}

/**
 * Listen for one sentence. Calls onText(text) while the viewer speaks and exactly once
 * onEnd({ text, problem, silent }) afterwards; `silent` means that nobody spoke. Returns a function that cancels without calling onEnd.
 */
export function listen({ language, onText, onEnd }) {
  const recognition = new Recognition();
  recognition.lang = language;
  recognition.interimResults = true;
  let text = '';
  let problem;
  let silent = true;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onEnd({ text, problem: text ? undefined : (problem ?? problems['no-speech']), silent });
  };
  recognition.onresult = ({ results }) => {
    if (finished) return;
    text = Array.from(results, ([best]) => best.transcript).join('');
    onText?.(text);
  };
  recognition.onerror = ({ error }) => {
    silent = error === 'no-speech';
    problem = problems[error] ?? 'Voice input did not work. Please try again.';
  };
  recognition.onend = finish;
  try {
    recognition.start();
  } catch {
    silent = false;
    problem = 'Voice input did not work. Please try again.';
    queueMicrotask(finish);
  }
  return () => {
    finished = true;
    recognition.abort();
  };
}

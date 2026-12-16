// The AI summary in the menu. It is simulated: prepared sentences are filled in from the notes on
// the map. Nothing is sent to an AI service.

const short = (title) => (title.length > 22 ? `${title.slice(0, 21).trimEnd()}…` : title);
const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
// The first titles, the rest as a number: "A, B and 3 more"
function list(titles, shown = 2) {
  const names = titles.slice(0, shown).map(short);
  const rest = titles.length - names.length;
  if (rest) return `${names.join(', ')} and ${rest} more`;
  return names.join(' and ');
}

/**
 * `levels` is the distance of each connected note from the center (id -> level) and
 * `topicOf(note)` the main topic a note belongs to. Returns the [heading, text] pairs to show and
 * `next`, the id of the note that needs ideas most.
 */
export function summarize({ notes }, levels, topicOf) {
  const root = notes.find(({ id }) => levels.get(id) === 0);
  const topics = notes
    .filter(({ id }) => levels.get(id) === 1)
    .map((topic) => ({ ...topic, children: [] }));
  for (const note of notes) {
    if (levels.get(note.id) > 1)
      topics.find(({ id }) => id === topicOf(note).id).children.push(note.title);
  }
  const loose = notes.filter(({ id }) => !levels.has(id));
  const priorities = notes.filter(({ priority }) => priority);

  const bySize = topics.toSorted((a, b) => b.children.length - a.children.length);
  const largest = bySize[0];
  const smallest = bySize.at(-1);
  const empty = topics.filter(({ children }) => !children.length);

  let step = `Continue with ${short((smallest ?? root).title)}`;
  if (!topics.length) step = `Add a first topic to ${short(root.title)}`;
  else if (empty.length) step = `Add ideas to ${list(empty.map(({ title }) => title))}`;

  return {
    next: (empty[0] ?? smallest ?? root).id,
    lines: [
      [
        'At a glance',
        `${count(topics.length, 'main topic')}, ${count(notes.length, 'note')}` +
          (loose.length ? `, ${loose.length} not connected` : ''),
      ],
      [
        'Most developed',
        largest?.children.length
          ? `${short(largest.title)}: ${list(largest.children, 1)}`
          : 'No topic has notes of its own yet',
      ],
      [
        'Priority',
        priorities.length ? list(priorities.map(({ title }) => title)) : 'Nothing marked yet',
      ],
      ['Next step', step],
    ],
  };
}

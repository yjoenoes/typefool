/* The library's greeting: short, a little cheeky, sometimes a nod to a famous film line.
   {n:x} is the writer's name when Type Fool knows it, otherwise x. */
const ANY = [
  'Greetings, {n:dreamer}.', 'Time to write.', 'Type away, {n:chief}.', 'Here’s looking at you, {n:kid}.',
  'Gonna need a bigger notebook.', 'May the words be with you.', 'Show me the pages.', 'Ready for your close-up?',
  'Fade in, {n:friend}.', 'The page is listening.', 'One good scene today.', 'Write the scene you’d pay to see.',
  'Houston, we have a draft.', 'Lights. Coffee. Action.', 'Back to the draft.', 'Plot twist: you showed up.',
];
const BY_TIME = {
  morning: ['Morning pages, {n:chief}.', 'Rise and write.', 'Early light, good pages.'],
  afternoon: ['Afternoon, {n:chief}. Shall we?', 'A scene before supper?'],
  evening: ['Evening, {n:chief}. Lights down.', 'The good stuff comes at night.'],
  late: ['Writing late, {n:chief}?', 'Night shift, {n:chief}?', 'The world’s asleep. Write.'],
};
const PLAIN = { morning: 'Good morning.', afternoon: 'Good afternoon.', evening: 'Good evening.', late: 'Writing late?' };
export const partOfDay = (d = new Date()) => { const hr = d.getHours(); return hr < 5 ? 'late' : hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : hr < 23 ? 'evening' : 'late'; };
export const firstName = (s) => (s.callMe || '').trim() || String(s.author || '').trim().split(/\s+/)[0] || '';
const fill = (line, name) => line.replace(/\{n:([^}]+)\}/g, (_, fallback) => name || fallback);
/** One greeting per visit, never the same twice running. */
export function greeting(s, d = new Date()) {
  const part = partOfDay(d);
  if (s.playfulGreetings === false) return PLAIN[part];
  const pool = [...BY_TIME[part], ...BY_TIME[part], ...ANY]; // the time of day comes up a little more often
  let last = '', pick;
  try { last = sessionStorage.getItem('tf-greet') || ''; if (last && last.startsWith(part + '|')) return fill(last.slice(part.length + 1), firstName(s)); } catch {}
  try { last = localStorage.getItem('tf-greet-last') || ''; } catch {}
  for (let i = 0; i < 6; i++) { pick = pool[Math.floor(Math.random() * pool.length)]; if (pick !== last) break; }
  try { sessionStorage.setItem('tf-greet', part + '|' + pick); localStorage.setItem('tf-greet-last', pick); } catch {}
  return fill(pick, firstName(s));
}
export const ALL_GREETINGS = [...ANY, ...Object.values(BY_TIME).flat()];

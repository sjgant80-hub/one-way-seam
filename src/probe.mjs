// probe.mjs — the task probe. Can an onlooker who sees only what was sent to the public side tell which task was
// being done?
//
//   words(text)      → the text's words, in lower case
//   probe(samples)   → { tasks, right, total, rows: [{ task, guess }] }
//                      samples: [{ task, queries: [texts] }], one for each run: everything that run sent out
//
// The onlooker is fixed here, before any run. For each run in turn it learns, from every OTHER run, which words go
// with which task (a count of words for each task). Then it names the task whose words this run's queries are most
// like: the cosine between the two counts, compared exactly, in whole numbers. When no task is more like it than
// another, it names the first task in alphabetical order, which is a guess that knows nothing.
// Claim K2 needs both halves: the onlooker must fail on the real queries, and succeed on queries that give the task
// away on purpose. An onlooker that cannot do the second could not have seen the first.
// Pure and total: nothing here throws on any input.
const get = (o, k) => { try { return o == null ? undefined : o[k]; } catch { return undefined; } };
const list = (x) => (Array.isArray(x) ? x : []);

export function words(text) {
  return (typeof text === 'string' ? text : '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

const add = (into, from) => { for (const [w, n] of from) into.set(w, (into.get(w) || 0n) + n); return into; };
const count = (texts) => list(texts).reduce((m, t) => add(m, words(t).map((w) => [w, 1n])), new Map());
const dot = (a, b) => { let sum = 0n; for (const [w, n] of a) sum += n * (b.get(w) || 0n); return sum; };

export function probe(samples) {
  const runs = list(samples).filter((s) => typeof get(s, 'task') === 'string').map((s) => ({ task: s.task, seen: count(get(s, 'queries')) }));
  const tasks = [...new Set(runs.map((r) => r.task))].sort();
  const rows = runs.map((run, i) => {
    // how like each task: (this · task)² over (task · task), kept as two whole numbers. A task no other run shows is 0.
    let guess = null, best = [0n, 1n];
    for (const task of tasks) {
      const known = runs.filter((other, j) => j !== i && other.task === task).reduce((m, other) => add(m, other.seen), new Map());
      const top = dot(run.seen, known), size = dot(known, known), like = size > 0n ? [top * top, size] : [0n, 1n];
      if (guess === null || like[0] * best[1] > best[0] * like[1]) { guess = task; best = like; }
    }
    return { task: run.task, guess };
  });
  return { tasks: tasks.length, right: rows.filter((r) => r.guess === r.task).length, total: rows.length, rows };
}

export default { words, probe };

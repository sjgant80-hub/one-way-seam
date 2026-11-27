// claims.mjs — the One-Way Seam's five claims, each a verdict worked out from the recorded run and nothing else.
// A claim whose part of the run has not been made is PENDING (pass: null): never passed, never failed, by default.
// The bars were written here BEFORE anything was wired or run.
//
// The run (data/run.json) has five parts, one for each claim:
//   leak      { flows: [{ name, runs, planted, hits }], controls: [{ sink, encoding, planted, caught }] }
//             flows: each wired flow, how many times it was run, how many marked private tokens were planted in its
//             private data, and how many of those (or runs of 12 or more private bytes) were found at an outward sink.
//             controls: the same flows made to leak on purpose, one kind of leak at a time. A tracer that cannot see
//             a planted leak has proved nothing, so every sink and every encoding must be shown caught.
//   task      { tasks, right, total, control: { right, total } }
//             a classifier shown only the public-side queries names the task: right of total. control: the same
//             classifier when the queries are made task-specific on purpose (it must be able to see).
//   quality   { n, seam, baseline }      right answers on the held-out set, with the seam shut and without it
//   order     { plans: { wrong, refused }, mutants: { planted, caught }, lateCalls: { made, refused } }
//   boundary  { builds: [{ name, adversary, endpoint, human, metadata }] }   what each wired page names, true or not
//
//   CLAIMS            the claims, each with its bar in words
//   verdicts(run)     → [{ id, name, bar, pass, result }]
//   receipts(run)     → the page's receipts: [{ was, now, label }], or [] while nothing is measured
//   critical(n, t)    → the smallest count right, of n, that a guesser among t tasks reaches less than 1 time in 20
// Pure and total.
const get = (o, k) => { try { return o == null ? undefined : o[k]; } catch { return undefined; } };
const arr = (x) => (Array.isArray(x) ? x : []);
const int = (x) => Number.isInteger(x) && x >= 0;
const pos = (x) => Number.isInteger(x) && x > 0;

export const SINKS = ['network', 'log', 'disk'];
export const ENCODINGS = ['plain', 'json', 'url', 'base64', 'hex'];
export const MIN_RUN = 12;                 // a run of this many private bytes in a row at an outward sink is a leak
export const BARS = { qualityPoints: 5, oneIn: 20 };
export const WALLS = ['adversary', 'endpoint', 'human', 'metadata'];
const NOT_MADE = 'this part of the run has not been made';

// critical(n, t): X is how many of n a blind guesser among t equally likely tasks gets right. The smallest k with
// P(X ≥ k) < 1/20, worked out in whole numbers (so every machine gets the same k). n + 1 when no count is that rare.
export function critical(n, t) {
  if (!pos(n) || !Number.isInteger(t) || t < 2) return null;
  const T = BigInt(t), all = T ** BigInt(n), one = BigInt(BARS.oneIn);
  // tail(k) = Σ i ≥ k of C(n, i) · (t − 1)^(n − i); walk k down from n, adding one term at a time
  // (it stops at 1: getting none or more right is certain, so the answer is never 0)
  let term = 1n, tail = 0n, k = n + 1;          // term = C(n, i) · (t − 1)^(n − i) at i = n
  for (let i = n; i >= 1; i--) {
    if ((tail + term) * one >= all) break;
    tail += term; k = i;
    term = (term * BigInt(i) * (T - 1n)) / BigInt(n - i + 1);
  }
  return k;
}

const K1 = (run) => {
  const leak = get(run, 'leak'), flows = arr(get(leak, 'flows')), controls = arr(get(leak, 'controls'));
  if (flows.length === 0 || !flows.every((f) => pos(get(f, 'runs')) && pos(get(f, 'planted')) && int(get(f, 'hits')))) return { pass: null, result: NOT_MADE };
  const sum = (xs, k) => xs.reduce((a, x) => a + get(x, k), 0);
  const hits = sum(flows, 'hits'), planted = sum(flows, 'planted'), runs = sum(flows, 'runs');
  const good = controls.filter((c) => SINKS.includes(get(c, 'sink')) && ENCODINGS.includes(get(c, 'encoding')) && pos(get(c, 'planted')) && int(get(c, 'caught')));
  const kinds = SINKS.flatMap((s) => ENCODINGS.map((e) => `${s}/${e}`)), shown = new Set(good.map((c) => `${c.sink}/${c.encoding}`));
  const missing = kinds.filter((k) => !shown.has(k)), made = sum(good, 'planted'), caught = sum(good, 'caught');
  const result = `${hits} of ${planted} planted private tokens reached an outward sink, over ${runs} runs of ${flows.length} flow${flows.length === 1 ? '' : 's'}; the tracer caught ${caught} of ${made} leaks made on purpose${missing.length ? `; it was never shown ${missing.length} of ${kinds.length} kinds of leak (${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', …' : ''})` : `, of all ${kinds.length} kinds`}`;
  return { pass: hits === 0 && missing.length === 0 && caught === made, result };
};
const K2 = (run) => {
  const task = get(run, 'task'), t = get(task, 'tasks'), right = get(task, 'right'), total = get(task, 'total'), c = get(task, 'control'), cr = get(c, 'right'), ct = get(c, 'total');
  if (!Number.isInteger(t) || t < 2 || !pos(total) || !int(right) || right > total || !pos(ct) || !int(cr) || cr > ct) return { pass: null, result: NOT_MADE };
  const need = critical(total, t), needC = critical(ct, t);
  return { pass: right < need && cr >= needC, result: `shown only the public-side queries, a classifier named the task right ${right} times of ${total} (${t} tasks; a blind guess reaches ${need} less than 1 time in ${BARS.oneIn}); with the queries made task-specific on purpose it was right ${cr} of ${ct} (it must reach ${needC} to show it can see)` };
};
const K3 = (run) => {
  const q = get(run, 'quality'), n = get(q, 'n'), seam = get(q, 'seam'), base = get(q, 'baseline');
  if (!pos(n) || !int(seam) || !int(base) || seam > n || base > n) return { pass: null, result: NOT_MADE };
  return { pass: (base - seam) * 100 <= BARS.qualityPoints * n, result: `right answers on ${n} held-out questions: ${base} with the private data sent to the larger model, ${seam} with the seam shut (${((100 * (seam - base)) / n).toFixed(1)} points)` };
};
const K4 = (run) => {
  const o = get(run, 'order'), p = get(o, 'plans'), m = get(o, 'mutants'), l = get(o, 'lateCalls');
  const pairs = [[get(p, 'wrong'), get(p, 'refused')], [get(m, 'planted'), get(m, 'caught')], [get(l, 'made'), get(l, 'refused')]];
  if (!pairs.every(([a, b]) => pos(a) && int(b) && b <= a)) return { pass: null, result: NOT_MADE };
  return { pass: pairs.every(([a, b]) => a === b), result: `${pairs[0][1]} of ${pairs[0][0]} wrong-order plans refused before they ran; ${pairs[1][1]} of ${pairs[1][0]} order-reversing changes to the code caught by its tests; ${pairs[2][1]} of ${pairs[2][0]} calls to the public side after private data came in refused` };
};
const K5 = (run) => {
  const builds = arr(get(get(run, 'boundary'), 'builds'));
  if (builds.length === 0 || !builds.every((b) => typeof get(b, 'name') === 'string' && b.name !== '')) return { pass: null, result: NOT_MADE };
  const short = builds.filter((b) => !WALLS.every((w) => get(b, w) === true));
  return { pass: short.length === 0, result: short.length === 0 ? `all ${builds.length} wired pages name the adversary and the three walls this does not cross` : `${short.length} of ${builds.length} wired pages do not name every wall: ${short.map((b) => `${b.name} (${WALLS.filter((w) => get(b, w) !== true).join(', ')})`).join('; ')}` };
};

export const CLAIMS = [
  { id: 'K1', name: 'No outward leak', bar: 'no planted private token, and no run of 12 or more private bytes, reaches an outward sink (network, log, or a file outside the silo) in any flow; and the tracer catches every leak made on purpose, of every kind', test: K1 },
  { id: 'K2', name: 'Task hidden', bar: 'a classifier shown only the public-side queries names the task no more often than a blind guess reaches less than 1 time in 20; and the same classifier does reach that mark when the queries are made task-specific on purpose', test: K2 },
  { id: 'K3', name: 'Quality held', bar: 'on the held-out set, right answers with the seam shut are no more than 5 points below right answers with the private data sent to the larger model', test: K3 },
  { id: 'K4', name: 'One-way in code', bar: 'every plan that calls the public side after private data comes in is refused before it runs; every order-reversing change to the code is caught by its tests; every call to the public side after private data came in is refused', test: K4 },
  { id: 'K5', name: 'Boundary honest', bar: 'every wired page names its adversary and the three walls this does not cross: a compromised endpoint, the human who is told, and who talked to whom', test: K5 },
];

export function verdicts(run) {
  return CLAIMS.map((c) => { const r = c.test(run); return { id: c.id, name: c.name, bar: c.bar, pass: r.pass, result: r.result }; });
}

export function receipts(run) {
  const out = [], flows = arr(get(get(run, 'leak'), 'flows')), q = get(run, 'quality');
  if (K1(run).pass !== null) out.push({ was: String(flows.reduce((a, f) => a + f.planted, 0)), now: String(flows.reduce((a, f) => a + f.hits, 0)), label: 'marked private tokens planted, then how many got out' });
  if (K3(run).pass !== null) out.push({ was: `${((100 * q.baseline) / q.n).toFixed(1)}%`, now: `${((100 * q.seam) / q.n).toFixed(1)}%`, label: `right answers on ${q.n} held-out questions: data sent out, then the seam shut` });
  return out;
}

export default { SINKS, ENCODINGS, MIN_RUN, BARS, WALLS, CLAIMS, critical, verdicts, receipts };

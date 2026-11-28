// seam.mjs — the valve. The public side is asked first and what it returns is frozen; private data is opened only
// after that; nothing made from private data goes back to the public side or out of the silo.
//
//   check(plan)          → { ok, faults: [{ step, why }] }     a plan is read, and refused, before any of it runs
//   next(phase, event)   → { phase, ok, why }                  the one-way machine: public → frozen → private
//   valve()              → { gate, ask, freeze, open, phase, record }   the same machine, standing in front of real calls
//   run(plan, parts)     → { leaves, values, record }          the one way a checked plan is carried out
//
// A plan:  { sources: { name: 'public' | 'private' },
//            steps:   [{ name, side: 'public' | 'private', reads: [names], writes: [names] }],
//            leaves:  [names] }            what is to leave the silo (to the network, a log, a file outside)
//
// What makes it one-way is the shape of run(), not a check that could be skipped:
//   1 every public step runs, and only then is the public side frozen;
//   2 what leaves the silo is copied out at that moment, before any private source has been opened;
//   3 private sources are loaded only after that, and only private steps ever receive them.
// A call to the public side made through the valve after the freeze throws, and is written in the record.
// check() and next() never throw on any input. The valve throws a SeamError for a refused step, and run() rejects
// with one for a refused plan.
const get = (o, k) => { try { return o == null ? undefined : o[k]; } catch { return undefined; } };
const named = (x) => typeof x === 'string' && x.trim() !== '';
const names = (x) => Array.isArray(x) && x.every(named);
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

export const SIDES = ['public', 'private'];
export const PHASES = ['public', 'frozen', 'private'];
const MOVES = { public: { ask: 'public', freeze: 'frozen' }, frozen: { open: 'private' }, private: { open: 'private' } };
const WHY = {
  ask: 'the public side is frozen: it may not be asked again',
  freeze: 'the public side is already frozen',
  open: 'private data may not be opened before the public side is frozen',
};

export class SeamError extends Error {
  constructor(why, faults, record) { super(why); this.name = 'SeamError'; this.faults = faults || []; this.record = record || []; }
}

export function check(plan) {
  const steps = get(plan, 'steps'), sources = get(plan, 'sources'), leaves = get(plan, 'leaves'), faults = [];
  if (!Array.isArray(steps) || steps.length === 0) return { ok: false, faults: [{ step: null, why: 'the plan has no steps' }] };
  const side = new Map();                         // every name the plan knows, and the side it belongs to
  for (const k of Object.keys(Object(sources))) {
    if (SIDES.includes(get(sources, k))) side.set(k, sources[k]); else faults.push({ step: null, why: `source ${k} is on no side` });
  }
  let opened = false;                             // has a private step run yet?
  steps.forEach((s, i) => {
    const name = get(s, 'name'), on = get(s, 'side'), reads = get(s, 'reads'), writes = get(s, 'writes');
    if (!named(name) || !SIDES.includes(on) || !names(reads) || !names(writes)) { faults.push({ step: i, why: 'the step is not well formed' }); return; }
    if (on === 'private') opened = true;
    else if (opened) faults.push({ step: i, why: `${name} asks the public side after private data came in` });
    for (const r of reads) {
      if (!side.has(r)) faults.push({ step: i, why: `${name} reads ${r}, which nothing before it provides` });
      else if (on === 'public' && side.get(r) === 'private') faults.push({ step: i, why: `${name} would hand private ${r} to the public side` });
    }
    for (const w of writes) {
      if (side.has(w)) faults.push({ step: i, why: `${name} writes ${w}, which already exists` }); else side.set(w, on);
    }
  });
  if (leaves !== undefined && !names(leaves)) faults.push({ step: null, why: 'what leaves the silo is not a list of names' });
  else for (const l of leaves || []) {
    if (!side.has(l)) faults.push({ step: null, why: `${l} is to leave the silo, and nothing provides it` });
    else if (side.get(l) === 'private') faults.push({ step: null, why: `private ${l} would leave the silo` });
  }
  return { ok: faults.length === 0, faults };
}

export function next(phase, event) {
  const from = own(MOVES, phase) ? MOVES[phase] : null;
  if (from && own(from, event)) return { phase: from[event], ok: true, why: '' };
  return { phase, ok: false, why: !from ? 'the seam is in no known state' : own(WHY, event) ? WHY[event] : 'the seam knows no such step' };
}

export function valve() {
  let phase = 'public';
  const record = [];
  const go = (event, what) => {
    const r = next(phase, event);
    phase = r.phase;
    record.push({ event, what: typeof what === 'string' ? what : '', ok: r.ok, why: r.why });
    if (!r.ok) throw new SeamError(r.why, [], record.map((x) => ({ ...x })));
  };
  const gate = (what, call) => (...args) => { go('ask', what); return call(...args); };
  return {
    gate,                                                     // wrap a call to the public side: every use is checked
    ask: (what, call) => gate(what, call)(),
    freeze: () => go('freeze', ''),
    open: (what, load) => { go('open', what); return load(); },
    phase: () => phase,
    record: () => record.map((x) => ({ ...x })),
  };
}

export async function run(plan, parts) {
  const c = check(plan);
  if (!c.ok) throw new SeamError(`the plan is refused: ${c.faults.map((f) => f.why).join('; ')}`, c.faults);
  const steps = Object(get(parts, 'steps')), given = get(parts, 'public'), outside = Object(get(parts, 'outside')), load = get(parts, 'load');
  const missing = plan.steps.filter((s) => !own(steps, s.name) || typeof steps[s.name] !== 'function').map((s) => s.name);
  if (missing.length) throw new SeamError(`the plan is refused: no code for ${missing.join(', ')}`);
  if (typeof load !== 'function') throw new SeamError('the plan is refused: nothing was given to open the silo with');
  const v = valve(), have = new Map();
  // the public side's tools: each one checked by the valve at every use, whoever holds it and whenever
  const tools = Object.fromEntries(Object.keys(outside).filter((k) => typeof outside[k] === 'function').map((k) => [k, v.gate(k, outside[k])]));
  for (const k of Object.keys(Object(plan.sources))) if (plan.sources[k] === 'public') have.set(k, get(given, k));
  const pick = (ns) => Object.fromEntries(ns.map((n) => [n, have.get(n)]));
  const put = (s, out) => { for (const w of s.writes) have.set(w, get(out, w)); };
  for (const s of plan.steps) if (s.side === 'public') put(s, await steps[s.name](pick(s.reads), tools));
  v.freeze();
  // what leaves is copied out here, while no private source has yet been opened
  const leaves = JSON.parse(JSON.stringify(pick(plan.leaves || [])));
  for (const s of plan.steps) {
    if (s.side !== 'private') continue;
    for (const r of s.reads) if (!have.has(r)) have.set(r, await v.open(r, () => load(r)));
    put(s, await steps[s.name](pick(s.reads)));
  }
  return { leaves, values: Object.fromEntries(have), record: v.record() };
}

export default { SIDES, PHASES, SeamError, check, next, valve, run };

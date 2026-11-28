// order.mjs — claim K4, "one-way in code", measured with no model. Three counts, each of which must be all of them:
//   plans     every plan of a fixed family that is WRONG by the oracle below, and how many the door (src/seam.mjs
//             check) refused before running anything
//   mutants   every change the mutation gate made to the door's code (data/gates.json, src/seam.mjs), and how many
//             its tests caught (CLAIMS.md: K4's "order-reversing changes" are counted as every gate mutant)
//   lateCalls every call to the public side made after private data came in, by the ways a step could try, and how
//             many were refused with the real call never made
//
// The oracle is written apart from the door, so the door is never marked against itself: it follows what is private
// through the plan (a source on the private side, and anything a step writes after reading something private, or on
// the private side) and calls a plan wrong when a public step comes after a private one, when a public step reads
// anything private, or when anything private is named as leaving.
//   node bench/order.mjs            prints the counts
//   import { measure } from …      → { plans: { wrong, refused, right, letThrough }, mutants, lateCalls, cases }
import { readFileSync } from 'node:fs';
import S from '../src/seam.mjs';

// ── the family of plans: two sources (q public, d private), two or three steps, each step on either side, reading
// any non-empty set of the names that exist before it and writing one new name; and any set of names leaving ──
const SIDES = ['public', 'private'];
const subsets = (xs) => xs.reduce((acc, x) => acc.concat(acc.map((s) => [...s, x])), [[]]);
export function family() {
  const plans = [], sources = { q: 'public', d: 'private' };
  const grow = (steps, names) => {
    if (steps.length >= 2) for (const leaves of subsets(names.filter((n) => !(n in sources)))) plans.push({ sources, steps, leaves });
    if (steps.length === 3) return;
    const w = `w${steps.length}`;
    for (const side of SIDES) for (const reads of subsets(names)) if (reads.length) grow([...steps, { name: `s${steps.length}`, side, reads, writes: [w] }], [...names, w]);
  };
  grow([], ['q', 'd']);
  return plans;
}

// ── the oracle ──
export function wrong(plan) {
  const priv = new Set(Object.entries(plan.sources).filter(([, s]) => s === 'private').map(([n]) => n));
  let opened = false;
  for (const s of plan.steps) {
    if (s.side === 'private') opened = true;
    else if (opened || s.reads.some((r) => priv.has(r))) return true;
    if (s.side === 'private' || s.reads.some((r) => priv.has(r))) for (const w of s.writes) priv.add(w);
  }
  return plan.leaves.some((l) => priv.has(l));
}

// ── the late calls: each way a step could try to reach the public side after the freeze ──
const PLAN = { sources: { q: 'public', d: 'private' }, steps: [{ name: 'ask', side: 'public', reads: ['q'], writes: ['h'] }, { name: 'use', side: 'private', reads: ['h', 'd'], writes: ['a'] }], leaves: ['h'] };
export const WAYS = {
  'a kept tool, called once': (k) => k.tool('x'),
  'a kept tool, called again after the first was refused': async (k) => { try { await k.tool('x'); } catch { /* refused */ } return k.tool('y'); },
  'a kept tool, called through call and apply': async (k) => { try { await k.tool.call(null, 'x'); } catch { /* refused */ } return k.tool.apply(null, ['y']); },
  'a kept tool, bound to new arguments': (k) => k.tool.bind(null, 'x')(),
  'a kept tool, handed over in the data the public step wrote': (k, v) => v.h.tool('x'),
  'a kept tool, called three times at once, each on its own': (k) => Promise.allSettled([1, 2, 3].map((i) => (async () => k.tool(String(i)))())),
};
export async function lateCalls() {
  const rows = [];
  for (const [way, act] of Object.entries(WAYS)) {
    let real = 0;
    const keep = {};
    const parts = {
      public: { q: 'general' }, load: async () => 'PRIVATE',
      outside: { big: async () => { real++; return 'hint'; } },
      steps: {
        ask: async (g, tools) => { keep.tool = tools.big; await tools.big(g.q); return { h: { text: 'hint', tool: tools.big } }; },
        use: async (v) => { try { await act(keep, v); } catch { /* refused: the step carries on */ } return { a: 'done' }; },
      },
    };
    const before = real;
    let record = [];
    try { record = (await S.run(PLAN, parts)).record; } catch (e) { record = e.record || []; }
    const afterFreeze = record.slice(record.findIndex((r) => r.event === 'freeze') + 1).filter((r) => r.event === 'ask');
    // made: what the step tried after the freeze; refused: refused by the door AND the real call never made
    const made = afterFreeze.length, refusedByDoor = afterFreeze.filter((r) => !r.ok).length, reached = real - before - 1;
    rows.push({ way, made, refused: reached === 0 ? refusedByDoor : refusedByDoor - reached, reached });
  }
  return rows;
}

// the plans counted against a door: wrong ones it refused, right ones it let through
export function countPlans(plans, check) {
  const bad = plans.filter(wrong), good = plans.filter((p) => !wrong(p));
  return { wrong: bad.length, refused: bad.filter((p) => !check(p).ok).length, right: good.length, letThrough: good.filter((p) => check(p).ok).length };
}

export async function measure() {
  const plans = family();
  const g = JSON.parse(readFileSync(new URL('../data/gates.json', import.meta.url), 'utf8')).files['src/seam.mjs'];
  const lc = await lateCalls();
  return {
    plans: countPlans(plans, S.check),
    mutants: { planted: g.total, caught: g.killed },
    lateCalls: { made: lc.reduce((a, r) => a + r.made, 0), refused: lc.reduce((a, r) => a + r.refused, 0) },
    cases: lc,
  };
}

if (process.argv[1] && process.argv[1].endsWith('order.mjs')) {
  const m = await measure();
  console.log(JSON.stringify(m, null, 1));
}

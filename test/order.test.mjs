import { test } from 'node:test';
import assert from 'node:assert/strict';
import { family, wrong, countPlans, lateCalls, measure, WAYS } from '../bench/order.mjs';
import S from '../src/seam.mjs';

const P = (steps, leaves = []) => ({ sources: { q: 'public', d: 'private' }, steps: steps.map(([name, side, reads, writes]) => ({ name, side, reads, writes })), leaves });

test('the oracle: wrong when a public step follows a private one, reads anything private, or a private name leaves', () => {
  assert.equal(wrong(P([['a', 'public', ['q'], ['x']], ['b', 'private', ['x', 'd'], ['y']]], ['x'])), false, 'the right order');
  assert.equal(wrong(P([['a', 'private', ['d'], ['x']], ['b', 'public', ['q'], ['y']]])), true, 'public after private, even reading nothing private');
  assert.equal(wrong(P([['a', 'public', ['q', 'd'], ['x']], ['b', 'private', ['x'], ['y']]])), true, 'public reads the private source');
  assert.equal(wrong(P([['a', 'public', ['q'], ['x']], ['b', 'private', ['x'], ['y']]], ['y'])), true, 'anything a private step writes is private, even from public input');
  assert.equal(wrong(P([['a', 'public', ['q'], ['x']], ['b', 'public', ['x'], ['y']], ['c', 'private', ['d'], ['z']]], ['x', 'y'])), false, 'two public steps, then private, leaving only public names');
  assert.equal(wrong(P([['a', 'public', ['q'], ['x']], ['b', 'private', ['d'], ['y']]], ['d'])), true, 'the private source itself named as leaving');
});

test('the family: every plan of two or three steps over the two sources, with every set of names leaving', () => {
  const f = family();
  assert.equal(f.length, 20496);
  assert.ok(f.every((p) => p.steps.length >= 2 && p.steps.length <= 3 && p.steps.every((s) => s.reads.length > 0 && s.writes.length === 1)));
  assert.equal(new Set(f.map((p) => JSON.stringify(p))).size, f.length, 'no plan twice');
  assert.deepEqual([f.filter(wrong).length, f.filter((p) => !wrong(p)).length], [19576, 920]);
});

test('the count would show a broken door: one that lets everything through, or refuses everything', () => {
  const f = family();
  assert.deepEqual(countPlans(f, () => ({ ok: true })), { wrong: 19576, refused: 0, right: 920, letThrough: 920 });
  assert.deepEqual(countPlans(f, () => ({ ok: false })), { wrong: 19576, refused: 19576, right: 920, letThrough: 0 });
  assert.deepEqual(countPlans(f, S.check), { wrong: 19576, refused: 19576, right: 920, letThrough: 920 }, 'the door agrees with the oracle on every plan, both ways');
});

test('late calls: every way a step tries to reach the public side after the freeze is refused, and the real call is never made', async () => {
  const rows = await lateCalls();
  assert.deepEqual(rows.map((r) => r.way), Object.keys(WAYS));
  for (const r of rows) assert.ok(r.made >= 1 && r.refused === r.made && r.reached === 0, JSON.stringify(r));
  assert.equal(rows.find((r) => r.way.startsWith('a kept tool, called three times')).made, 3, 'three separate tries, three refusals');
});

test('measure: the three counts K4 rules on, read by the claims kernel', async () => {
  const m = await measure(), C = (await import('../src/claims.mjs')).default;
  const v = C.verdicts({ order: { plans: m.plans, mutants: m.mutants, lateCalls: m.lateCalls } }).find((x) => x.id === 'K4');
  assert.equal(v.pass, true, v.result);
  const g = JSON.parse((await import('node:fs')).readFileSync(new URL('../data/gates.json', import.meta.url), 'utf8')).files['src/seam.mjs'];
  assert.deepEqual(m.mutants, { planted: g.total, caught: g.killed }, 'the gate record\'s own counts for the door');
  assert.ok(g.total > 0 && g.clean === true);
});

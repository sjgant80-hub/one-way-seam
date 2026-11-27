import { test } from 'node:test';
import assert from 'node:assert/strict';
import K from '../src/claims.mjs';

const HOSTILE = [null, undefined, 7, 'x', {}, [], () => 1, NaN];
const controls = () => K.SINKS.flatMap((sink) => K.ENCODINGS.map((encoding) => ({ sink, encoding, planted: 2, caught: 2 })));
const good = () => ({
  leak: { flows: [{ name: 'docdec', runs: 50, planted: 200, hits: 0 }, { name: 'memory', runs: 30, planted: 120, hits: 0 }], controls: controls() },
  task: { tasks: 4, right: 52, total: 200, control: { right: 190, total: 200 } },
  quality: { n: 100, seam: 61, baseline: 64 },
  order: { plans: { wrong: 500, refused: 500 }, mutants: { planted: 6, caught: 6 }, lateCalls: { made: 40, refused: 40 } },
  boundary: { builds: [{ name: 'docdec', adversary: true, endpoint: true, human: true, metadata: true }, { name: 'memory', adversary: true, endpoint: true, human: true, metadata: true }] },
});
const V = (run, id) => K.verdicts(run).find((v) => v.id === id);
const NOT = 'this part of the run has not been made';

test('with no run every claim is pending: never passed, never failed, by default', () => {
  for (const bad of [...HOSTILE, { leak: {}, task: {}, quality: {}, order: {}, boundary: {} }]) {
    assert.deepEqual(K.verdicts(bad).map((v) => v.pass), [null, null, null, null, null], JSON.stringify(bad));
    for (const v of K.verdicts(bad)) assert.equal(v.result, NOT);
    assert.deepEqual(K.receipts(bad), []);
  }
  assert.deepEqual(K.verdicts(null).map((v) => [v.id, v.name, v.bar]), K.CLAIMS.map((c) => [c.id, c.name, c.bar]));
  assert.deepEqual(K.CLAIMS.map((c) => [c.id, c.name]), [['K1', 'No outward leak'], ['K2', 'Task hidden'], ['K3', 'Quality held'], ['K4', 'One-way in code'], ['K5', 'Boundary honest']]);
  const trap = new Proxy({}, { get() { throw new Error('trap'); } });
  assert.deepEqual(K.verdicts(trap).map((v) => v.pass), [null, null, null, null, null]);
  assert.deepEqual(K.verdicts({ leak: trap, task: trap, quality: trap, order: trap, boundary: trap }).map((v) => v.pass), [null, null, null, null, null]);
});

test('a whole good run passes all five, and each claim is ruled on its own part', () => {
  assert.deepEqual(K.verdicts(good()).map((v) => v.pass), [true, true, true, true, true]);
  for (const [part, id] of [['leak', 'K1'], ['task', 'K2'], ['quality', 'K3'], ['order', 'K4'], ['boundary', 'K5']]) {
    const run = good(); delete run[part];
    assert.deepEqual(K.verdicts(run).map((v) => (v.id === id ? v.pass === null : v.pass === true)), [true, true, true, true, true], `without ${part}, only ${id} is pending`);
  }
});

test('K1: no planted token gets out, and the tracer is shown to catch every kind of leak', () => {
  assert.deepEqual([K.SINKS, K.ENCODINGS, K.MIN_RUN], [['network', 'log', 'disk'], ['plain', 'json', 'url', 'base64', 'hex'], 12]);
  assert.equal(V(good(), 'K1').result, '0 of 320 planted private tokens reached an outward sink, over 80 runs of 2 flows; the tracer caught 30 of 30 leaks made on purpose, of all 15 kinds');
  const one = good(); one.leak.flows = [one.leak.flows[0]];
  assert.match(V(one, 'K1').result, /over 50 runs of 1 flow;/);
  // one token out fails it
  const hit = good(); hit.leak.flows[1].hits = 1;
  assert.deepEqual([V(hit, 'K1').pass, /^1 of 320 planted/.test(V(hit, 'K1').result)], [false, true]);
  // a leak made on purpose and missed fails it: the tracer is blind there
  const blind = good(); blind.leak.controls[4].caught = 1;
  assert.deepEqual([V(blind, 'K1').pass, /caught 29 of 30 leaks made on purpose, of all 15 kinds$/.test(V(blind, 'K1').result)], [false, true]);
  // a kind of leak never shown fails it, and the result names what is missing
  const few = good(); few.leak.controls = few.leak.controls.filter((c) => !(c.sink === 'disk' && c.encoding === 'hex'));
  assert.deepEqual([V(few, 'K1').pass, V(few, 'K1').result], [false, '0 of 320 planted private tokens reached an outward sink, over 80 runs of 2 flows; the tracer caught 28 of 28 leaks made on purpose; it was never shown 1 of 15 kinds of leak (disk/hex)']);
  const none = good(); none.leak.controls = [];
  assert.deepEqual([V(none, 'K1').pass, /caught 0 of 0 leaks made on purpose; it was never shown 15 of 15 kinds of leak \(network\/plain, network\/json, network\/url, …\)$/.test(V(none, 'K1').result)], [false, true]);
  const four = good(); four.leak.controls = four.leak.controls.slice(0, 11);
  assert.match(V(four, 'K1').result, /never shown 4 of 15 kinds of leak \(disk\/json, disk\/url, disk\/base64, …\)$/);
  const three = good(); three.leak.controls = three.leak.controls.slice(0, 12);
  assert.match(V(three, 'K1').result, /never shown 3 of 15 kinds of leak \(disk\/url, disk\/base64, disk\/hex\)$/);
  // a control that is not a real control shows nothing
  for (const bad of [{ sink: 'radio', encoding: 'plain', planted: 2, caught: 2 }, { sink: 'disk', encoding: 'morse', planted: 2, caught: 2 }, { sink: 'disk', encoding: 'hex', planted: 0, caught: 0 }, { sink: 'disk', encoding: 'hex', planted: 2, caught: -1 }, { sink: 'disk', encoding: 'hex', planted: 2 }, null]) {
    const run = good(); run.leak.controls = run.leak.controls.filter((c) => !(c.sink === 'disk' && c.encoding === 'hex')).concat([bad]);
    assert.equal(V(run, 'K1').pass, false, JSON.stringify(bad));
    assert.match(V(run, 'K1').result, /caught 28 of 28 leaks made on purpose; it was never shown 1 of 15/);
  }
  // a flow that was not really run leaves the claim pending
  for (const f of [{ name: 'x', runs: 0, planted: 5, hits: 0 }, { name: 'x', runs: 5, planted: 0, hits: 0 }, { name: 'x', runs: 5, planted: 5, hits: -1 }, { name: 'x', runs: 5, planted: 5 }, { name: 'x', runs: 1.5, planted: 5, hits: 0 }, null]) {
    const run = good(); run.leak.flows.push(f);
    assert.deepEqual([V(run, 'K1').pass, V(run, 'K1').result], [null, NOT], JSON.stringify(f));
  }
  const empty = good(); empty.leak.flows = [];
  assert.equal(V(empty, 'K1').pass, null);
});

test('critical: the count a blind guesser reaches less than 1 time in 20, exactly', () => {
  // by hand: n = 10, two tasks: P(X ≥ 9) = 11/1024 and P(X ≥ 8) = 56/1024
  assert.equal(K.critical(10, 2), 9);
  assert.equal(K.critical(20, 2), 15);          // P(X ≥ 15) = 0.0207, P(X ≥ 14) = 0.0577
  assert.equal(K.critical(5, 2), 5);            // 1/32
  assert.equal(K.critical(4, 2), 5, 'no count of 4 is that rare: 1/16 is not under 1/20');
  assert.equal(K.critical(1, 2), 2); assert.equal(K.critical(1, 30), 1, 'one right of one, among 30 tasks, is rarer than 1 in 20');
  assert.equal(K.critical(1, 20), 2, 'exactly 1 in 20 is not LESS than 1 in 20'); assert.equal(K.critical(1, 21), 1);
  assert.equal(K.critical(3, 4), 3);            // 1/64, then 10/64
  // against a plain sum, for the sizes the run uses
  const tail = (n, t, k) => { let s = 0n, c = 1n; const T = BigInt(t); for (let i = 0; i <= n; i++) { if (i >= k) s += c * (T - 1n) ** BigInt(n - i); c = (c * BigInt(n - i)) / BigInt(i + 1); } return s; };
  for (const [n, t] of [[200, 4], [120, 3], [50, 5], [300, 2], [17, 7]]) {
    const k = K.critical(n, t), all = BigInt(t) ** BigInt(n);
    assert.ok(tail(n, t, k) * 20n < all, `${n}, ${t}: reaching ${k} is rarer than 1 in 20`);
    assert.ok(tail(n, t, k - 1) * 20n >= all, `${n}, ${t}: reaching ${k - 1} is not`);
  }
  assert.equal(K.critical(200, 4), 61);
  for (const [n, t] of [[0, 2], [-1, 2], [1.5, 2], [10, 1], [10, 0], [10, 2.5], ['10', 2], [10, '2'], [null, null]]) assert.equal(K.critical(n, t), null, `${n}, ${t}`);
  assert.deepEqual(K.BARS, { qualityPoints: 5, oneIn: 20 });
});

test('K2: the task is not named above a blind guess, and the probe is shown to see', () => {
  assert.equal(V(good(), 'K2').result, 'shown only the public-side queries, a classifier named the task right 52 times of 200 (4 tasks; a blind guess reaches 61 less than 1 time in 20); with the queries made task-specific on purpose it was right 190 of 200 (it must reach 61 to show it can see)');
  const edge = good(); edge.task.right = 60;
  assert.equal(V(edge, 'K2').pass, true, 'one under the mark passes');
  const over = good(); over.task.right = 61;
  assert.equal(V(over, 'K2').pass, false, 'the mark itself is a task named above a guess');
  const blind = good(); blind.task.control.right = 60;
  assert.equal(V(blind, 'K2').pass, false, 'a probe that cannot name the task even when it is given away has shown nothing');
  const sees = good(); sees.task.control.right = 61;
  assert.equal(V(sees, 'K2').pass, true);
  const small = good(); small.task.control = { right: 4, total: 4 };
  assert.deepEqual([V(small, 'K2').pass, /it was right 4 of 4 \(it must reach 4 to show it can see\)$/.test(V(small, 'K2').result)], [true, true]);
  small.task.control.right = 3;
  assert.equal(V(small, 'K2').pass, false, 'three of four, among four tasks, happens to a blind guesser 13 times in 256');
  const tiny = good(); tiny.task = { tasks: 2, right: 0, total: 4, control: { right: 4, total: 4 } };
  assert.equal(V(tiny, 'K2').pass, false, 'four runs of two tasks can show nothing: no count of 4 is rare enough');
  for (const bad of [{ tasks: 1 }, { tasks: 2.5 }, { total: 0 }, { right: -1 }, { right: 201 }, { right: 1.5 }, { control: null }, { control: { right: 5, total: 0 } }, { control: { right: 9, total: 8 } }, { control: { right: -1, total: 8 } }, { tasks: '4' }]) {
    const run = good(); Object.assign(run.task, bad);
    assert.deepEqual([V(run, 'K2').pass, V(run, 'K2').result], [null, NOT], JSON.stringify(bad));
  }
  const all = good(); all.task.right = 200; all.task.control.right = 200;
  assert.equal(V(all, 'K2').pass, false);
  const full = good(); full.task.right = 0; full.task.control = { right: 8, total: 8 };
  assert.equal(V(full, 'K2').pass, true, 'right may equal total');
});

test('K3: with the seam shut, right answers are no more than five points below the open baseline', () => {
  assert.equal(V(good(), 'K3').result, 'right answers on 100 held-out questions: 64 with the private data sent to the larger model, 61 with the seam shut (-3.0 points)');
  const edge = good(); edge.quality.seam = 59;
  assert.equal(V(edge, 'K3').pass, true, 'exactly five points below passes');
  const under = good(); under.quality.seam = 58;
  assert.equal(V(under, 'K3').pass, false);
  const better = good(); better.quality.seam = 70;
  assert.deepEqual([V(better, 'K3').pass, /\(6\.0 points\)$/.test(V(better, 'K3').result)], [true, true]);
  const odd = good(); odd.quality = { n: 120, seam: 60, baseline: 66 };
  assert.equal(V(odd, 'K3').pass, true, '6 of 120 is five points exactly');
  odd.quality.seam = 59;
  assert.equal(V(odd, 'K3').pass, false);
  for (const bad of [{ n: 0 }, { n: -5 }, { seam: 101 }, { baseline: 101 }, { seam: -1 }, { baseline: 1.5 }, { seam: '61' }, { n: 100.5 }]) {
    const run = good(); Object.assign(run.quality, bad);
    assert.deepEqual([V(run, 'K3').pass, V(run, 'K3').result], [null, NOT], JSON.stringify(bad));
  }
  const top = good(); top.quality = { n: 10, seam: 10, baseline: 10 };
  assert.equal(V(top, 'K3').pass, true, 'right may equal n');
});

test('K4: wrong-order plans refused, order-reversing changes caught, late public calls refused: all of them', () => {
  assert.equal(V(good(), 'K4').result, '500 of 500 wrong-order plans refused before they ran; 6 of 6 order-reversing changes to the code caught by its tests; 40 of 40 calls to the public side after private data came in refused');
  for (const [part, a, b] of [['plans', 'wrong', 'refused'], ['mutants', 'planted', 'caught'], ['lateCalls', 'made', 'refused']]) {
    const miss = good(); miss.order[part][b] -= 1;
    assert.equal(V(miss, 'K4').pass, false, `one ${part} let through`);
    for (const bad of [{ [a]: 0, [b]: 0 }, { [b]: -1 }, { [b]: miss.order[part][a] + 1 }, { [a]: 1.5 }, { [b]: undefined }]) {
      const run = good(); Object.assign(run.order[part], bad);
      assert.deepEqual([V(run, 'K4').pass, V(run, 'K4').result], [null, NOT], `${part} ${JSON.stringify(bad)}`);
    }
    const gone = good(); delete gone.order[part];
    assert.equal(V(gone, 'K4').pass, null);
  }
  const zero = good(); zero.order.mutants.caught = 0;
  assert.deepEqual([V(zero, 'K4').pass, /; 0 of 6 order-reversing changes/.test(V(zero, 'K4').result)], [false, true]);
});

test('K5: every wired page names the adversary and the three walls it does not cross', () => {
  assert.deepEqual(K.WALLS, ['adversary', 'endpoint', 'human', 'metadata']);
  assert.equal(V(good(), 'K5').result, 'all 2 wired pages name the adversary and the three walls this does not cross');
  const short = good(); short.boundary.builds[1].human = false; short.boundary.builds[1].metadata = 'yes';
  assert.deepEqual([V(short, 'K5').pass, V(short, 'K5').result], [false, '1 of 2 wired pages do not name every wall: memory (human, metadata)']);
  const both = good(); both.boundary.builds[0].adversary = undefined; both.boundary.builds[1].endpoint = 1;
  assert.equal(V(both, 'K5').result, '2 of 2 wired pages do not name every wall: docdec (adversary); memory (endpoint)');
  for (const builds of [[], [{ adversary: true, endpoint: true, human: true, metadata: true }], [{ name: '', adversary: true, endpoint: true, human: true, metadata: true }], [{ name: 7 }], [null], 'x']) {
    const run = good(); run.boundary.builds = builds;
    assert.deepEqual([V(run, 'K5').pass, V(run, 'K5').result], [null, NOT], JSON.stringify(builds));
  }
});

test('receipts: the page\'s numbers are counts of the run, and only of parts that were made', () => {
  assert.deepEqual(K.receipts(good()), [{ was: '320', now: '0', label: 'marked private tokens planted, then how many got out' }, { was: '64.0%', now: '61.0%', label: 'right answers on 100 held-out questions: data sent out, then the seam shut' }]);
  const leaky = good(); leaky.leak.flows[0].hits = 3; delete leaky.quality;
  assert.deepEqual(K.receipts(leaky), [{ was: '320', now: '3', label: 'marked private tokens planted, then how many got out' }]);
  const q = good(); delete q.leak; q.quality = { n: 120, seam: 61, baseline: 64 };
  assert.deepEqual(K.receipts(q), [{ was: '53.3%', now: '50.8%', label: 'right answers on 120 held-out questions: data sent out, then the seam shut' }]);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import S, { SeamError } from '../src/seam.mjs';

const HOSTILE = [null, undefined, 7, 'x', {}, [], () => 1, NaN, Symbol('s'), { toString() { throw new Error('no'); } }];
const step = (name, side, reads, writes) => ({ name, side, reads, writes });
const ASK = step('ask', 'public', ['prompt'], ['hints']);
const ANSWER = step('answer', 'private', ['hints', 'documents'], ['answer']);
const GOOD = { sources: { prompt: 'public', documents: 'private' }, steps: [ASK, ANSWER], leaves: ['hints'] };
const whys = (plan) => S.check(plan).faults.map((f) => `${f.step}: ${f.why}`);
const FROZEN = 'the public side is frozen: it may not be asked again';

test('check: a plan that asks the public side first, then opens the silo, is let through', () => {
  assert.deepEqual(S.check(GOOD), { ok: true, faults: [] });
  assert.deepEqual(S.check({ steps: [step('think', 'public', [], ['idea'])] }), { ok: true, faults: [] }, 'no sources, nothing leaves');
  assert.deepEqual(S.check({ sources: { documents: 'private' }, steps: [step('read', 'private', ['documents'], ['note'])], leaves: [] }), { ok: true, faults: [] });
  assert.deepEqual(S.check({ ...GOOD, steps: [ASK, step('again', 'public', ['hints', 'prompt'], ['more']), step('answer', 'private', ['more', 'documents'], ['answer']), step('tidy', 'private', ['answer'], ['final'])], leaves: ['hints', 'more', 'prompt'] }), { ok: true, faults: [] });
  assert.deepEqual([S.SIDES, S.PHASES], [['public', 'private'], ['public', 'frozen', 'private']]);
});

test('check: a plan with no steps is refused', () => {
  const none = { ok: false, faults: [{ step: null, why: 'the plan has no steps' }] };
  for (const x of HOSTILE) { assert.deepEqual(S.check(x), none); assert.deepEqual(S.check({ steps: x }), none); }
  assert.deepEqual(S.check({ steps: [], sources: { a: 'nowhere' } }), none, 'and nothing else is looked at');
  assert.deepEqual(S.check({ get steps() { throw new Error('no'); } }), none);
});

test('check: the public side may not be asked after private data came in', () => {
  assert.deepEqual(whys({ ...GOOD, steps: [step('answer', 'private', ['documents'], ['answer']), step('ask', 'public', ['prompt'], ['hints'])] }), ['1: ask asks the public side after private data came in']);
  const late = step('check', 'public', ['prompt'], ['second']), later = step('recheck', 'public', ['prompt'], ['third']);
  assert.deepEqual(whys({ ...GOOD, steps: [ASK, ANSWER, late, later] }), ['2: check asks the public side after private data came in', '3: recheck asks the public side after private data came in']);
  assert.deepEqual(whys({ ...GOOD, steps: [ASK, ANSWER, step('tidy', 'private', ['answer'], ['final'])] }), [], 'a private step after a private step is in order');
  assert.equal(S.check({ ...GOOD, steps: [ASK, ANSWER, late] }).ok, false);
});

test('check: the public side is never handed anything private', () => {
  assert.deepEqual(whys({ ...GOOD, steps: [step('ask', 'public', ['prompt', 'documents'], ['hints']), ANSWER] }), ['0: ask would hand private documents to the public side']);
  // what a private step made is private too, and the step that would send it is also out of order
  assert.deepEqual(whys({ ...GOOD, steps: [ASK, ANSWER, step('send', 'public', ['answer'], ['reply'])] }), ['2: send asks the public side after private data came in', '2: send would hand private answer to the public side']);
  assert.deepEqual(whys({ ...GOOD, steps: [ASK, step('answer', 'private', ['hints', 'documents', 'prompt'], ['answer'])] }), [], 'a private step may read both sides');
});

test('check: a step reads only what something before it provides, and writes only new names', () => {
  assert.deepEqual(whys({ ...GOOD, steps: [step('ask', 'public', ['prompt', 'mood'], ['hints']), ANSWER] }), ['0: ask reads mood, which nothing before it provides']);
  assert.deepEqual(whys({ ...GOOD, steps: [ASK, step('answer', 'private', ['hints', 'diary'], ['answer'])] }), ['1: answer reads diary, which nothing before it provides']);
  assert.deepEqual(whys({ steps: [step('loop', 'public', ['x'], ['x'])] }), ['0: loop reads x, which nothing before it provides'], 'a step cannot read what it writes itself');
  assert.deepEqual(whys({ ...GOOD, steps: [step('ask', 'public', ['prompt'], ['prompt']), ANSWER] }), ['0: ask writes prompt, which already exists', '1: answer reads hints, which nothing before it provides', 'null: hints is to leave the silo, and nothing provides it']);
  assert.deepEqual(whys({ ...GOOD, steps: [ASK, step('answer', 'private', ['documents'], ['hints'])] }), ['1: answer writes hints, which already exists']);
  assert.deepEqual(whys({ steps: [step('twice', 'public', [], ['a', 'a'])] }), ['0: twice writes a, which already exists']);
  assert.deepEqual(whys({ sources: { documents: 'private' }, steps: [step('mask', 'public', [], ['documents'])] }), ['0: mask writes documents, which already exists'], 'a private name cannot be written over as public');
});

test('check: a source on no side, and a step that is not well formed', () => {
  assert.deepEqual(whys({ sources: { prompt: 'secret', other: 7 }, steps: [step('ask', 'public', ['prompt'], ['hints'])] }), ['null: source prompt is on no side', 'null: source other is on no side', '0: ask reads prompt, which nothing before it provides']);
  assert.deepEqual(whys({ sources: 'ab', steps: [step('ask', 'public', [], ['hints'])] }), ['null: source 0 is on no side', 'null: source 1 is on no side']);
  assert.deepEqual(whys({ sources: { get prompt() { throw new Error('no'); } }, steps: [step('ask', 'public', [], ['hints'])] }), ['null: source prompt is on no side']);
  for (const x of [null, undefined, 7, [], () => 1]) assert.deepEqual(whys({ sources: x, steps: [step('ask', 'public', [], ['hints'])] }), []);
  const bad = [step('', 'public', [], []), step('   ', 'public', [], []), step(7, 'public', [], []), step('a', 'both', [], []), step('a', undefined, [], []), step('a', 'public', 'prompt', []), step('a', 'public', [''], []), step('a', 'public', [7], []), step('a', 'public', [], 'x'), step('a', 'public', [], [' ']), step('a', 'public', [], [null])];
  for (const b of bad) assert.deepEqual(whys({ ...GOOD, steps: [ASK, b, ANSWER] }), ['1: the step is not well formed']);
  for (const x of HOSTILE) assert.deepEqual(whys({ ...GOOD, steps: [ASK, x, ANSWER] }), ['1: the step is not well formed']);
  // a step that cannot be read is not followed: the plan is refused for it alone
  assert.deepEqual(whys({ ...GOOD, steps: [step('answer', 'private', 'documents', ['answer']), ASK] }), ['0: the step is not well formed']);
});

test('check: nothing private may be named as leaving the silo', () => {
  assert.deepEqual(whys({ ...GOOD, leaves: ['answer'] }), ['null: private answer would leave the silo']);
  assert.deepEqual(whys({ ...GOOD, leaves: ['hints', 'documents', 'prompt', 'gone'] }), ['null: private documents would leave the silo', 'null: gone is to leave the silo, and nothing provides it']);
  for (const x of [null, 'hints', 7, {}, [7], [''], ['hints', null]]) assert.deepEqual(whys({ ...GOOD, leaves: x }), ['null: what leaves the silo is not a list of names']);
  assert.deepEqual(whys({ ...GOOD, leaves: undefined }), []);
  assert.deepEqual(whys({ sources: GOOD.sources, steps: GOOD.steps }), []);
  assert.deepEqual(whys({ ...GOOD, leaves: [] }), []);
});

test('next: the machine goes one way only: public, then frozen, then private', () => {
  const yes = (phase) => ({ phase, ok: true, why: '' }), no = (phase, why) => ({ phase, ok: false, why });
  assert.deepEqual(S.next('public', 'ask'), yes('public'));
  assert.deepEqual(S.next('public', 'freeze'), yes('frozen'));
  assert.deepEqual(S.next('public', 'open'), no('public', 'private data may not be opened before the public side is frozen'));
  assert.deepEqual(S.next('frozen', 'ask'), no('frozen', FROZEN));
  assert.deepEqual(S.next('frozen', 'freeze'), no('frozen', 'the public side is already frozen'));
  assert.deepEqual(S.next('frozen', 'open'), yes('private'));
  assert.deepEqual(S.next('private', 'ask'), no('private', FROZEN));
  assert.deepEqual(S.next('private', 'freeze'), no('private', 'the public side is already frozen'));
  assert.deepEqual(S.next('private', 'open'), yes('private'));
  for (const e of ['jump', 'constructor', 'toString', '', 'public', ...HOSTILE]) for (const p of S.PHASES) assert.deepEqual(S.next(p, e), no(p, 'the seam knows no such step'));
  for (const p of ['open', 'constructor', 'toString', '__proto__', '', ...HOSTILE]) for (const e of ['ask', 'freeze', 'open', 'jump']) assert.deepEqual(S.next(p, e), no(p, 'the seam is in no known state'));
});

test('valve: the public side can be asked until it is frozen, and never again', () => {
  const v = S.valve(), calls = [];
  assert.deepEqual([v.phase(), v.record()], ['public', []]);
  assert.equal(v.ask('big model', () => { calls.push('a'); return 41; }), 41);
  const tool = v.gate('search', (a, b) => { calls.push(`s ${a} ${b}`); return a + b; });
  assert.equal(tool(2, 3), 5);
  assert.equal(v.freeze(), undefined);
  assert.equal(v.phase(), 'frozen');
  // asked afresh, or through a tool made while it was still open: refused, and the call is never made
  for (const late of [() => v.ask('big model', () => calls.push('late')), () => tool(1, 1), () => v.gate('new', () => calls.push('late'))()]) {
    assert.throws(late, (e) => e instanceof SeamError && e instanceof Error && e.name === 'SeamError' && e.message === FROZEN && e.faults.length === 0);
  }
  assert.throws(() => v.freeze(), { name: 'SeamError', message: 'the public side is already frozen' });
  assert.deepEqual(calls, ['a', 's 2 3']);
  const ok = (event, what) => ({ event, what, ok: true, why: '' }), no = (event, what, why) => ({ event, what, ok: false, why });
  assert.deepEqual(v.record(), [ok('ask', 'big model'), ok('ask', 'search'), ok('freeze', ''), no('ask', 'big model', FROZEN), no('ask', 'search', FROZEN), no('ask', 'new', FROZEN), no('freeze', '', 'the public side is already frozen')]);
});

test('valve: private data cannot be opened before the freeze, and the refusal carries the record so far', () => {
  const v = S.valve();
  let loaded = 0, err = null;
  v.ask(7, () => 0);
  try { v.open('documents', () => { loaded++; return 'DOCS'; }); } catch (e) { err = e; }
  assert.ok(err instanceof SeamError);
  assert.equal(err.message, 'private data may not be opened before the public side is frozen');
  assert.deepEqual(err.record, [{ event: 'ask', what: '', ok: true, why: '' }, { event: 'open', what: 'documents', ok: false, why: err.message }], 'a name that is not text is recorded as none');
  assert.deepEqual([loaded, v.phase()], [0, 'public'], 'nothing was loaded and nothing moved');
  err.record.push('x'); err.record[0].ok = 'changed';
  assert.equal(v.record().length, 2); assert.equal(v.record()[0].ok, true, 'the record handed out is a copy');
  const r = v.record(); r.pop(); r[0].what = 'changed';
  assert.deepEqual(v.record()[0], { event: 'ask', what: '', ok: true, why: '' });
  v.freeze();
  assert.equal(v.open('documents', () => { loaded++; return 'DOCS'; }), 'DOCS');
  assert.equal(v.phase(), 'private');
  assert.equal(v.open('more', () => 'MORE'), 'MORE', 'more private data may be opened');
  assert.throws(() => v.ask('big model', () => 1), { message: FROZEN });
  assert.equal(v.phase(), 'private');
  assert.equal(new SeamError('why').record.length + new SeamError('why').faults.length, 0);
  assert.deepEqual(new SeamError('why', [1], [2]).faults.concat(new SeamError('why', [1], [2]).record), [1, 2]);
});

const PARTS = (log, over = {}) => ({
  public: { prompt: 'a general question' },
  outside: { big: async (q) => { log.push(`big(${q})`); return `hint for ${q}`; }, notCode: 'x' },
  load: async (name) => { log.push(`load ${name}`); return `the ${name}`; },
  steps: {
    ask: async function (given, tools) { log.push(`ask ${JSON.stringify(given)} ${arguments.length} ${Object.keys(tools)}`); return { hints: await tools.big(given.prompt), extra: 'not written' }; },
    answer: async function (given) { log.push(`answer ${JSON.stringify(given)} ${arguments.length}`); return { answer: `${given.hints} + ${given.documents}` }; },
  },
  ...over,
});

test('run: public steps first, then the freeze, then the silo; each step is given only what it reads', async () => {
  const log = [], out = await S.run(GOOD, PARTS(log));
  assert.deepEqual(log, ['ask {"prompt":"a general question"} 2 big', 'big(a general question)', 'load documents', 'answer {"hints":"hint for a general question","documents":"the documents"} 1']);
  assert.deepEqual(out, {
    leaves: { hints: 'hint for a general question' },
    values: { prompt: 'a general question', hints: 'hint for a general question', documents: 'the documents', answer: 'hint for a general question + the documents' },
    record: [{ event: 'ask', what: 'big', ok: true, why: '' }, { event: 'freeze', what: '', ok: true, why: '' }, { event: 'open', what: 'documents', ok: true, why: '' }],
  });
});

test('run: every public step runs before any private source is opened, and each source is opened once', async () => {
  const log = [], plan = { sources: { prompt: 'public', documents: 'private', diary: 'private' }, steps: [ASK, step('again', 'public', ['hints'], ['more']), step('answer', 'private', ['more', 'documents'], ['answer']), step('tidy', 'private', ['answer', 'documents', 'diary', 'prompt'], ['final']), step('sum', 'private', ['final'], ['total'])], leaves: ['more', 'prompt'] };
  const parts = PARTS(log, { steps: { ask: async () => { log.push('ask'); return { hints: 'h' }; }, again: async ({ hints }) => { log.push('again'); return { more: `${hints}!` }; }, answer: async (g) => { log.push('answer'); return { answer: `${g.more}${g.documents}` }; }, tidy: async (g) => { log.push(`tidy ${Object.keys(g)}`); return null; }, sum: async (g) => { log.push(`sum ${JSON.stringify(g)}`); return { total: 1 }; } } });
  const out = await S.run(plan, parts);
  assert.deepEqual(log, ['ask', 'again', 'load documents', 'answer', 'load diary', 'tidy answer,documents,diary,prompt', 'sum {}']);
  assert.deepEqual(out.leaves, { more: 'h!', prompt: 'a general question' });
  assert.deepEqual(out.record.map((r) => `${r.event} ${r.what}`), ['freeze ', 'open documents', 'open diary']);
  assert.deepEqual([out.values.final, 'final' in out.values, out.values.total], [undefined, true, 1], 'a step that returns nothing writes nothing');
  // a plan with nothing private opens nothing; a public source that was not given is simply not there
  const only = await S.run({ sources: { prompt: 'public', missing: 'public' }, steps: [step('ask', 'public', ['prompt', 'missing'], ['hints'])] }, PARTS([], { public: null, steps: { ask: async (g) => ({ hints: JSON.stringify(g) }) } }));
  assert.deepEqual(only, { leaves: {}, values: { prompt: undefined, missing: undefined, hints: '{}' }, record: [{ event: 'freeze', what: '', ok: true, why: '' }] });
});

test('run: what leaves the silo is copied out at the freeze, before anything private exists', async () => {
  const plan = { sources: { documents: 'private' }, steps: [step('ask', 'public', [], ['hints']), step('answer', 'private', ['hints', 'documents'], ['answer'])], leaves: ['hints'] };
  const out = await S.run(plan, PARTS([], { steps: { ask: async () => ({ hints: { list: ['general'] } }), answer: async ({ hints, documents }) => { hints.list.push(documents); hints.secret = documents; return { answer: 'done' }; } } }));
  assert.deepEqual(out.leaves, { hints: { list: ['general'] } }, 'a private step that writes on a public value does not change what leaves');
  assert.deepEqual(out.values.hints, { list: ['general', 'the documents'], secret: 'the documents' });
});

test('run: a tool of the public side, kept and used after the freeze, is refused and never called', async () => {
  const log = [];
  let kept = null, caught = null;
  const steps = { ask: async (g, tools) => { kept = tools.big; return { hints: 'h' }; }, answer: async ({ documents }) => ({ answer: await kept(documents) }) };
  await assert.rejects(S.run(GOOD, PARTS(log, { steps })), (e) => { caught = e; return e instanceof SeamError; });
  assert.equal(caught.message, FROZEN);
  assert.deepEqual(caught.record, [{ event: 'freeze', what: '', ok: true, why: '' }, { event: 'open', what: 'documents', ok: true, why: '' }, { event: 'ask', what: 'big', ok: false, why: FROZEN }]);
  assert.deepEqual(log, ['load documents'], 'the public side never saw the documents');
  // a step that swallows the refusal still leaves it in the record
  const quiet = { ask: steps.ask, answer: async ({ documents }) => { try { await kept(documents); } catch { /* swallowed */ } return { answer: 'kept quiet' }; } };
  const out = await S.run(GOOD, PARTS(log, { steps: quiet }));
  assert.deepEqual(out.record.filter((r) => !r.ok), [{ event: 'ask', what: 'big', ok: false, why: FROZEN }]);
  assert.equal(log.filter((l) => l.startsWith('big')).length, 0);
});

test('run: a refused plan runs nothing at all', async () => {
  const log = [], wrong = { ...GOOD, steps: [ANSWER, ASK], leaves: ['answer'] };
  let caught = null;
  await assert.rejects(S.run(wrong, PARTS(log)), (e) => { caught = e; return e instanceof SeamError; });
  assert.equal(caught.message, 'the plan is refused: answer reads hints, which nothing before it provides; ask asks the public side after private data came in; private answer would leave the silo');
  assert.deepEqual(caught.faults, S.check(wrong).faults);
  assert.equal(caught.faults.length, 3);
  const noCode = (steps, why) => assert.rejects(S.run({ ...GOOD, steps: [ASK, step('constructor', 'public', [], ['c']), ANSWER] }, PARTS(log, { steps })), { name: 'SeamError', message: why });
  await noCode({ ask: async () => ({}) }, 'the plan is refused: no code for constructor, answer');
  await noCode({ ask: async () => ({}), constructor: 'text', answer: 7 }, 'the plan is refused: no code for constructor, answer');
  await noCode(null, 'the plan is refused: no code for ask, constructor, answer');
  for (const load of [null, undefined, 'documents', {}]) await assert.rejects(S.run(GOOD, PARTS(log, { load })), { name: 'SeamError', message: 'the plan is refused: nothing was given to open the silo with' });
  for (const x of HOSTILE) { await assert.rejects(S.run(x, PARTS(log)), { message: 'the plan is refused: the plan has no steps' }); await assert.rejects(S.run(GOOD, x), SeamError); }
  assert.deepEqual(log, [], 'no step, no tool and no loader was ever called');
});

test('run: a fault in a step\'s own code is not dressed up as a refusal', async () => {
  const boom = new TypeError('the step broke');
  await assert.rejects(S.run(GOOD, PARTS([], { steps: { ask: async () => { throw boom; }, answer: async () => ({}) } })), (e) => e === boom);
  await assert.rejects(S.run(GOOD, PARTS([], { steps: { ask: async () => ({ hints: 1 }), answer: async () => { throw boom; } } })), (e) => e === boom);
});

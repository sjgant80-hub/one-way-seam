import { test } from 'node:test';
import assert from 'node:assert/strict';
import P from '../src/probe.mjs';
import C from '../src/claims.mjs';

const HOSTILE = [null, undefined, 7, 'x', {}, () => 1, NaN, Symbol('s')];
const s = (task, ...queries) => ({ task, queries });
const guesses = (samples) => P.probe(samples).rows.map((r) => `${r.task}>${r.guess}`);

test('words: the words of a text, in lower case', () => {
  assert.deepEqual(P.words('What is the Capital of France? It\'s 2 km, naïve café—日本語.'), ['what', 'is', 'the', 'capital', 'of', 'france', 'it', 's', '2', 'km', 'naïve', 'café', '日本語']);
  assert.deepEqual(P.words(' ... !! '), []);
  for (const x of HOSTILE.filter((h) => h !== 'x')) assert.deepEqual(P.words(x), []);
});

test('probe: queries that give the task away are named right', () => {
  const told = [s('sum', 'add these numbers up'), s('sum', 'what do the numbers add up to'), s('name', 'who is the person in this note'), s('name', 'which person does the note name'), s('date', 'when is the meeting'), s('date', 'on what day is the meeting')];
  assert.deepEqual(P.probe(told), { tasks: 3, right: 6, total: 6, rows: [{ task: 'sum', guess: 'sum' }, { task: 'sum', guess: 'sum' }, { task: 'name', guess: 'name' }, { task: 'name', guess: 'name' }, { task: 'date', guess: 'date' }, { task: 'date', guess: 'date' }] });
  // and the claim's kernel rules on it: 6 of 6 among 3 tasks is far past what a blind guess reaches
  assert.equal(C.critical(6, 3), 5);
  assert.ok(P.probe(told).right >= C.critical(6, 3));
  // it is a simple onlooker, and small words can mislead it: here "is the" pulls a name question towards the dates
  const fooled = told.map((x, i) => (i === 3 ? s('name', 'which person is named') : x));
  assert.deepEqual(guesses(fooled), ['sum>sum', 'sum>sum', 'name>date', 'name>name', 'date>date', 'date>date']);
});

test('probe: queries that are the same for every task tell it nothing, and it names the first task in the alphabet', () => {
  const same = 'Tell me about notes in general.';
  const blind = [s('sum', same), s('name', same), s('date', same), s('sum', same), s('name', same), s('date', same)];
  assert.deepEqual(guesses(blind), ['sum>date', 'name>date', 'date>date', 'sum>date', 'name>date', 'date>date']);
  assert.deepEqual([P.probe(blind).right, P.probe(blind).total, P.probe(blind).tasks], [2, 6, 3]);
  assert.deepEqual(guesses([s('b', 'x'), s('a', 'x'), s('c', 'x'), s('b', 'x'), s('a', 'x'), s('c', 'x')]), ['b>a', 'a>a', 'c>a', 'b>a', 'a>a', 'c>a'], 'whatever order the runs come in');
  assert.deepEqual(guesses([s('b', 'never'), s('a', 'seen'), s('b', 'before'), s('a', 'anywhere')]), ['b>a', 'a>a', 'b>a', 'a>a'], 'no word in common with anything is a tie too');
});

test('probe: a run is never used to learn its own task', () => {
  // the third run's word "x" is shown elsewhere only under task a: knowing nothing of itself, the onlooker says a
  assert.deepEqual(guesses([s('a', 'x'), s('a', 'q'), s('b', 'x'), s('b', 'r')]), ['a>b', 'a>a', 'b>a', 'b>a']);
  // a task shown by one run only cannot be learned for that run at all, and loses to any likeness
  assert.deepEqual(guesses([s('a', 'x'), s('b', 'x'), s('b', 'x')]), ['a>b', 'b>a', 'b>a']);
  assert.deepEqual(guesses([s('a', 'x')]), ['a>a'], 'alone, it is named by the tie rule');
});

test('probe: likeness is the cosine, not how many words a task has', () => {
  // task a has seen "red" once among a hundred other words; task b has seen only "red"
  const many = `red ${'blue '.repeat(100)}`;
  assert.deepEqual(guesses([s('a', many), s('a', many), s('b', 'red'), s('b', 'red'), s('b', 'red')]).slice(2), ['b>b', 'b>b', 'b>b']);
  // squared on top: against "x y z", a task that knows x, y, z and w (9/4) is more like it than one that knows x alone (1/1)
  assert.deepEqual(guesses([s('q', 'x y z'), s('a', 'x'), s('b', 'x y z w')])[0], 'q>b');
  // a word said twice counts twice: "x x y" is more like a task that says x twice than one that says y twice
  assert.deepEqual(guesses([s('q', 'x x y'), s('a', 'y y x'), s('b', 'x x y')])[0], 'q>b');
  assert.deepEqual(guesses([s('q', 'x x y'), s('b', 'y y x'), s('a', 'x x y')])[0], 'q>a');
  // several queries in one run are read together
  assert.deepEqual(guesses([s('q', 'x', 'y'), s('a', 'x', 'y'), s('b', 'x')])[0], 'q>a');
  assert.deepEqual(guesses([s('q', 'x', 'y'), s('b', 'x', 'y'), s('a', 'x')])[0], 'q>b');
});

test('probe: anything that is not a run is left out, and nothing throws', () => {
  const none = { tasks: 0, right: 0, total: 0, rows: [] };
  for (const x of HOSTILE) { assert.deepEqual(P.probe(x), none); assert.deepEqual(P.probe([x, { task: 7, queries: ['x'] }, { queries: ['x'] }]), none); }
  assert.deepEqual(P.probe([s('a', 'x'), null, { task: 'a', queries: 'x' }, { task: 'a', queries: [7, null, 'x'] }, { task: 'b' }]), { tasks: 2, right: 3, total: 4, rows: [{ task: 'a', guess: 'a' }, { task: 'a', guess: 'a' }, { task: 'a', guess: 'a' }, { task: 'b', guess: 'a' }] });
  assert.deepEqual(P.probe([{ get task() { throw new Error('no'); }, queries: ['x'] }]), none);
});

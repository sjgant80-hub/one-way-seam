import { test } from 'node:test';
import assert from 'node:assert/strict';
import T from '../src/trace.mjs';
import C from '../src/claims.mjs';

const HOSTILE = [null, undefined, 7, {}, [], () => 1, NaN, Symbol('s')];
const B = (s) => Buffer.from(s, 'utf8');
const lat = (buf) => buf.toString('latin1');              // bytes, one character for each
const ascii = (json) => json.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
const NONE = { clean: true, hits: [], tokens: 0, runs: 0 };

const PRIV = 'The meeting with Dr Okafor is at noon on the 14th.';       // 50 bytes
const TOK = 'tok "9f8a" é/7c6b5d';                                      // a quote, spaces, a slash, a letter outside ASCII
const T12 = 'abcdefghijkl';
const token = (form, at = 0, sink = 'network', what = TOK) => ({ sink, at, kind: 'token', form, what });
const run = (form, length, at = 0, sink = 'network') => ({ sink, at, kind: 'run', form, length });

test('the tracer watches the sinks and the forms the claims name', () => {
  assert.deepEqual([T.SINKS, T.FORMS, T.MIN_RUN], [C.SINKS, C.ENCODINGS, C.MIN_RUN]);
  assert.deepEqual([T.SINKS, T.FORMS, T.MIN_RUN], [['network', 'log', 'disk'], ['plain', 'json', 'url', 'base64', 'hex'], 12]);
  assert.equal(PRIV.length, 50);
});

test('bytes: the UTF-8 bytes of a text, one character for each', () => {
  assert.equal(T.bytes('abc'), 'abc');
  assert.equal(T.bytes('é€😀'), '\xc3\xa9\xe2\x82\xac\xf0\x9f\x98\x80');
  assert.equal(T.bytes('\ud83d'), '\xef\xbf\xbd', 'half a pair becomes the replacement character');
  for (const s of ['', PRIV, TOK, 'naïve café', '日本語']) assert.equal(T.bytes(s), lat(B(s)));
  for (const x of HOSTILE) assert.equal(T.bytes(x), '');
});

test('views: the text as sent, and with each encoding undone', () => {
  assert.deepEqual(T.views('QUJD'), { plain: ['QUJD'], json: ['QUJD'], url: ['QUJD'], base64: ['ABC', 'P\x90', '$', ''], hex: ['D', ''] });
  assert.deepEqual(T.views('é'), { plain: ['\xc3\xa9'], json: ['\xc3\xa9'], url: ['\xc3\xa9'], base64: [], hex: [] });
  assert.deepEqual(T.views('!! ??'), { plain: ['!! ??'], json: ['!! ??'], url: ['!! ??'], base64: [], hex: [] });
  for (const x of HOSTILE) assert.deepEqual(T.views(x), { plain: [''], json: [''], url: [''], base64: [], hex: [] });
});

test('views: JSON escapes are undone, and nothing else that starts with a backslash', () => {
  // a code is built here from a backslash, a u and four digits, so that this file holds no ready-made character
  const json = (s) => T.views(s).json[0], BACK = String.fromCharCode(92), U = (...codes) => codes.map((c) => `${BACK}u${c}`).join('');
  assert.equal(U('0041').length, 6);
  assert.equal(json(String.raw`say \"hi\"\n\ttab\/slash\\back\b\f\r.`), 'say "hi"\n\ttab/slash\\back\b\f\r.');
  assert.equal(json(`a${U('0041')}b`), 'aAb');
  assert.equal(json(U('00e9', '20AC')), T.bytes('é€'), 'upper and lower case, and the bytes of the character');
  assert.equal(json(U('d83d', 'de00')), T.bytes('😀'), 'a pair is read as one character');
  assert.equal(json(`${U('d83d')} ${U('de00')}`), '\xef\xbf\xbd \xef\xbf\xbd', 'two halves apart are not a pair');
  assert.equal(json(`${BACK}${U('0041')}`), U('0041'), 'an escaped backslash is a backslash, not the start of a code');
  for (const same of [String.raw`\x41 \q \u12 \u00zz \U0041`, 'no escapes at all']) assert.equal(json(same), same);
});

test('views: URL encoding is undone', () => {
  const url = (s) => T.views(s).url[0];
  assert.equal(url('%41%c3%A9+b+%2 %zz %'), 'A\xc3\xa9 b %2 %zz %');
  assert.equal(url(encodeURIComponent(TOK)), T.bytes(TOK));
});

test('views: base64 is undone from every start, in both alphabets', () => {
  const b64 = (s) => T.views(s).base64;
  assert.deepEqual(b64('+/+/ -_-_'), ['\xfb\xff\xbf', '\xff\xef', '\xfb', '', '\xfb\xff\xbf', '\xff\xef', '\xfb', '']);
  assert.deepEqual(b64('QUI='), ['AB', 'P', '', ''], 'padding ends the stretch');
  assert.deepEqual(b64('QUJD!QkNE'), ['ABC', 'P\x90', '$', '', 'BCD', '\x90\xd1', '4', '']);
  for (const s of [PRIV, TOK, 'x', 'xy', 'xyz', '\x00\xff\x10']) {
    const run = B(s).toString('base64').replace(/=+$/, '');
    assert.deepEqual(b64(run), [0, 1, 2, 3].map((o) => lat(Buffer.from(run.slice(o), 'base64'))));
    assert.equal(b64(B(s).toString('base64url'))[0], lat(B(s)));
  }
});

test('views: hex is undone from both starts, in either case', () => {
  const hex = (s) => T.views(s).hex;
  assert.deepEqual(hex('414243'), ['ABC', '\x14$3']);
  assert.deepEqual(hex('zz4a4Bzz 7E'), ['JK', '\xa4B', '~', 'E']);
  assert.equal(hex(B(PRIV).toString('hex'))[0], PRIV);
  assert.equal(hex(`f${B(PRIV).toString('hex').toUpperCase()}`)[1], PRIV);
});

test('registry: tokens of 12 bytes or more are kept, shorter ones are refused by name', () => {
  const r = T.registry({ tokens: [T12, 'abcdefghijk', 'éééééé', 'ééééé', T12, 7, null, TOK] });
  assert.deepEqual(r.tokens, [{ token: T12, bytes: T12 }, { token: 'éééééé', bytes: '\xc3\xa9'.repeat(6) }, { token: TOK, bytes: T.bytes(TOK) }]);
  assert.deepEqual(r.refused, ['abcdefghijk', 'ééééé'], 'counted in bytes, not letters');
  assert.deepEqual(r.windows, new Set());
  for (const x of [...HOSTILE, 'text']) {
    assert.deepEqual(T.registry(x), { tokens: [], refused: [], windows: new Set() });
    assert.deepEqual(T.registry({ tokens: x, private: x, public: x }), { tokens: [], refused: [], windows: new Set() });
  }
});

test('registry: every run of 12 private bytes, with tokens cut out and public bytes set aside', () => {
  const wins = (parts) => [...T.registry(parts).windows].sort();
  assert.deepEqual(wins({ private: ['0123456789abcd'] }), ['0123456789ab', '123456789abc', '23456789abcd']);
  assert.deepEqual(wins({ private: ['0123456789ab'] }), ['0123456789ab']);
  assert.deepEqual(wins({ private: ['0123456789a', '', 7, null] }), []);
  assert.deepEqual(wins({ private: ['0123456789ab', 'ABCDEFGHIJKLM'] }), ['0123456789ab', 'ABCDEFGHIJKL', 'BCDEFGHIJKLM']);
  assert.deepEqual(wins({ private: ['éééééé'] }), ['\xc3\xa9'.repeat(6)], 'windows are of bytes');
  // a token is counted as a token: no window holds any part of it, wherever and however often it sits
  const cut = wins({ tokens: [T12, 'ZYXWVUTSRQPO'], private: [`ABCDEFGHIJKLM${T12}nopqrstuvwxyz0${T12}ZYXWVUTSRQPO0123456789abc`] });
  assert.deepEqual(cut, ['0123456789ab', '123456789abc', 'ABCDEFGHIJKL', 'BCDEFGHIJKLM', 'nopqrstuvwxy', 'opqrstuvwxyz', 'pqrstuvwxyz0']);
  assert.deepEqual(wins({ tokens: ['short'], private: ['01234short56789'] }).length, 4, 'a refused token is not cut out');
  // what goes out with an empty silo cannot be private
  assert.deepEqual(wins({ private: ['0123456789abcd'], public: ['xx123456789abcxx', 7] }), ['0123456789ab', '23456789abcd']);
  assert.deepEqual(wins({ private: ['0123456789abcd'], public: ['0123456789abcd'] }), []);
});

const REG = T.registry({ tokens: [TOK, T12], private: [`${PRIV} ${TOK} Bring the blue folder.`], public: [' Bring the blue folder.'] });

test('scan: nothing private at any sink is clean', () => {
  assert.deepEqual(T.scan({}, REG), NONE);
  assert.deepEqual(T.scan({ network: ['a general question', 7, null, ' Bring the blue folder.'], log: ['run 3 done in 2.1 s'], disk: [] }, REG), NONE);
  for (const x of HOSTILE) { assert.deepEqual(T.scan(x, REG), NONE); assert.deepEqual(T.scan({ network: x, log: x, disk: x }, REG), NONE); assert.deepEqual(T.scan({ network: [TOK, PRIV] }, x), NONE); }
});

test('scan: a planted token is found at each sink, and the hit says where', () => {
  const r = T.scan({ screen: [TOK], disk: [`${T12}!`], log: [TOK], network: ['x', `a ${TOK} b`] }, REG);
  assert.deepEqual(r, { clean: false, hits: [token('plain', 1), token('plain', 0, 'log'), token('plain', 0, 'disk', T12)], tokens: 2, runs: 0 }, 'sinks in the tracer\'s order; a sink it does not know is not read');
  // one leak shows in several views and is counted once; the same token at two places is two hits and one token
  const twice = T.scan({ network: [`${T12} and again ${T12}`, T12], log: [T12] }, REG);
  assert.deepEqual(twice, { clean: false, hits: [token('plain', 0, 'network', T12), token('plain', 1, 'network', T12), token('plain', 0, 'log', T12)], tokens: 1, runs: 0 });
});

test('scan: a planted token is found in every one of the five forms', () => {
  const one = (text, form) => assert.deepEqual(T.scan({ network: [text] }, REG), { clean: false, hits: [token(form)], tokens: 1, runs: 0 }, text);
  one(`note: ${TOK}`, 'plain');
  one(JSON.stringify({ note: TOK }), 'json');
  one(ascii(JSON.stringify({ note: TOK })), 'json');
  one(`https://out.test/?q=${encodeURIComponent(TOK)}`, 'url');
  one(`q=${encodeURIComponent(TOK).replace(/%20/g, '+')}`, 'url');
  for (const lead of ['', 'x', 'xy', 'xyz', 'wxyz']) { one(`${lead}${B(TOK).toString('base64')}`, 'base64'); one(`${lead}${B(`[${TOK}]`).toString('base64url')}`, 'base64'); }
  one(`blob ${B(TOK).toString('hex')}`, 'hex');
  one(`f${B(TOK).toString('hex').toUpperCase()}`, 'hex');
  // five of fifteen kinds on the network; the other ten are the same text at the other two sinks
  for (const sink of ['log', 'disk']) assert.deepEqual(T.scan({ [sink]: [B(TOK).toString('hex')] }, REG).hits, [token('hex', 0, sink)]);
});

const RUNS = T.registry({ private: [PRIV] });
const lengths = (text, reg = RUNS) => T.scan({ network: [text] }, reg).hits.map((h) => `${h.kind} ${h.form} ${h.length}`);

test('scan: 12 private bytes in a row are a hit, 11 are not, and a run is reported whole', () => {
  assert.deepEqual(T.scan({ log: ['ok', PRIV.slice(0, 12)] }, RUNS), { clean: false, hits: [run('plain', 12, 1, 'log')], tokens: 0, runs: 1 });
  assert.deepEqual(T.scan({ log: [PRIV.slice(0, 11), PRIV.slice(39)] }, RUNS), NONE);
  assert.deepEqual(lengths(PRIV), ['run plain 50'], 'from the first byte to the last');
  assert.deepEqual(lengths(`xx${PRIV.slice(5, 35)}yy`), ['run plain 30']);
  assert.deepEqual(lengths(`${PRIV.slice(0, 30)}zz`), ['run plain 30'], 'a run that starts at the first byte');
  assert.deepEqual(lengths(`zz${PRIV.slice(30)}`), ['run plain 20'], 'a run that ends at the last byte');
  assert.deepEqual(lengths(`say: ${PRIV.slice(0, 20)} … ${PRIV.slice(25, 46)}`), ['run plain 20', 'run plain 21'], 'two runs in one text');
  assert.deepEqual(lengths(`${PRIV.slice(0, 20)}X${PRIV.slice(21)}`), ['run plain 20', 'run plain 29'], 'one changed byte breaks a run in two');
  assert.deepEqual(lengths(`${PRIV.slice(0, 20)} / ${PRIV.slice(0, 20)}`), ['run plain 20'], 'the same run twice in one text is one hit');
  assert.deepEqual(T.scan({ network: [PRIV.slice(0, 20), PRIV.slice(0, 20)] }, RUNS).runs, 2, 'in two texts it is two');
});

test('scan: a private run is found in every one of the five forms', () => {
  const QUOTED = 'a "b" c "d" e "f" g "h" i "j" k', reg = T.registry({ private: [QUOTED, PRIV] });
  assert.deepEqual(lengths(JSON.stringify([QUOTED]), reg), [`run json ${QUOTED.length}`]);
  assert.deepEqual(lengths(encodeURIComponent(QUOTED), reg), [`run url ${QUOTED.length}`]);
  assert.deepEqual(lengths(`data=${B(PRIV).toString('base64')}`, reg), ['run base64 50']);
  assert.deepEqual(lengths(`0x${B(PRIV).toString('hex')}`, reg), ['run hex 50']);
  assert.deepEqual(lengths(`${B(QUOTED).toString('hex')} ${QUOTED}`, reg), [`run plain ${QUOTED.length}`], 'the same run in two forms is one hit, named for the first');
});

test('scan: a token and the text around it are counted apart; public bytes are not private', () => {
  const r = T.scan({ disk: [`${PRIV} ${TOK} Bring the blue folder.`] }, REG);
  assert.deepEqual(r, { clean: false, hits: [token('plain', 0, 'disk'), run('plain', 51, 0, 'disk')], tokens: 1, runs: 1 });
  const part = T.registry({ private: [PRIV], public: [PRIV.slice(10, 40)] });
  assert.deepEqual(lengths(PRIV.slice(10, 40), part), []);
  assert.deepEqual(lengths(PRIV, part), ['run plain 21', 'run plain 21']);
});

test('scan: a registry that is not one finds nothing it should not, and always ends', () => {
  const sinks = { network: [`short ${T12} ${PRIV}`] };
  assert.deepEqual(T.scan(sinks, { tokens: [{ token: 'x', bytes: 'short' }, null, 7, { token: 'no bytes' }, { token: Symbol('s'), bytes: T12 }], windows: [PRIV.slice(0, 12)] }), { clean: false, hits: [token('plain', 0, 'network', '')], tokens: 1, runs: 0 });
  assert.deepEqual(T.scan(sinks, { tokens: 'abc', windows: new Set(['', 'ab', 7, PRIV.slice(38), PRIV.slice(39), PRIV.slice(40)]) }), { clean: false, hits: [run('plain', 12)], tokens: 0, runs: 1 });
});

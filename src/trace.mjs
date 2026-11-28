// trace.mjs — the tracer. Did private bytes reach an outward sink (the network, a log, a file outside the silo)?
//
//   bytes(text)        → the text's UTF-8 bytes, one character (0 to 255) for each byte
//   views(text)        → { plain, json, url, base64, hex }: the text as sent, and with each encoding undone
//   registry(parts)    → { tokens, refused, windows }    what counts as private, from
//                          parts.tokens   marked tokens planted in the private data (each 12 bytes or more)
//                          parts.private  the private texts themselves
//                          parts.public   what the same flow sends with an EMPTY silo, and its own fixed text:
//                                         bytes that go out when there is nothing private cannot be private
//   scan(sinks, reg)   → { clean, hits: [{ sink, at, kind, form, what | length }], tokens, runs }
//                          sinks: { network: [texts], log: [texts], disk: [texts] }
//
// A hit is a planted token, or a run of 12 or more private bytes in a row, found in any of the five forms.
// A run hit gives its length and never the bytes: the tracer's own report must be safe to send.
// What it cannot see: private facts said in other words, and bytes that were encrypted, compressed, or encoded
// twice. It is a tripwire under the valve, not the wall. Pure and total: nothing here throws on any input.
const get = (o, k) => { try { return o == null ? undefined : o[k]; } catch { return undefined; } };
const str = (x) => (typeof x === 'string' ? x : '');
const list = (x) => (Array.isArray(x) ? x : []);

export const SINKS = ['network', 'log', 'disk'];
export const FORMS = ['plain', 'json', 'url', 'base64', 'hex'];
export const MIN_RUN = 12;

export function bytes(text) {
  let out = '';
  for (const b of new TextEncoder().encode(str(text))) out += String.fromCharCode(b);
  return out;
}

const ESC = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
// JSON: \uXXXX (several in a row are read together, so a pair makes one character) and the short escapes
const unjson = (b) => b.replace(/((?:\\u[0-9a-fA-F]{4})+)|\\(["\\/bfnrt])/g, (m, us, ch) => (us ? bytes(us.split('\\u').map((h) => (h ? String.fromCharCode(parseInt(h, 16)) : '')).join('')) : ESC[ch]));
const unurl = (b) => b.replace(/%([0-9a-fA-F]{2})|\+/g, (m, h) => (h ? String.fromCharCode(parseInt(h, 16)) : ' '));
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const unbase64 = (run) => {
  let out = '', acc = 0, bits = 0;
  for (const ch of run) {
    acc = (acc << 6) | B64.indexOf(ch); bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((acc >> bits) & 255); }
  }
  return out;
};
const unhex = (run) => run.replace(/../g, (pair) => String.fromCharCode(parseInt(pair, 16)));
// an encoded stretch can start part-way into a longer stretch of the same letters, so each is read from every start
const stretches = (b, letters, starts, undo) => (b.match(letters) || []).flatMap((run) => starts.map((o) => undo(run.slice(o))));

export function views(text) {
  const b = bytes(text);
  return {
    plain: [b],
    json: [unjson(b)],
    url: [unurl(b)],
    base64: stretches(b, /[A-Za-z0-9+/_-]+/g, [0, 1, 2, 3], (run) => unbase64(run.replace(/-/g, '+').replace(/_/g, '/'))),
    hex: stretches(b, /[0-9a-fA-F]+/g, [0, 1], unhex),
  };
}

const windows = (b, into) => { for (let i = MIN_RUN; i <= b.length; i++) into.add(b.slice(i - MIN_RUN, i)); };

export function registry(parts) {
  const all = [...new Set(list(get(parts, 'tokens')).filter((t) => typeof t === 'string'))].map((t) => ({ token: t, bytes: bytes(t) }));
  const tokens = all.filter((t) => t.bytes.length >= MIN_RUN), refused = all.filter((t) => t.bytes.length < MIN_RUN).map((t) => t.token);
  const priv = new Set(), pub = new Set();
  for (const text of list(get(parts, 'private'))) {
    let pieces = [bytes(text)];                                 // a token is counted as a token, not again as a run
    for (const t of tokens) pieces = pieces.flatMap((p) => p.split(t.bytes));
    for (const p of pieces) windows(p, priv);
  }
  for (const text of list(get(parts, 'public'))) windows(bytes(text), pub);
  for (const w of pub) priv.delete(w);
  return { tokens, refused, windows: priv };
}

export function scan(sinks, reg) {
  const hits = [], wins = get(reg, 'windows') instanceof Set ? reg.windows : new Set();
  const tokens = list(get(reg, 'tokens')).map((t) => ({ token: str(get(t, 'token')), bytes: str(get(t, 'bytes')) })).filter((t) => t.bytes.length >= MIN_RUN);
  for (const sink of SINKS) list(get(sinks, sink)).forEach((item, at) => {
    const v = views(item), seen = new Set();                    // one leak shows in several views: it is counted once
    for (const form of FORMS) for (const piece of v[form]) {
      for (const t of tokens) {
        if (!piece.includes(t.bytes) || seen.has(`t${t.token}`)) continue;
        seen.add(`t${t.token}`); hits.push({ sink, at, kind: 'token', form, what: t.token });
      }
      let from = -1;                                            // where the run now open began; -1 when none is open
      for (let i = MIN_RUN; i <= piece.length + 1; i++) {       // one step past the end, to close a run that reaches it
        const inside = i <= piece.length && wins.has(piece.slice(i - MIN_RUN, i));
        if (inside && from < 0) from = i - MIN_RUN;
        if (inside || from < 0) continue;
        const run = piece.slice(from, i - 1);
        from = -1;
        if (seen.has(`r${run}`)) continue;
        seen.add(`r${run}`); hits.push({ sink, at, kind: 'run', form, length: run.length });
      }
    }
  });
  const found = new Set(hits.filter((h) => h.kind === 'token').map((h) => h.what));
  return { clean: hits.length === 0, hits, tokens: found.size, runs: hits.filter((h) => h.kind === 'run').length };
}

export default { SINKS, FORMS, MIN_RUN, bytes, views, registry, scan };

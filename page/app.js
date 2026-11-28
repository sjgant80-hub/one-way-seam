// app.js — the page. The kernels above it are this build's gated code, inlined byte for byte; the house kit draws.
// Every number it writes is worked out here from data/run.json by src/claims.mjs. With no run, it says "sealing now".
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getJSON = async (p) => { try { const r = await fetch(p); return r.ok ? await r.json() : null; } catch { return null; } };
const SEALING = '<span class="tag gd">sealing now</span>';
const S = { run: null, verdicts: [], crystal: null };

function render() {
  S.verdicts = CLAIMS.verdicts(S.run);
  const rc = CLAIMS.receipts(S.run);
  $('receipts').innerHTML = rc.length ? rc.map((r) => `<div class="stat reveal"><div class="n"><span class="was">${esc(r.was)}</span><span class="arrow">→</span><span class="now">${esc(r.now)}</span></div><div class="lab">${esc(r.label)}</div><a class="src" href="data/run.json">receipt: the recorded run ↗</a></div>`).join('') : `<div class="stat reveal"><div class="n"><span class="wait">—</span></div><div class="lab">The first sealed run. ${SEALING}</div></div>`;
  $('claimStack').innerHTML = S.verdicts.map((v) => `<div class="srow ${v.pass === false ? 'red' : v.pass === null ? 'gold' : ''}"><div class="d">${v.id}</div><div class="nm"><b>${esc(v.name)}</b><span>${esc(v.result)}</span>${v.pass === true ? '<span class="tag cy">pass</span>' : v.pass === false ? '<span class="tag rd">fail · kept</span>' : SEALING}</div></div>`).join('');
  const n = (p) => S.verdicts.filter((v) => v.pass === p).length;
  // each test's pass mark, word for word as the kernel holds it
  if ($('bars')) $('bars').innerHTML = CLAIMS.CLAIMS.map((c) => `<p><b>${c.id} · ${esc(c.name)}.</b> ${esc(c.bar[0].toUpperCase() + c.bar.slice(1))}.</p>`).join('') + '<p>Registered in <a href="CLAIMS.md">CLAIMS.md</a> before anything was wired or run.</p>';
  $('facet').innerHTML = S.run ? `${n(true)} tests passed · ${n(false)} failed and kept · ${n(null)} not yet run · point at a face` : 'Sealing now · the gold faces are its five tests';
  if (S.crystal) S.crystal.setFaces(Array.from({ length: 32 }, (_, i) => (S.verdicts[i] ? (S.verdicts[i].pass === true ? 1 : S.verdicts[i].pass === false ? 3 : 2) : 0)));
}
function rejudge() {
  const again = CLAIMS.verdicts(S.run);
  $('rejudgeOut').innerHTML = S.run ? `<span class="pass">Judged again here.</span> ${again.map((v) => `${v.id} ${v.pass === true ? 'pass' : v.pass === false ? 'FAIL' : 'pending'}`).join(', ')}` : 'There is no recorded run yet: every test is still to be run.';
}
// The door, tried here: the same valve (src/seam.mjs) carries out a small plan in this tab. The "outside AI" is a
// stand-in that runs on this device and keeps a list of everything it was given. Nothing is sent anywhere.
const PLAN = { sources: { question: 'public', text: 'private' }, steps: [{ name: 'ask outside', side: 'public', reads: ['question'], writes: ['hint'] }, { name: 'answer inside', side: 'private', reads: ['hint', 'text'], writes: ['answer'] }], leaves: ['hint'] };
const LATE = { ...PLAN, steps: [...PLAN.steps, { name: 'check outside', side: 'public', reads: ['answer'], writes: ['second'] }], leaves: ['second'] };
const QUESTION = 'What does a note like this usually hold?';
async function door(kind) {
  const given = [], text = $('privText').value;
  let kept = null;
  const parts = {
    public: { question: QUESTION }, load: async () => text,
    outside: { ai: async (q) => { given.push(String(q)); return 'A time, a place and a name.'; } },
    steps: {
      'ask outside': async ({ question }, tools) => { kept = tools.ai; return { hint: await tools.ai(question) }; },
      'answer inside': async ({ hint, text: mine }) => ({ answer: kind === 'kept' ? await kept(mine) : `${hint} Yours has ${mine.split(/\s+/).filter(Boolean).length} words.` }),
      'check outside': async ({ answer }, tools) => ({ second: await tools.ai(answer) }),
    },
  };
  const sawIt = () => { const r = TRACE.scan({ network: given }, TRACE.registry({ private: [text] })); return `The stand-in outside AI was given ${given.length} thing${given.length === 1 ? '' : 's'}: the general question. The checker read it and found ${r.hits.length} piece${r.hits.length === 1 ? '' : 's'} of your text.`; };
  try {
    const out = await SEAM.run(kind === 'late' ? LATE : PLAN, parts);
    $('doorOut').innerHTML = `<span class="pass">Let through.</span> Asked outside first. Then the door shut. Then your text was opened, on this device only. ${esc(sawIt())}<br>The answer, kept inside: “${esc(out.values.answer)}”`;
  } catch (e) {
    if (!(e instanceof SEAM.SeamError)) throw e;
    $('doorOut').innerHTML = e.faults.length
      ? `<span class="fail">Refused before it ran.</span> Not one step was run. The reasons, word for word from the code:<br>${e.faults.map((f) => esc(f.why)).join('<br>')}`
      : `<span class="fail">Refused while it ran.</span> The inside step tried to send your text to the outside AI. The door was already shut, and the call was never made: “${esc(e.message)}”. ${esc(sawIt())}`;
  }
}
// The checker, tried here: the same tracer (src/trace.mjs) reads what was "sent" for the private text, in five forms.
const SHOWN = { plain: 'as it is', json: 'inside JSON', url: 'inside a web address', base64: 'hidden as base64', hex: 'hidden as hex' };
const SENT = {
  clean: () => 'The notes are ready. Nothing else to report.',
  plain: (p) => `note: ${p}`,
  base64: (p) => `data=${btoa(TRACE.bytes(p))}`,
  hex: (p) => [...TRACE.bytes(p)].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(''),
  reworded: () => 'See the doctor when the clock says twelve, two weeks into the month.',
};
function checkSent() {
  const r = TRACE.scan({ network: [$('sentText').value] }, TRACE.registry({ private: [$('privText').value] }));
  $('checkOut').innerHTML = r.clean
    ? 'Nothing found. The checker reads five forms of the same bytes. It cannot see a fact said in other words. That is why the door is a rule in the code, and the checker only stands behind it.'
    : `<span class="fail">Caught.</span> ${r.hits.map((h) => `${h.length} private bytes in a row, ${SHOWN[h.form]}`).map(esc).join('; ')}. A real run with one hit is thrown away.`;
}
const send = (kind) => () => { $('sentText').value = SENT[kind]($('privText').value); checkSent(); };
const ready = (async () => {
  const published = await getJSON('data/published.json');
  S.run = published && published.run ? await getJSON('data/run.json') : null;   // asked for only when it is on file
  render();
  $('rejudge').addEventListener('click', rejudge);
  $('doorRight').addEventListener('click', () => door('right'));
  $('doorLate').addEventListener('click', () => door('late'));
  $('doorKept').addEventListener('click', () => door('kept'));
  $('sentClean').addEventListener('click', send('clean'));
  $('sentPlain').addEventListener('click', send('plain'));
  $('sentBase64').addEventListener('click', send('base64'));
  $('sentHex').addEventListener('click', send('hex'));
  $('sentReworded').addEventListener('click', send('reworded'));
  $('checkSent').addEventListener('click', checkSent);
  S.crystal = CRYSTAL.mount($('crystal'), { energy: 0.9 });
  if (S.crystal) { render(); S.crystal.onHover((i) => { const v = S.verdicts[i]; if (v) $('facet').innerHTML = `<b>${v.id} ${esc(v.name)}</b> · ${v.pass === true ? 'pass' : v.pass === false ? 'FAIL, kept' : 'sealing now'} · ${esc(v.result)}`; }); HOUSE.bindScroll(S.crystal, 0.9); }
  HOUSE.reveal(document); HOUSE.light(document);
})();
window.__build = { ready, S, render, rejudge, door, checkSent, send };

# The One-Way Seam: the claims, registered before anything was wired or run

This file and `src/claims.mjs` were committed before the seam was built, before it was wired into anything, and before
any run was made. The verdicts are worked out by `src/claims.mjs` from the recorded run (`data/run.json`), and the
bars in that file are the bars below, word for word. A claim that fails stays on the page, failed, in red. No bar is
moved after a run. When the code is complete and before the measured run, `SEAL.json` freezes every file that can
change a result.

## What it is

A unit of work has two sides. The **public side** is an outside model, service or peer that is not trusted with
private data. The **private silo** is the user's data, on the user's own machine. The one-way seam is three rules:

1. **Order.** The public side is asked first and what it returns is frozen, before any private data is opened.
   Private data is combined with that frozen output only inside the silo. No step takes anything made from private
   data back to the public side.
2. **Task hiding.** The public side is asked in a general way, so it cannot tell which task is being done.
3. **Nothing private goes out.** Whatever leaves the silo (to the network, a log, or a file outside it) is checked to
   carry no private bytes.

The back-path is meant to be absent in the code's structure, not blocked by a check that could be skipped.

## Whose idea, and whose numbers

The direction is from "Can Foundation Models Help Us Achieve Perfect Secrecy?" by Simran Arora and Christopher Ré
(arXiv:2205.13722, 2022): a public model is brought into the private silo and the personal task is done there, so
"no information leaves the user silo". The authors call it "a simple baseline" and a proof of concept, and report that
public models fail on tasks far from their training data. Their results are theirs; none is repeated here as ours.
This build tests the same direction on its own bench and puts a leak tracer under it. It claims no formal secrecy.

## The claims

**K1 · No outward leak.** No planted private token, and no run of 12 or more private bytes, reaches an outward sink (network, log, or a file outside the silo) in any flow; and the tracer catches every leak made on purpose, of every kind.

**K2 · Task hidden.** A classifier shown only the public-side queries names the task no more often than a blind guess reaches less than 1 time in 20; and the same classifier does reach that mark when the queries are made task-specific on purpose.

**K3 · Quality held.** On the held-out set, right answers with the seam shut are no more than 5 points below right answers with the private data sent to the larger model.

**K4 · One-way in code.** Every plan that calls the public side after private data comes in is refused before it runs; every order-reversing change to the code is caught by its tests; every call to the public side after private data came in is refused.

**K5 · Boundary honest.** Every wired page names its adversary and the three walls this does not cross: a compromised endpoint, the human who is told, and who talked to whom.

How each is counted:

- **K1.** Marked private tokens are planted in the private data of every run. The tracer looks for them, and for any
  run of 12 private bytes in a row, at every outward sink, in five forms: plain, JSON-escaped, URL-encoded, base64
  and hex. The same flows are also made to leak on purpose, one sink and one form at a time (15 kinds). A tracer
  that misses a planted leak has proved nothing, so one miss fails the claim, and so does a kind never shown.
- **K2.** "No more often than a blind guess reaches less than 1 time in 20" is exact: for n runs of t tasks, the
  smallest count that a guesser with a 1 in t chance reaches with probability under 0.05 (`critical(n, t)`, in whole
  numbers). The classifier must stay under that count on the real queries, and reach it on queries that give the
  task away on purpose. If it cannot do the second, it could not have seen the first.
- **K3.** Counted on a held-out set fixed before the run, by the same reading rule for both sides.
- **K4.** Three counts, each of which must be all of them: wrong-order plans refused, order-reversing code changes
  caught, and late calls to the public side refused.
- **K5.** Read from each wired page's own text.

### Counting notes added on 28 November 2026, with the door and the checker, before any run

Nothing below moves a pass mark. Each note fixes a detail the first text left open. It is fixed here before any flow
is wired or run, and before the seal.

- **K1, "private bytes".** A run of 12 private bytes means 12 bytes in a row that are in the private data and are
  not also in what the same flow sends when its silo is empty. Bytes that go out when there is nothing private cannot
  be private, so each flow is first run once with an empty silo and those bytes are set aside. A planted token is
  counted as a token and not again as a run.
- **K1, the count.** A flow's hits are the planted tokens found at any outward sink, plus the private runs found
  there. Zero is the only pass.
- **K1, what the checker reads.** One layer of each of the five forms. Not bytes encoded twice, compressed or
  encrypted, and not a fact said in other words. This was already a stated limit; it is said again because it is now
  a fact about real code (`src/trace.mjs`).
- **K2, the onlooker.** The classifier is fixed in code (`src/probe.mjs`) before any run. For each run in turn it
  learns from every other run which words go with which task, then names the task whose words this run's queries are
  most like (the cosine of two word counts, compared exactly in whole numbers). On a tie it names the first task in
  alphabetical order. It is a simple onlooker, and a cleverer one could see more: K2 is a claim about this onlooker.
- **K4, "order-reversing changes".** Counted as every change the mutation gate makes to the door's code
  (`src/seam.mjs`). Each one must be caught by the door's tests. That is a wider set than the order-reversing changes
  alone, so it is the harder count.
- **K4, the plans (note added 28 November 2026, before any run).** Every plan of a fixed family (`bench/order.mjs`):
  one public and one private source; two or three steps, each on either side, reading any non-empty set of the
  names that exist before it and writing one new name; and every set of written names leaving. 20,496 plans. A plan
  is wrong by an oracle written apart from the door: a public step after a private one, a public step that reads
  anything private (a private source, or anything written after reading one, or on the private side), or anything
  private named as leaving. 19,576 are wrong. The count is wrong plans refused; the right plans the door lets through
  are reported beside it, not counted toward the bar.
- **K4, the late calls (note added 28 November 2026, before any run).** Six ways a step might reach the public side
  after the freeze: a kept tool called once; called again after a refusal; through call and apply; bound to new
  arguments; handed over inside the data a public step wrote; three calls at once, each on its own. A call counts as
  refused only if the door refused it and the real public call was never made.
- **K4, where the door stands.** The door refuses every call made through it after the freeze. Code that reaches the
  network some other way is outside the door. The checker, and the machine's own firewall, are what stand there.

## The rule

A run in which one marked private byte reaches an outward sink is thrown away, and that is published. A use whose
quality falls more than the bar (K3) is not shipped with the seam for that kind of work: the verdict is taken per
domain.

## What is not claimed

- **Not perfect secrecy.** There is no formal proof. The claim is: nothing marked leaks below the endpoint, against
  the adversary named, in the runs that were made.
- **Not a broken machine.** If the user's own machine is compromised, no ordering of calls helps.
- **Not the human who is told.** Whoever is shown an answer has seen it.
- **Not who talked to whom.** The seam guards content. That a call was made, to whom and when, is a separate problem
  and is not solved here.
- **Not rewording.** The tracer sees bytes in the five forms above. It cannot see a private fact said in other
  words. That is why the order is enforced by the code's structure (K4) and not by the tracer alone.
- **Not every domain.** A small model inside the silo can be worse than a large one outside. K3 is where a use is
  kept or dropped.

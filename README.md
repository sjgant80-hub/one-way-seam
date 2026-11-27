**Live: https://sjgant80-hub.github.io/one-way-seam/**

# The One-Way Seam

A one-way door for private data. The outside AI is asked first. Then the door shuts, and your data is used only on
your own machine. A checker marks the data and looks for it at every way out.

| | |
| --- | --- |
| **sealing now** | nothing is measured yet: the five claims and their pass marks were written down first ([CLAIMS.md](CLAIMS.md)) |
| **5** | claims, each ruled on by code from the recorded run: no outward leak, task hidden, quality held, one-way in code, boundary honest |
| **62 / 62** | planted bugs caught in the code that rules on the claims ([the record](data/gates.json)) |

## Where it stands

- **Written down:** the five claims and exactly how each is counted. A claim that fails will stay on the page, in red.
- **Not built yet:** the seam itself (the order rule in code) and the tracer (the checker at every way out).
- **Not wired yet:** a document search that answers from your own files, and a small AI trained on your files.
- **Not claimed:** perfect secrecy. The walls it does not cross are named on the page and in CLAIMS.md: a machine
  already broken into, the person you choose to tell, and who talked to whom.

The idea is from "Can Foundation Models Help Us Achieve Perfect Secrecy?" (Arora and Ré, arXiv:2205.13722). The
authors call it a simple baseline. Their results are theirs.

## Run it yourself

```
node --test test/*.test.mjs     # the tests, the page build, the house standard
node scripts/make-page.mjs      # build index.html from page/ and the kernels
```

<details><summary>How it is built</summary>

Built from [the house standard](https://github.com/sjgant80-hub/house-standard): a crystal hero, receipts, a stack,
a glass that runs on your device, and limits one click away. Claims are registered in [CLAIMS.md](CLAIMS.md) before
the run, a seal freezes everything that can change a result, every kernel is mutation-gated, and the page works out
every number again in your browser.

</details>

MIT licence (holder Simon Gant). Built by Kar. Supplied by [AI Native Solutions](https://www.ai-nativesolutions.com).

Powered by the Konomi architecture, created by Thomas Frumkin.

# Diff two texts faster

[![make.fun bounty](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/koiTalk/diff-speed-makefun/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/koiTalk/diff-speed-makefun/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0, built for the make.fun
"Diff two texts faster" bounty
(diff-speed-01-run-20261126).

`run(input)` returns exactly the patch makefun-diff 1.0.0 returns for
`{ old, new }` — same edit script (Myers greedy, deletion winning ties),
same patch format — but faster: each distinct line string is hashed once
to a small int id, and Myers runs on `Int32Array`s with a stored V-trace
for backtracking, instead of allocating a path object per step and
comparing whole line strings inside every snake. Practice set: 4/4
byte-identical, about 3.7x less CPU time than the house baseline.

## Run

`node main.ts` reads `/input/cases.json` and writes
`/output/answers.json` (or the `MAKEFUN_INPUT_DIR` /
`MAKEFUN_OUTPUT_DIR` directories outside a container).

- `solve.js` — the fast drop-in, `run(input)`.
- `main.ts` — the harness driver.

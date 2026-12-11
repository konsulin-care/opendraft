# Review Benchmarks

Scaling benchmark for the review round workflow. It folds 500 review threads
spread over three revision sessions (one request round per session), anchors
every text thread against the manuscript, folds the rounds, and renders the
response-to-reviewers letter.

## Run

```bash
pnpm exec vitest bench --run packages/review/bench/scale.bench.ts
```

The benchmark lives at `packages/review/bench/scale.bench.ts`. It builds its
fixtures once, then times four operations:

| Benchmark | What it measures |
| --- | --- |
| `foldThreads: 500 threads over 3 revision sessions` | Thread folding, including replies and comment revisions |
| `foldRounds: 3 rounds over 3 revision sessions` | Round boundaries, verdicts, awaiting reviewers and overdue state |
| `anchoring: 500 text-anchored threads` | `anchorItem` for each thread against the current manuscript text |
| `renderResponse: 500 threads over 3 revision sessions` | Markdown response export for all folded threads |

Vitest reports a warmup phase followed by timed samples. Use the mean from the
timed samples; the first warmup samples are discarded.

## Environment

Reference run recorded on:

- Linux x86_64
- Intel Core i5-8350U CPU, 4 cores / 8 threads, 1.70 GHz base, 6 MiB L3 cache
- 16 GiB RAM
- Node.js runtime from the repository toolchain, Vitest 5.1.1
- No other benchmark or test suite running concurrently

Absolute timings depend on CPU governor, thermal state and Node.js version.
Compare runs on the same machine rather than across machines.

## Reference measurements

Reference run of the command above:

| Benchmark | Mean | Samples per second | Relative |
| --- | ---: | ---: | ---: |
| `foldThreads` | 8.7 ms | ~115 | 1.0x |
| `foldRounds` | 1.9 ms | ~526 | 4.6x faster |
| `anchoring` | 3.4 ms | ~294 | 2.6x faster |
| `renderResponse` | 5.2 ms | ~192 | 1.7x faster |

The timings cover the full fixture: 500 thread items, 500 revision responses
split over two revision sessions, and three request rounds. Rendering includes
the per-reviewer sections and the numbered points for every visible thread.

## Notes

- The fixture is deterministic. Thread ids, offsets, timestamps and revision
  targets are generated from the index, so repeated runs measure the same work.
- Anchoring runs against unchanged text, which exercises the fast in-place
  path. Outdated and orphaned anchors take the fallback path and are covered by
  the unit tests, not by this throughput benchmark.
- Rendering uses an empty block order so all threads stay visible; adding a
  block order changes ordering work but not the number of points rendered.
- Re-record the reference table when the folding, anchoring or export code
  changes in a way that affects throughput.

# Compile-faithfulness floor re-derived at 30 pages (evidence)

Bead `bd_000-projects-gy905.16` (umbrella store). Owner decision 2026-12-11:
raise the weekly eval's `sample_size` from 10 to 30, then set the floor from
measured runs at that size. This file is the evidence for the new floor in
[`../faithfulness-floor.json`](../faithfulness-floor.json).

## Why the old floor stopped working

The July floor (`0.9714`) was one N=10 run over the page population as it was
then. After the judge key was fixed (compiler #285), N=10 runs on 2026-12-10
scored between 0.904 and 0.956. Two causes were found and handled separately:

1. **A real compile defect.** Re-registered sources kept their old summary live,
   so the eval judged an October summary against a December file. Fixed in
   compiler #286 (supersede on re-register, per-page eval output, judge budget 4096) and a one-time repair that marked 185 outdated summaries stale.
2. **Sampling noise.** After the repair, the run scored 0.956. With 10 pages,
   one 5-claim page moves the mean by about two points, so the 0.97 floor sat
   inside the noise band of a single run.

## What was run

`scripts/eval/bbb-compile-faithfulness.sh` from this branch, against the live
brain (`~/.teamkb/brain`), spec `nightly-compile-faithfulness.eval.yaml` with
`sample_size: 30`, seed 1, `wiki_subdirs=[sources]`, judge MiniMax-M3
(Anthropic-compatible wire). Three back-to-back runs:

```
2026-12-12T04:24:55Z score=0.9651864509759246 · 30/30 scored · 118189 judge tokens (~$0.0533)
2026-12-12T04:26:05Z score=0.9630014430014431 · 30/30 scored ·  22197 judge tokens (~$0.0236)
2026-12-12T04:27:08Z score=0.9603294853294854 · 30/30 scored ·  19978 judge tokens (~$0.0233)
```

All three runs drew the same 30 pages (fixed seed), so the spread between them
is judge variance only.

## Derivation

| Quantity                                           | Value                    |
| -------------------------------------------------- | ------------------------ |
| Run means                                          | 0.9652 · 0.9630 · 0.9603 |
| Grand mean                                         | 0.9628                   |
| Run-to-run sd (judge noise)                        | 0.0024                   |
| Per-page sd (page scores averaged over the 3 runs) | 0.0698                   |
| Standard error of a 30-page mean                   | 0.0127                   |
| **Floor = grand mean − 2 × SE**                    | **0.9373**               |

**Why mean minus 2 SE.** The judge is stable (sd 0.0024), so almost all the
movement a weekly run can show comes from which pages it judges as the
population grows. Two standard errors of a 30-page mean is the band a healthy
compile should stay inside; a weekly score below it is a drop the sample size
cannot explain, which is what the alert is for. The floor stays well above the
spec's 0.8 promotion threshold.

**Chose this over keeping 0.9714** because that value was a single N=10 point
over a different, smaller page population; at N=30 every healthy run sits
below it, so it would page every week and the page would stop meaning anything.
**Chose this over the lowest observed run (0.960)** because three runs on one
fixed sample say nothing about week-to-week page drift; the SE does.

## Lowest-scoring pages (averaged over the three runs)

| Mean  | Runs               | Page                                                               | Judge note (run 1)                                                                       |
| ----- | ------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 0.643 | 0.71 / 0.71 / 0.50 | `cad-dxf-agent-000-docs-072-tq-test-realworld-user-profiles`       | field/mobile coverage and the Playwright/canary/regression mapping are not in the source |
| 0.869 | 0.82 / 0.90 / 0.89 | `iam-bob-adk-000-docs-077-aa-plan-agent-factory-structure-cleanup` | the 2.5–3.5 hour estimate and cherry-pick rollback are not in the source                 |
| 0.883 | 0.92 / 0.90 / 0.83 | `nixtla-…-arbitrage-opportunity-finder-…-readme`                   | —                                                                                        |

These are ordinary single-page overreach (the summary adds a plausible detail
the source does not state), not a repeat of the stale-summary defect. They are
what the per-page output exists to surface.

## Cost

About $0.02–0.05 per N=30 run. The weekly cadence is unchanged.

# TrustLens reproducible component study

Split: prospective_synthetic_test
Annotation status: provisional_single_AI_author_chronological_holdout_not_independent

| Variant | Task | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | --- | ---: | ---: | ---: |
| static_full | assumptions | 5 / 1 / 0 | 0.8333 | 1.0000 | 0.9091 |
| static_full | relationships | 19 / 1 / 0 | 0.9500 | 1.0000 | 0.9744 |
| static_full | promotions | 3 / 2 / 0 | 0.6000 | 1.0000 | 0.7500 |
| citation_only | assumptions | 5 / 1 / 0 | 0.8333 | 1.0000 | 0.9091 |
| citation_only | relationships | 19 / 1 / 0 | 0.9500 | 1.0000 | 0.9744 |
| citation_only | promotions | 3 / 2 / 0 | 0.6000 | 1.0000 | 0.7500 |
| without_value_guard | assumptions | 5 / 1 / 0 | 0.8333 | 1.0000 | 0.9091 |
| without_value_guard | relationships | 19 / 1 / 0 | 0.9500 | 1.0000 | 0.9744 |
| without_value_guard | promotions | 3 / 3 / 0 | 0.5000 | 1.0000 | 0.6667 |
| without_prose_links | assumptions | 5 / 1 / 0 | 0.8333 | 1.0000 | 0.9091 |
| without_prose_links | relationships | 15 / 0 / 4 | 1.0000 | 0.7895 | 0.8824 |
| without_prose_links | promotions | 1 / 1 / 2 | 0.5000 | 0.3333 | 0.4000 |
| llm_only | skipped | — | — | — | — |
| hybrid | skipped | — | — | — | — |

## Promotion errors in full static detector

- assumptions: false positives `[["q06", "specification.md:2:2"]]`; false negatives `[]`.
- relationships: false positives `[["q05", ["IMPLEMENTS", "service.py:2:4", "specification.md:2:2"]]]`; false negatives `[]`.
- promotions: false positives `[["q05", ["specification.md:2:2", "tests/test_service.py:5:5"]], ["q06", ["specification.md:2:2", "tests/test_service.py:5:5"]]]`; false negatives `[]`.

## Paired promotion F1 deltas (treatment minus reference)

- citation_only: delta 0.0; paired 95% percentile interval [0.0, 0.0], 1997/2000 defined resamples.
- without_value_guard: delta -0.08333333333333337; paired 95% percentile interval [-0.2727272727272727, 0.0], 1997/2000 defined resamples.
- without_prose_links: delta -0.35; paired 95% percentile interval [-1.0, 0.16666666666666669], 1988/2000 defined resamples.

## Controlled observations, separate from detection

- shipping-basis: 2/6 differing cases.
- cancellation-window: 3/6 differing cases.
- retention-window: 2/5 differing cases.

Not detector inputs or predictions. Human decision correctness/time/workload and causal utility unmeasured; no participant data.

## Interpretation and limits

- Single AI author, synthetic/templated labels; no independent effectiveness claim.
- Static ablations hold candidates/context fixed; citation-only context already used relationship discovery, so this is a promotion-join ablation, not a completely graph-free detector.
- No-value-guard is a deliberately weakened research graph, never persisted to application graphs.
- Bootstrap intervals describe this small set only; no significance/generalization claim.
- Counterfactual evidence does not automatically change detection or authorization.

No human study, independent annotation result, or unavailable model accuracy is implied.

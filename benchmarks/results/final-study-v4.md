# TrustLens reproducible component study

Split: prospective_synthetic_test
Annotation status: provisional_single_AI_author_chronological_holdout_not_independent

| Variant | Task | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | --- | ---: | ---: | ---: |
| static_full | assumptions | 6 / 1 / 1 | 0.8571 | 0.8571 | 0.8571 |
| static_full | relationships | 21 / 0 / 1 | 1.0000 | 0.9545 | 0.9767 |
| static_full | promotions | 4 / 1 / 1 | 0.8000 | 0.8000 | 0.8000 |
| citation_only | assumptions | 6 / 1 / 1 | 0.8571 | 0.8571 | 0.8571 |
| citation_only | relationships | 21 / 0 / 1 | 1.0000 | 0.9545 | 0.9767 |
| citation_only | promotions | 4 / 2 / 1 | 0.6667 | 0.8000 | 0.7273 |
| without_value_guard | assumptions | 6 / 1 / 1 | 0.8571 | 0.8571 | 0.8571 |
| without_value_guard | relationships | 21 / 0 / 1 | 1.0000 | 0.9545 | 0.9767 |
| without_value_guard | promotions | 4 / 3 / 1 | 0.5714 | 0.8000 | 0.6667 |
| without_prose_links | assumptions | 6 / 1 / 1 | 0.8571 | 0.8571 | 0.8571 |
| without_prose_links | relationships | 19 / 0 / 3 | 1.0000 | 0.8636 | 0.9268 |
| without_prose_links | promotions | 3 / 1 / 2 | 0.7500 | 0.6000 | 0.6667 |
| llm_only | skipped | — | — | — | — |
| hybrid | skipped | — | — | — | — |

## Promotion errors in full static detector

- assumptions: false positives `[["r02", "specification.md:2:2"]]`; false negatives `[["r08", "specification.md:2:2"]]`.
- relationships: false positives `[]`; false negatives `[["r08", ["IMPLEMENTS", "service.py:2:3", "specification.md:2:2"]]]`.
- promotions: false positives `[["r02", ["specification.md:2:2", "tests/test_service.py:5:5"]]]`; false negatives `[["r08", ["specification.md:2:2", "tests/test_service.py:5:5"]]]`.

## Paired promotion F1 deltas (treatment minus reference)

- citation_only: delta -0.07272727272727275; paired 95% percentile interval [-0.2571428571428571, 0.0], 2000/2000 defined resamples.
- without_value_guard: delta -0.13333333333333341; paired 95% percentile interval [-0.3555555555555556, 0.0], 2000/2000 defined resamples.
- without_prose_links: delta -0.13333333333333341; paired 95% percentile interval [-0.5, 0.0], 2000/2000 defined resamples.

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

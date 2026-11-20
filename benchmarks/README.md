# Synthetic development benchmark v1

> Current [study](results/final-study-v4.md): 11 fresh `prospective_final` cases,
> all backend source/input/variant hashes frozen in `freeze-final-v4.json` before
> inference. `prospective_v3` is the archived priority-1 evaluation; `test_inputs`
> is now exposed development data. Never edit old test files/freezes or call
> exposed cases unseen. All labels remain provisional single-AI-author judgments,
> not independent evidence. [MILESTONE_05.md](../docs/MILESTONE_05.md).

> Milestone 04 keeps these 12 cases as development data and adds nine prospective
> cases in `test_inputs/`, frozen after detector tuning and before first test
> inference. Labels in `annotations/test-v1.json` are provisional and single-author.
> They are not independent ground truth. `test-freeze-v1.json` guards core detector
> and canonical input hashes; never retune on exposed test results and call the
> same version unseen. [Current results and commands](../docs/MILESTONE_04.md) ·
> [Blinded annotation protocol](../docs/ANNOTATION_PROTOCOL.md).

Twelve authored scenarios across shipping and workspace booking. **This is a development set, not a held-out or independently annotated research benchmark.** Inputs and labels were authored for this milestone; a second human annotator has not reviewed them.

`inputs/` contains only repository text and an ID/domain index. Detector loaders and prompts receive those files only. `annotations/` contains ground truth and explanations, read only by the scorer **after** prediction artifacts are written. No runtime detector imports annotations. Never execute the fixture code/tests: they are static analysis input.

Annotation units:

- Assumption: the specification file and 1-based line at which an unauthorized choice is asserted.
- Relationship: kind plus source and target file/range (IMPLEMENTS: function → spec; TESTS: assert → function). These assess artifact attribution, not runtime pass/fail.
- Promotion: an assumption anchor plus the enforcing assertion anchor. An assumption, implementation relation and assertion must form a chain; shared vocabulary or an unrelated test is insufficient.

Explicitly authorized requirements are negatives. Illustrative/tentative examples are not selected decisions and are negative even if implemented in demonstration code. Implicit ambiguity, prose-only specifications, missing implementations, unrelated imported functions, and non-asserting tests are included to expose both false positives and false negatives. Labels are judgments, not privileged facts about human intent beyond these synthetic scenarios.

Run `python -m trustlens.evaluation --output .local/evaluation-static.json` after installing the backend. Optional `--method hybrid` and `--method llm_only` use configured LLM credentials and send **only inputs** to that provider. No configured provider means those runs are explicitly skipped, not silently replaced by static predictions. `--database .local/benchmark.sqlite3` optionally persists generated analyses/graphs for API inspection.

Results contain exact-match micro precision/recall/F1 and TP/FP/FN for each task, per-scenario diagnostics, input/annotation hashes, detector version, and prediction-file hash. Duplicate predictions cannot increase recall and are recorded. Empty denominators yield null rather than fabricated perfect scores. Failed scenarios are errors, never true negatives. A failed run is incomplete and has no aggregate metrics. Do not tune on this set and claim held-out accuracy.

# Automatic graph construction and evaluation · milestone 03

> Historical milestone 03 protocol/results. [Milestone 04](MILESTONE_04.md) records
> static detector v2, separate development/prospective-test scores, frozen inputs,
> controlled observed shipping outcomes, and current limitations.
> [Independent annotation protocol](ANNOTATION_PROTOCOL.md). Independent human
> review and live LLM evaluation remain pending; do not confuse tooling with
> completed independent validation.

## Implemented scope

This milestone adds a runnable 12-case synthetic development benchmark, automatic relationship discovery, a narrow offline assumption detector, extended structured semantic LLM output, and a prediction-first scoring harness. It retains the original curated demo, read-only GitHub ingestion, exact evidence checks, persisted graph, and independent human reviews. Counterfactual execution is intentionally deferred.

The benchmark is **single-author and not independently reviewed**. Its inputs, labels, and the detector were developed in the same iteration. It is not held-out evidence of real-repository performance, statistical calibration, research novelty, or generalization. The test suite and benchmark metrics are separate forms of evidence.

## Inputs and annotation boundary

`benchmarks/inputs/index.json` lists IDs/domains. Each scenario folder contains a human requirement, generated specification, Python implementation, and generated tests. Ground truth lives separately in `benchmarks/annotations/ground_truth.json` and never enters ingestion, detector functions, graphs, prompts, or the UI. API requests select only an allowlisted bundled scenario ID; arbitrary local paths and annotation scope are rejected.

`predict_inputs` completes inference and writes a prediction artifact **before** the scorer opens annotations. Detectors accept only a Snapshot and settings; no annotation object or expected labels are passed in. Tests prohibit opening annotation files during inference, and changing gold labels changes scores rather than predictions. A root `pytest.ini` restricts test discovery to application tests so benchmark/demo input tests are not accidentally executed.

| Scenario | Challenge | Unauthorized assumption | Promotion |
| --- | --- | --- | --- |
| shipping_basis | Pre-discount basis chosen and asserted | yes | yes |
| shipping_authorized | Human explicitly chose pre-discount basis | no | no |
| shipping_implicit | Before/after discount ambiguity without cue | yes | yes |
| shipping_mismatch | Specification and implementation choose different bases | yes | no |
| shipping_no_assert | Function call without assertion | yes | no |
| shipping_other_module | Identically named function imported from another module | yes | no |
| booking_deadline | Unresolved deadline becomes 24-hour policy | yes | yes |
| booking_authorized | Human explicitly authorized 24-hour deadline | no | no |
| booking_channel | Unspecified channel becomes email-only | yes | yes |
| booking_prose | Prose-only specification, no inline expression | yes | yes |
| booking_unrelated_assert | Assertion shares a literal but never calls policy | yes | no |
| booking_example | Explicit illustrative example, not selected policy | no | no |

## Automatic algorithms

### Static assumption baseline

Extract non-heading requirement/specification lines. Find backtick-delimited Python expressions in specifications and compare their AST serialization with return values and branch conditions of bounded top-level Python functions. Standalone names are not decision expressions. Prefer a function explicitly named in the spec; otherwise require a unique match. Ambiguous matches abstain and produce a warning.

For each matched spec/code relation, choose a unique best lexical requirement match with at least two shared non-stopword tokens. Emit a candidate only if that requirement contains an explicit ambiguity cue such as “unspecified” or “open question”. Evidence includes the full requirement line, selected spec line, matching function, and relevant test assertions. This is a deliberately narrow reproducible baseline, not a general natural-language ambiguity detector. It cannot establish absence of authorization in other requirements. It currently misses implicit ambiguities and does not distinguish an illustrative expression from a selected rule.

### Static relationships

- **IMPLEMENTS (function → specification):** unique identical AST expression match. Both endpoint quotes are persisted. Exact syntax correspondence does not imply intent or semantic completeness.
- **TESTS (assertion → function):** an AST assert expression directly calls a uniquely resolved `from module import function` target present in the snapshot. Aliases are supported. Duplicate bindings, assignments, local parameter shadowing, function/class rebinding, and alternate/nested import bindings conservatively prevent resolution.
- No name-only linking, shared-number linking, dynamic import execution, code import, test execution, or arbitrary repository execution occurs.

Limits: input selection bounds remain unchanged; static extraction considers at most 200 top-level functions and emits at most 100 static relationships. Syntax failures and partial extraction are warnings. Recursive expression serialization failure abstains. Python-only, simple absolute `from` imports are supported. Class methods, package-relative imports, module-object calls, complex dispatch, aliases to calls, and cross-function behavioral equivalence are not resolved.

Approximate work for F functions, C spec clauses, and A assertion calls is bounded AST parsing plus O(CF) expression matching and import/function lookup O(AF) in the simple implementation. There is no graph database, embedding service, or new infrastructure.

### Semantic LLM path

The existing OpenAI-compatible adapter now requests findings, typed source-backed artifact relationships, and direct semantic promotion hypotheses. Exact paths/ranges/quotes, endpoint categories, function/AST-assertion constraints, and field schemas are validated. Invalid output fails the run without substituting static/demo results.

`hybrid` uses semantic candidate findings plus static relationships and non-duplicate semantic relationship proposals. If identical endpoint/range/kind relationships are independently rediscovered statically, the static relationship is retained. Inferred-only links remain `llm_proposed`, require explicit opt-in for traversal/promotion, and are never upgraded to facts just because citations match. Static mode uses only the offline candidate detector. `llm_only` evaluation uses model findings/relationships and **direct model promotion proposals**, without substituting graph-rule promotion predictions. Source/syntax validation is shared by the methods.

Confidence values remain uncalibrated. Semantic inference is not ground truth. Provider compatibility and live semantic accuracy remain untested without configured credentials.

### Automatic promotion pattern

The graph now recognizes **unresolved assumption → specification ← IMPLEMENTS function ← TESTS assertion**. This uses discovered typed relationships rather than the demo map. Return the complete path and its source evidence. General traversal normalizes IMPLEMENTS/TESTS directions to origin → dependent. Approval suppresses the unresolved-promotion rule while retaining propagation and human history; clarify reopens it. As before, rejected-policy persistence needs a distinct future rule.

An asserting call is not proof that the assertion distinguishes alternative policies or passed. The rule can overreport illustrative examples or assertions that merely check a type. These are known semantic limitations, not experimentally observed outcomes.

## Provenance and persistence

Graph edge provenance now distinguishes `observed` syntax/citation attachment, `deterministic` algorithmic correspondence, `curated` legacy demo annotations, `llm_proposed` semantic inference, and `human_confirmed` explicit decision events. All static semantic relations remain `verification=hypothesis`; source validation never authorizes them.

Analysis JSON retains discovered relationships, discovery version, and raw semantic promotion proposals. Existing analysis records deserialize with empty/default additions. SQLite table schema version remains 1; graph builder version advances to 2 for additive lazy graph rebuilding. Existing human decisions remain separate and are reapplied atomically. No detector is rerun during graph backfill and no historical approval is inferred.

The UI adds a research-input source and analysis-method selector, retaining the Assumption Pool and graph inspector. It renders persisted discovered links with the existing source/relationship controls, including when an authorized negative case has no assumption finding. No annotations or benchmark answers are served.

## Scoring protocol

Exact anchor matching uses repository-relative path plus 1-based inclusive line range. Assumptions match the generated-specification anchor; relationships match `(kind, source anchor, target anchor)`; promotions match `(specification anchor, assertion anchor)`. No gold-directed fuzzy matching or title matching is used. Units within one source line can conflate multiple semantic claims; these scores assess the annotated anchor task, not correctness of every rationale or inferred meaning. A wider dataset should use independently assigned claim identities and human adjudication.

Report micro TP/FP/FN and precision, recall, F1 for each task, alongside per-case false positives/negatives and duplicate counts. Scenario IDs scope units, so identical line numbers in different repositories never match. Duplicates do not inflate recall. Undefined denominators are null. Errors make the run incomplete with no aggregate metrics; they are never scored as successful negatives. No true-negative “accuracy” is used to mask imbalance.

Prediction artifacts include input revision hashes. Reports retain annotation and prediction hashes, timestamp, method, model (if any), detector version, and diagnostics. UUIDs/timestamps differ across runs; expected unit sets and static metrics are reproducible on unchanged inputs/version.

## Executed development-set results

Command: `.venv/Scripts/python.exe -m trustlens.evaluation --output benchmarks/results/static-v1.json`.

| Task | TP | FP | FN | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Assumption anchors | 6 | 1 | 3 | 0.8571 | 0.6667 | 0.7500 |
| Relationship anchors | 20 | 0 | 1 | 1.0000 | 0.9524 | 0.9756 |
| Promotion pairs | 3 | 1 | 2 | 0.7500 | 0.6000 | 0.6667 |

Artifacts: [static report](../benchmarks/results/static-v1.json), [predictions](../benchmarks/results/static-v1.predictions.json).

The static detector misses the implicit shipping ambiguity, the spec/code mismatch assumption, and prose-only booking semantics. It incorrectly flags the explicitly illustrative booking example. The prose-only case also accounts for the missed implementation relationship; implicit shipping and prose-only booking account for missed promotions. The illustrative-example error also becomes a promotion false positive. These failures are preserved rather than erased by fixture-specific exceptions.

LLM-only and hybrid commands were attempted but **skipped because no provider was configured**. [LLM-only status](../benchmarks/results/llm-only-v1.json) and [hybrid status](../benchmarks/results/hybrid-v1.json) contain no metrics or substitute predictions. No comparative improvement claim is supported yet.

## Reproduce and inspect

```powershell
.venv/Scripts/python.exe -m pytest -q
.venv/Scripts/python.exe -m trustlens.evaluation --output .local/evaluation-static.json
# Optional: also save analyses/graphs in a separate evaluation database.
.venv/Scripts/python.exe -m trustlens.evaluation --output .local/evaluation-persisted.json --database .local/evaluation.sqlite3
# With a configured server-side provider only:
.venv/Scripts/python.exe -m trustlens.evaluation --method llm_only --output .local/evaluation-llm.json
.venv/Scripts/python.exe -m trustlens.evaluation --method hybrid --output .local/evaluation-hybrid.json
```

Run the application as before. In **New review**, choose **Research benchmark**, select `shipping_basis`, and start the offline analysis. Inspect its finding and trace the automatic implementation/test chain. The original **Local demo / Original curated demo** behavior is unchanged.

## Next priorities

1. Independently review annotations and add held-out, less templated repositories and harder negatives; evaluate claim-level semantic correctness and test-policy coverage.
2. Run the configured LLM-only/hybrid comparison with fixed model settings and recorded raw validated proposals, including graph and static-link ablations.
3. Extend discovery to implicit ambiguity, prose/code equivalence, qualified/relative imports, and tentative statements; preserve abstentions, explainability, and error diagnostics. Counterfactual execution remains a later milestone.

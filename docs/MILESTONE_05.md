# Research PoC continuation

Following Siemens mentor feedback: bounded algorithms, reproducibility and measured
limitations take priority over UI, hosting and production infrastructure. No push,
deployment or untrusted-code execution is part of this work.

## Priority 1 — detection generalization

Static discovery v3 adds explicit paraphrase normalization (email/electronic mail,
only/exclusively, before/prior to), numeric time constraints normalized across
seconds/minutes/hours/days/weeks, open-choice preservation, illustrative context,
absolute module/alias call resolution with conservative rebinding checks, and
target-specific value expectations on TESTS edges. A wrapper's assertion cannot
by itself enforce its inner policy call. All semantic relationships remain
hypotheses; no constraint matching establishes human intent or complete coverage.

The original nine test cases are now **exposed development** data. Their files,
labels, freeze and historical reports are unchanged. Original 12-case and exposed
9-case development metrics are all 1.0 after tuning; these are not test claims.

Nine fresh cases in `prospective_v3` were authored only after detector freeze, then
inputs/labels were frozen before inference. `freeze-v3.json` expands source hashing
to supporting models, validation, configuration, input loader and lexical rules.
The same AI author created these provisional labels, so this is chronological
holdout with selection/annotation bias, **not independent validation**.

| Task | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: |
| Assumptions | 4 / 1 / 0 | .8000 | 1.0000 | .8889 |
| Relationships | 17 / 0 / 1 | 1.0000 | .9444 | .9714 |
| Promotions | 2 / 1 / 1 | .6667 | .6667 | .6667 |

Actual report: `benchmarks/results/v3-priority1-test.json`. Remaining errors:
spelled-out human duration (three weeks) is not normalized; numeric prose does not
link to a constant-return implementation. No tuning followed test exposure. These
scores are not directly comparable to milestone 04's different test population.
Priority-1 verification: **110 backend tests passed**, including all 102 previous
tests. The existing Starlette/httpx deprecation warning remains.

```powershell
.venv/Scripts/python.exe -m trustlens.evaluation --split test --input-root benchmarks/prospective_v3 --annotations benchmarks/annotations/prospective-v3.json --freeze benchmarks/freeze-v3.json --output .local/v3-test.json
```

This reproduces priority 1 at its commit. Later algorithm changes deliberately
invalidate the freeze; historical predictions remain available for scoring. Do
not rewrite old manifests to make new algorithms appear pre-frozen.

## Priority 2 — semantic discovery and graph audit

Both semantic methods share the same bounded numbered input, classification hints
(not authorship proof), strengthened decision/authorization/promotion instructions,
schema, temperature, token ceiling, timeout and one-call/no-retry policy. Adapter
validation now rejects swapped requirement/generated roles, non-function TESTS
targets, oversized inputs, provider refusals and truncated responses. Failures do
not fall back to static/demo findings. Raw validated semantic relationships remain
stored separately from merged graph relations so static corroboration does not
erase model provenance. Legacy analyses default these additions to empty/null.

`Analysis.llm_run` records a credential-free request hash, returned model identifier,
finish reason, elapsed time and token usage **only if the provider supplies it**.
Evaluation predictions retain this metadata and validated finding/relationship/
promotion evidence. Missing usage is null, not estimated. Credentials/headers are
never written to these artifacts. Provider usage/model metadata is self-reported.

Credential availability was checked without printing values: API key/model absent.
Actual LLM-only/hybrid attempts are `skipped`, metrics null, in
`v3-llm-only-status.json` and `v3-hybrid-status.json`. No comparative model result is
claimed. Semantic regression uses explicitly mocked HTTP, not research evidence.
Verification: **116 backend tests**, **15 frontend tests**, production TypeScript/
Vite build passed. The frontend change only extends API types; no UI redesign.

## Priority 3 — observed counterfactuals connected to provenance

`python -m trustlens.controlled_experiments --experiment <name> --output <path>`
runs only fixed first-party functions and compiled-in inputs. The original shipping
CLI is preserved. Registry entries accept no repository, source, expression or
dynamic import. Decimal inputs are fixed, CPU work is tiny and bounded.

| Experiment | Observed differing cases / inputs | Interpretations |
| --- | --- | --- |
| shipping-basis | 2 / 6 | Eligibility before vs after discounts |
| cancellation-window | 3 / 6 | Until start vs minimum 24 hours before start |
| retention-window | 2 / 5 | Keep through 30 days vs indefinitely |

Actual artifacts: `shipping-observed-v2.json`, `cancellation-observed-v1.json`,
`retention-observed-v1.json` in benchmark results. Reports retain inputs, outcomes,
source hashes and exact first-party variant line quotes. These are observations
of alternative trusted fixtures, **not repository-code execution or LLM results**.

POST `/api/analyses/{analysis_id}/findings/{finding_id}/verifications` accepts only
`experiment` (one registry name) and nonempty `mapping_note`. The server runs the
fixed experiment; it never accepts uploaded observed outcomes. GET on the same path
returns independent records. Example body:

```json
{"experiment":"shipping-basis","mapping_note":"Compare the before/after-discount interpretations cited in this synthetic finding; not a claim about repository execution."}
```

Additive SQLite schema 2 stores append-only verification records independently of
immutable analysis JSON and human decision events. Observation and graph write are
atomic. Builder 5 adds VerificationResult nodes, with exact stored attachment data,
and curated SUPPORTS mapping edges that remain hypotheses. It does not mark a
semantic relationship observed, change detection scores, or authorize a finding.
Records survive restart, lazy graph rebuilding and subsequent human decisions.
Invalid provenance or unsupported execution requests are rejected.

Verification: **121 backend tests passed**. Tests cover fixed boundaries, unknown
registry entries, extra code fields, whitespace mapping, persistence/reopen,
approval independence, original payload retention, FK/integrity and rollback.
The workspace user's database was not modified; tests use temporary databases.

## Priority 4 — blinded review, agreement and adjudication

Packet generation now refuses to overwrite a nonempty folder. Evaluation-only
`--input-root` supports each frozen input version. It still reads no annotations
or predictions. A fresh packet was generated to `.local/blind-p4-review` with
numbered source, revision/hash bindings, and empty labels.

The review tool now prepares adjudication packages from two completed, distinct,
independently attested reviewer IDs. It retains both full source reviews and hashes,
enumerates exact-unit disagreements, and requires an explicit include/exclude plus
reason for each, final per-case rationale and completed adjudicator attestation.
Finalized labels preserve the audit; the independent scoring gate reconstructs the
labels from it and rejects a mismatch. Self-declared IDs/attestations are not
authenticated identities or proof of blinding. No human judgment is generated.

Agreement reports preserve exact-unit pairwise F1 and add Cohen's kappa for the
**enumerated scenario-level presence/absence task**, separately named. This is not
unit-level kappa: an unbounded universe of absent semantic links is not assumed.
Uniform/empty marginal cases yield null kappa. There are no actual human review
files, so agreement/adjudication/independent-effectiveness results remain **pending**.
Synthetic unit-test reviewers are only regression inputs, never research data.

```powershell
.venv/Scripts/python.exe -m trustlens.benchmark_review --input-root benchmarks/prospective_v3 --prepare-adjudication .local/reviewer-a.json .local/reviewer-b.json --output .local/adjudication.json
# Humans resolve decisions/rationales and explicitly attest in that package:
.venv/Scripts/python.exe -m trustlens.benchmark_review --input-root benchmarks/prospective_v3 --finalize-adjudication .local/adjudication.json --output .local/adjudicated-labels.json
```

Verification: **123 backend tests passed**, including incomplete/tampered audit,
same reviewer, packet overwrite prevention and a known kappa calculation. No
reviewers were contacted. Independent review remains an external-input limitation.

## Priority 5 — reproducible component study

`trustlens.research` runs prediction-first paired ablations and generates JSON,
prediction artifacts and a Markdown report. The final freeze covers **all backend
module** hashes, inputs, planned variants, resampling count and seed. One validated
semantic response can be paired as direct LLM-only promotions versus hybrid graph
joins with identical input/prompt/budget and no additional model calls. Real
semantic evidence/usage is retained; absent credentials yield skipped/null results.

Static ablations hold findings and candidate context fixed: citation-only promotion,
no target-specific value guard, and no prose implementation links. Citation-only
context already used relationship discovery, so it is **not** a fully graph-free
detector. Weakened research graphs are never persisted to the app. Assumption F1
is identical across these ablations by design; they test promotion/linkage
contributions, not end-to-end candidate discovery causality.

After all source changes, the study code/plan were frozen before **11 fresh**
`prospective_final` cases were authored, frozen and first scored. The same AI author
knew previous failures: provisional synthetic labels carry selection/annotation
bias. No code/test case was tuned after exposure. Original milestone-04 inputs,
labels and freeze are byte-unchanged from the starting Git revision.

Actual [final-study-v4.md](../benchmarks/results/final-study-v4.md) includes full
metrics/errors; neighboring JSON/prediction files retain hashes and raw evidence.

| Full static task | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: |
| Assumptions | 6 / 1 / 1 | .8571 | .8571 | .8571 |
| Relationships | 21 / 0 / 1 | 1.0000 | .9545 | .9767 |
| Promotions | 4 / 1 / 1 | .8000 | .8000 | .8000 |

| Promotion variant | F1 | Delta vs full | Paired 95% bootstrap delta interval |
| --- | ---: | ---: | --- |
| Full static graph | .8000 | — | — |
| Citation-only | .7273 | -.0727 | [-.2571, .0000] |
| Without value guard | .6667 | -.1333 | [-.3556, .0000] |
| Without prose links | .6667 | -.1333 | [-.5000, .0000] |
| LLM-only / hybrid | not measured | — | skipped: no credentials |

Intervals resample paired scenarios 2000 times, seed 0. **All include zero**.
This small set supports component inspection, not a significant, general,
independently validated or causal effectiveness claim. Comparing this .8 promotion
F1 with milestone-04's .333 would mix different test populations.

Retained errors: r02's spelled-out one-day authorization is incorrectly flagged
despite equivalent 24-hour behavior; r08's delivery/retry prose misses lexical
requirement alignment and its numeric prose implementation link. No post-test fix
was made. Duplicates, undefined denominators and errors remain explicit; failed
variants have no aggregate score.

The study separately reruns three controlled experiments (17 inputs, 7 differing
cases). Observations are **not** detector inputs or predicted labels. No accuracy
gain is attributed to them. Human correctness, time and workload remain unmeasured
without participants. See [RESEARCH_VALIDATION.md](RESEARCH_VALIDATION.md).

```powershell
.venv/Scripts/python.exe -m trustlens.research --input-root benchmarks/prospective_final --annotations benchmarks/annotations/prospective-final.json --freeze benchmarks/freeze-final-v4.json --include-llm --output .local/final-study.json
.venv/Scripts/python.exe -m trustlens.benchmark_review --input-root benchmarks/prospective_final --output .local/new-blinded-packet
.venv/Scripts/python.exe -m pytest -q
```

`--include-llm` makes one real call per case only when configured. A frozen source/
input mismatch fails closed; use new versions after future detector changes.
Share packets without reports or labels. Runtime versions are in
`benchmarks/results/runtime-v4.json`; existing lockfiles remain unchanged.

Final verification: **128 backend tests**, **15 frontend tests**, production build
passed. Regressions cover label isolation, prediction-before-scoring, meaningful
ablation negatives, bootstrap math, paired-response orchestration (mocked only in
tests), skips and incomplete variants. One existing Starlette/httpx warning remains.
No live GitHub/provider/browser check is claimed, no dependency was added, and no
user workspace database was modified.

## Remaining priorities and external limits

1. Obtain independent blinded annotations/adjudication and an independent author
   for less templated, claim-level next-version inputs. Existing tests are exposed.
2. Supply real server-side provider credentials and run paired semantic/graph
   comparisons, usage reporting and repeated runs. No model metrics exist yet.
3. Run the planned participant comparison of source-only, graph, and graph plus
   controlled observations. Behavioral sensitivity alone is not proof of human
   decision support.

Feasible implementation work for all five priorities is complete in five local
commits. Actual independent annotations, participant outcomes and unavailable model
results remain external-input limitations rather than substituted evidence.

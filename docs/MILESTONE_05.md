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

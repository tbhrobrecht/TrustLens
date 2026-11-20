# Feasibility and empirical validation · milestone 04

## Siemens mentor direction

Matthias emphasized that a technically feasible, well-validated concept is more
valuable than a production-ready tool that requires long-term hosting and
maintenance. TrustLens is a local research PoC. Its deliverables are bounded
algorithms, reproducible experiments, inspectable errors, and evidence for or
against effectiveness. UI redesign, hosting, enterprise readiness, new services,
and additional integrations are outside this milestone. Existing review and graph
functionality remain available.

## Implemented changes

- Static detector version 2 considers generated specification clauses separately
  from implementation links. A spec/code disagreement no longer hides a spec
  assumption. It matches a unique lexical requirement with at least two shared
  normalized tokens, then checks explicit unresolved-choice cues or introduced
  `before`, `after`, `only`, `exclusively`, or `via` qualifiers. Relevant requirement
  lines are considered together for qualifier presence. This is an omission
  signal, not semantic entailment or proof of absent authorization.
- Clear illustrative/tentative wording suppresses a candidate. This is deliberately
  conservative pattern matching; it does not recognize every example formulation.
- A prose/code link can match shared function-identifier vocabulary and an exact
  string literal returned by a unique one-statement function. Its distinct
  `prose_identifier_literal_v2` rule and exact endpoint quotes remain inspectable.
  This does not implement unrestricted natural-language semantic equivalence.
- Automatic promotion now requires a direct call with a syntactic value
  expectation (or direct truth assertion). Type, existence, reflexive-call, and
  unrelated checks do not qualify. TESTS still records a resolved asserting call
  even when that call does not enforce policy. This filter does **not** establish
  that a selected input distinguishes all alternatives or that a test passed.
- Discovery remains bounded (200 functions, 100 relationships, 20 findings), with
  hypothesis provenance, exact source validation, no fixture-ID branches, and no
  repository execution. The graph builder advances to version 3; cached graphs
  rebuild from stored predictions without rerunning detection or changing
  independent decisions. No SQLite schema change is needed.

## Development / prospective test protocol

The original 12 cases in `benchmarks/inputs` remain the **development** set.
Their errors were used to guide changes, so improvements on them are tuning
results. The new nine cases in `benchmarks/test_inputs` cover retention, exports,
shipping, and notifications. Their anonymous IDs do not encode expected labels.
The API continues to list only development fixtures; test inputs are CLI-only.

The five core detector/prompt/graph source hashes were frozen **before** the new
inputs were authored or scored. Input hashes were then frozen before prediction.
`benchmarks/test-freeze-v1.json` records these hashes and timing. Test evaluation
refuses a mismatch. After the initial measurement, fixture newline bookkeeping was
canonicalized for Windows/Linux reproducibility; the manifest records this change.
Original raw hashes and detector hashes were checked unchanged, and repeated task
unit sets were verified identical. `.gitattributes` fixes source/fixture LF checkout
and the benchmark loader normalizes CRLF to LF. GitHub ingestion remains unchanged.

This is a **prospective, single-author synthetic test**, not independently sampled
real-world data. The same AI author wrote the detector and provisional labels,
knowing the development failures. This introduces selection/annotation bias even
with the chronological freeze. Do not describe these labels as independent ground
truth or these scores as independently validated effectiveness. All cases remain
small Python fixtures; realistic failure categories do not make them real projects.
Now that test errors are exposed, use them as future development material and
create a new prospective test version for further effectiveness claims. Do not
silently rewrite this freeze or tune against this version and call it held out.

Annotations are in `benchmarks/annotations`, outside both input roots. Prediction
artifacts are written before scorer-only labels are opened. Annotation paths and
labels are absent from snapshots, detector arguments, graphs and model prompts.
The existing annotation-isolation tests remain. Reports separately identify split,
input/algorithm/prompt hashes, model, budgets, per-case predictions/errors, label
hashes, duplicates, and undefined denominators. Errors produce no aggregate score.
Metrics remain exact-anchor micro precision/recall/F1; they do not assess every
rationale, calibration, or all potentially valid links within a clause.

## Independent review workflow (ready; review not performed)

Follow [ANNOTATION_PROTOCOL.md](ANNOTATION_PROTOCOL.md). The packet generator reads
inputs only and writes numbered sources and an **empty** label template. A reviewer
must label from source without predictions or provisional annotations, explain all
positive/negative judgments, and resolve uncertainties. Packet hashes and per-case
snapshot revisions bind reviews to inputs. A second review can be compared with
exact-unit pairwise F1 and disagreements for adjudication. No reviewer agreement
result has been measured yet.

`--require-independent` withholds metrics until labels contain a named, completed
independent-review attestation and pass ID/hash/revision/source-range validation.
This is a self-declared research-process attestation, not authenticated identity or
proof of independence. Actual human review is still required. The recorded
`independent-v2-test.json` status is `awaiting_independent_review`, with null metrics.
No messages were sent to reviewers.

## Measured results

These are actual local CLI runs, with zero duplicate prediction units. No test
case was changed or detector retuned after observing the test results.

| Method / split | Task | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | --- | ---: | ---: | ---: |
| Static v1 / development (historical) | Assumptions | 6 / 1 / 3 | .8571 | .6667 | .7500 |
| Static v1 / development (historical) | Relationships | 20 / 0 / 1 | 1.0000 | .9524 | .9756 |
| Static v1 / development (historical) | Promotions | 3 / 1 / 2 | .7500 | .6000 | .6667 |
| Static v2 / development (12 cases) | Assumptions | 9 / 0 / 0 | 1.0000 | 1.0000 | 1.0000 |
| Static v2 / development | Relationships | 21 / 0 / 0 | 1.0000 | 1.0000 | 1.0000 |
| Static v2 / development | Promotions | 5 / 0 / 0 | 1.0000 | 1.0000 | 1.0000 |
| Static v2 / prospective test (9 cases) | Assumptions | 4 / 3 / 1 | .5714 | .8000 | .6667 |
| Static v2 / prospective test | Relationships | 16 / 0 / 1 | 1.0000 | .9412 | .9697 |
| Static v2 / prospective test | Promotions | 1 / 2 / 2 | .3333 | .3333 | .3333 |

Reports/predictions: `benchmarks/results/static-v2-development.*` and
`static-v2-test.*`. Historical v1 artifacts remain unchanged. Perfect development
scores do not generalize to the new cases. Low promotion performance is evidence
against treating the current rule as a reliable detector on broader prose.

Test error analysis (retained, not tuned away):

| Case | Observed error | Missing capability |
| --- | --- | --- |
| t01 | Missed 90-day retention choice and promotion | Implicit numeric decision gaps without qualifier/cue |
| t03 | False assumption and promotion | Walkthrough/example wording beyond the narrow suppression patterns |
| t06 | False assumption and promotion | Authorization expressed with synonyms: electronic mail exclusively / email only |
| t08 | Missed TESTS relationship and promotion | Module-qualified import/call resolution |
| t09 | False assumption | Distinguishing preserved ambiguity from a newly selected decision |

## LLM-only / hybrid comparison status

Server-side settings were checked without printing secrets: neither API key nor
model was available. LLM-only and hybrid runs on **both** splits were attempted
and explicitly **skipped**, with null metrics in the four `*-v2-*.json` status
files. No provider calls or substitute predictions occurred. Mocked adapter tests
are integration checks, not evidence of LLM accuracy. No model-vs-static advantage
or empirical graph ablation is claimed.

For configured runs, both semantic methods send the same numbered files, prompt,
structured schema, temperature (default 0), and maximum output tokens (default
6000), with one request per case, 90-second timeout and no retries. Static/hybrid
share file-selection bounds. Reports retain the limits and prompt hash. LLM-only
scores **direct model** promotion proposals; hybrid scores semantic findings joined
through discovered graph links, including explicitly proposed links. It does not
replace failed LLM findings with static predictions. The provider must support
`temperature`, `max_tokens`, and JSON-schema output; incompatibility is an error.
Actual token usage/cost and repeated-run variance are not measured here.

## Controlled shipping counterfactual

The stable prediction-first harness and passing regressions support a deliberately
small CLI experiment in `trustlens.counterfactual`. It runs **only two fixed,
first-party Decimal functions**, choosing eligibility before vs after discount
with threshold strictly above 100. The CLI accepts an output path, never a
repository, function, source path, expression, or user code. Repository ingestion
still never executes code. No subprocess or execution infrastructure was added.

`benchmarks/results/shipping-counterfactual-v1.json` is a typed `VerificationResult`
with `evidence_kind=observed_controlled_execution`, source hash and exact function
line quotes, fixed input hash, and all six observations. It is separate from LLM
predictions, graph hypotheses, review status and detection metrics. It is not
attached to an arbitrary repository or used to promote any finding to verified.

| Subtotal | Discount | Before basis | After basis |
| ---: | ---: | --- | --- |
| 99 | 0 | false | false |
| 100 | 0 | false | false |
| 101 | 0 | true | true |
| 120 | 30 | true | false |
| 120 | 20 | true | false |
| 150 | 20 | true | true |

**Two of six cases differ.** This establishes behavioral sensitivity in these
fixed implementations. It does not establish intended policy, human approval,
correctness of ingested code, general counterfactual discovery, or observed LLM
behavior. Money, threshold and input matrix are fixed; no general sandbox exists.

## Reproduce

Run from the repository root after installing the existing backend:

```powershell
.venv/Scripts/python.exe -m pytest -q
.venv/Scripts/python.exe -m trustlens.evaluation --output .local/dev-v2.json
.venv/Scripts/python.exe -m trustlens.evaluation --split test --output .local/test-v2.json
.venv/Scripts/python.exe -m trustlens.benchmark_review --split test --output .local/blind-test-review
# Exits 1 with awaiting_independent_review until real review is supplied:
.venv/Scripts/python.exe -m trustlens.evaluation --split test --require-independent --output .local/independent-test.json
# After independent review, add --annotations <reviewed-labels.json> to that command.
# Only with actual server-side credentials (otherwise skipped):
.venv/Scripts/python.exe -m trustlens.evaluation --split test --method llm_only --output .local/llm-test.json
.venv/Scripts/python.exe -m trustlens.evaluation --split test --method hybrid --output .local/hybrid-test.json
.venv/Scripts/python.exe -m trustlens.counterfactual --output .local/shipping-observed.json
```

Application startup is unchanged; see README. No UI redesign or new dependencies.
Verification: **102 backend tests**, **15 frontend tests**, and the TypeScript/Vite
production build passed. See [verification record](verification.md) for checks,
the existing deprecation warning, and unexecuted live/browser integrations.

## Next three priorities

1. Obtain independent blinded labels, resolve disagreements, and rerun scoring
   against adjudicated labels. Recruit an independent author for the next frozen
   test version, with less templated repositories and claim-level units.
2. Run configured LLM-only/hybrid comparisons on identical budgets, then repeat
   runs and a graph-link ablation. Retain provider failures, raw validated evidence,
   usage and model/version details; do not infer performance from mocked tests.
3. Address numeric implicit choices, preserved ambiguity, semantic authorization,
   and qualified calls using development cases. Test any revisions on a **new**
   frozen split. Expand controlled first-party counterfactual inputs only when
   needed to test a concrete detection/impact hypothesis.

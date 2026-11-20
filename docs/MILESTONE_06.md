# Executable research workflows

This continuation implements the software behind independent review, repeated
provider comparison and participant validation. Human judgments, recruitment and
provider results are never synthesized. The PoC remains local and bounded.

## Review integrity and saved-prediction scoring

Review JSON now has a strict typed schema. Python function/assertion labels must
cover actual complete AST nodes. Promotion labels require an annotated assumption
and a specification/function/assertion witness chain. These structural checks do
not adjudicate semantics. Non-Python code retains range/type checks. Adjudication
checks exact case IDs and returns a detached audit snapshot.

`trustlens.review_scoring` binds saved predictions to current input revisions and
scores them against later labels **without rerunning inference or contacting a
provider**. Independent labels are required by default; missing attestations yield
null metrics and an awaiting-review status (CLI exit 1). `--allow-provisional`
explicitly permits synthetic-label diagnostics without claiming independent review.
Duplicate scenario IDs/revision mismatches fail closed, incomplete/skipped variants
stay unscored, and existing output files cannot be overwritten.

```powershell
.venv/Scripts/python.exe -m trustlens.review_scoring --predictions benchmarks/results/final-study-v4.predictions.json --input-root benchmarks/prospective_final --annotations .local/adjudicated-labels.json --output .local/reviewed-scores.json
```

Actual readiness run against the existing provisional labels is recorded in
`benchmarks/results/review-rescore-readiness-v5.json`: awaiting independent review,
no independent metrics. A regression-only provisional rescore reproduces historical
promotion F1 .8; this is not new inference or a fresh effectiveness measurement.
Verification at this step: **130 backend tests passed**. Original frozen inputs,
annotations and historical reports remain unchanged. New backend modules naturally
invalidate old whole-source freezes; use saved predictions or the archived commit
for old studies instead of rewriting their manifests.

## Repeated, resumable model comparisons

`trustlens.model_comparison` creates an immutable model/repeat/scenario plan with
frozen source/input/provider hashes, selection/token/temperature limits and a hard
call ceiling. Plans allow 1–10 repeats, up to five explicitly selected model IDs
and at most 300 total calls (default ceiling 60). One provider response supplies
both semantic conditions. A static baseline uses identical selected inputs.

Each request first writes an exclusive started marker, then a hashed validated
result. Resume reuses completed records; errors are retained. A started request
without a result is interrupted/unknown and is never silently replayed. Create a
new explicit version after investigating it. Cached responses are revalidated
against source, model, evidence and absence of human decisions. Credentials are
never saved. Source/provider/budget changes invalidate a plan. No implicit retries.

Scoring is separate from inference, requires independent labels by default and
retains incomplete/skipped repeats with null metrics. It reports per-repeat P/R/F1,
descriptive promotion-F1 variation and provider token usage counted once per actual
response. Missing usage remains null. Repeats are not extra independent scenarios.

```powershell
# Select real model identifiers supported by your configured provider:
.venv/Scripts/python.exe -m trustlens.model_comparison plan --input-root benchmarks/prospective_final --models MODEL_ID --repeats 3 --max-calls 40 --output .local/comparison-plan.json
.venv/Scripts/python.exe -m trustlens.model_comparison run --plan .local/comparison-plan.json --input-root benchmarks/prospective_final --output .local/comparison-run
.venv/Scripts/python.exe -m trustlens.model_comparison score --predictions .local/comparison-run/PREDICTION_SUMMARY.json --input-root benchmarks/prospective_final --annotations .local/adjudicated-labels.json --output .local/comparison-scores.json
```

Actual readiness: `model-comparison-readiness-v5.json` records absent credentials
and model, zero provider calls, null real model metrics. No model ID was invented
for a reported run. HTTP/model substitutes exist only in temporary unit tests.
Verification: **133 backend tests passed**; targeted checks additionally passed
after adding revision/usage validation. Real effectiveness remains unmeasured.

## Participant workflow: implemented, no participants simulated

`trustlens.participant_study` prepares a bounded, counterbalanced three-condition
study: source/candidate evidence, graph, and graph plus controlled observations.
Planned slots occur in groups of three (3–30), with at most 300 trials. Each slot
sees each case once; every case has equal allocation across conditions. Task order
is seeded. Common source/candidate content is identical across conditions. Only
the corresponding condition receives graph/observation data. Fixture correspondence
requires a coordinator-supplied source anchor and explanation, never a gold label.

Preparation reads no annotations. Readable Markdown provides numbered source,
relationship tables and actual fixed-variant outcome tables; matching JSON is
retained for audit. Both formats are integrity-checked. Only assigned participant
folders may be shared; the coordinator plan, labels and reports stay private.
Software cannot authenticate people or enforce actual blinding. Facilitation and
consent/data-handling agreement with tutor/sponsor are still required.

The local collection database is separate from application reviews. Explicit
consent precedes tasks; starts preserve their original time, assigned order is
enforced, submitted responses cannot be overwritten, and withdrawals stop further
collection. Raw withdrawn records remain auditable but are excluded from analysis.
Timing is wall-clock, not measured attention. The fixed protocol excludes responses
over 3600 seconds from timing summaries only; their decisions remain retained.
Workload uses 1–7 and confidence 0–1; blank rationales/invalid values are rejected.

Research assessments are `request_clarification`, `no_clarification` or
`insufficient_context`; none authorizes an application finding. Missing responses
are never scored as incorrect. Correctness requires completed independent labels:
an independently labeled choice implies clarification; an independently labeled
negative implies no clarification. Abstention is reported and counts incorrect in
that binary assessment. Descriptive participant-paired differences are reported
only when actual responses and independent labels exist; no causal claim is made.

An actual preparation run created **6 planned slots, 30 tasks (10 per condition)**
under `.local/participant-study-v2`. Actual consent count and response count are
**zero**; all human accuracy/time/workload metrics remain null. Current readiness
is `participant-study-readiness-v2.json`. The v1 readiness artifact archives the
earlier empty prototype before readable-material hashes were added. No humans
were recruited/contacted or represented by synthetic outcomes.

```powershell
.venv/Scripts/python.exe -m trustlens.participant_study prepare --input-root benchmarks/prospective_final --mappings benchmarks/participant-mappings-v1.json --slots 6 --seed 42 --output .local/new-study
.venv/Scripts/python.exe -m trustlens.participant_study tasks --workspace .local/new-study --participant P001
# The following are for a real facilitated participant session only:
.venv/Scripts/python.exe -m trustlens.participant_study consent --workspace .local/new-study --participant P001 --confirm
.venv/Scripts/python.exe -m trustlens.participant_study start --workspace .local/new-study --participant P001 --task TASK_ID
.venv/Scripts/python.exe -m trustlens.participant_study submit --workspace .local/new-study --participant P001 --task TASK_ID --assessment request_clarification --rationale "PARTICIPANT_RATIONALE" --confidence 0.7 --workload 3
.venv/Scripts/python.exe -m trustlens.participant_study analyze --workspace .local/new-study --input-root benchmarks/prospective_final --annotations .local/adjudicated-labels.json --output .local/human-study-results.json
.venv/Scripts/python.exe -m trustlens.participant_study export --workspace .local/new-study --output .local/raw-study-audit.json
```

Verification: **137 backend tests passed**. Tests cover balanced allocation,
condition isolation, identical common evidence, no label access, material tampering,
consent/order enforcement, timing, immutable submission, withdrawal, missingness,
and independent-label gating. Artificial test respondents exist only in temporary
test databases, never in reported research data. No application DB was changed.

## Continued development: quantity/prose generalization

After completing the three workflows, development continued on the detector's
documented missed authorization/prose cases. Discovery v4 normalizes conventional
English quantity words through 999 adjacent to supported units, exact time-unit
equivalences, common plural forms, and uniquely attributed numeric prose/literal
returns (including functions with docstrings). Numeric prose links require two
shared identifier words and a supported quantity; naked shared IDs do not link.
Empty string returns do not establish prose correspondence. These are bounded,
uncalibrated correspondence hypotheses, not unit/intent/runtime verification.

All prose rules now participate in the prose-link ablation. New study freezes also
pin selection/provider/model/token settings so changed budgets cannot silently
reuse a frozen protocol. Exposed v4 cases were explicitly used as development data
and now score 1.0 on all tasks. That tuned result is not a held-out claim.

After source, variants and budgets were frozen, **10 fresh** scenarios were
authored/frozen/scored. Labels remain provisional and single-AI-author; source/input
hashes and chronology do not remove selection/annotation bias. Historical frozen
sets, labels and reports are unchanged. Actual [detector4-study-v5.md](../benchmarks/results/detector4-study-v5.md):

| Task | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: |
| Assumptions | 5 / 1 / 0 | .8333 | 1.0000 | .9091 |
| Relationships | 19 / 1 / 0 | .9500 | 1.0000 | .9744 |
| Promotions | 3 / 2 / 0 | .6000 | 1.0000 | .7500 |

Citation-only promotion F1 is also .7500; without the assertion guard .6667;
without prose links .4000. Paired intervals include zero; no general improvement
or independent effectiveness claim follows. Results on different test populations
must not be presented as controlled before/after gains.

Retained errors: q05 numerically matches despite minutes/hours conflicting in code
documentation/specification; q06 incorrectly flags a choice inside an explicitly
authorized range. Neither error was tuned away after exposure. Observations remain
separate (shipping 2/6, cancellation 3/6, retention 2/5), and LLM methods are skipped.

```powershell
.venv/Scripts/python.exe -m trustlens.research --input-root benchmarks/prospective_detector4 --annotations benchmarks/annotations/detector4-test.json --freeze benchmarks/freeze-detector4-v5.json --include-llm --output .local/detector4-study.json
```

At this checkpoint **151 backend tests**, **15 frontend tests**, and production
TypeScript/Vite build passed. Existing deprecation warning remains. No new
dependencies, UI redesign, external communication or untrusted execution occurred.
Actual model comparisons, independently reviewed labels and human outcomes still
require provider configuration and real participants/reviewers.

## Continued validation: uncertain reviews and novel adjudicator findings

An end-to-end review check exposed a mismatch: uncertainty could be recorded but
could not enter adjudication. Comparison/preparation now accepts completed
reviewers' unresolved notes, reports counts, and requires a retained resolution
for each before final scoring. Source notes stay in the audit; finalized labels
have no unresolved uncertainties. An adjudicator may explicitly add a new unit
missed by both reviewers, with a reason. Existing units still use their original
disagreement decisions. Additions undergo the same syntax/range/witness checks.
No labels are generated by AI.

Verification: **152 backend tests passed**, alongside the earlier **15 frontend
tests and production build**. This subsequent review-tool fix does not tune the
detector, but deliberately invalidates the whole-backend v5 source freeze.
The experiment is reproducible at local commit `1759e44`; its inputs/labels/
predictions are unchanged. Current code can rescore archived predictions:

```powershell
# Explicit provisional diagnostic, not independent validation:
.venv/Scripts/python.exe -m trustlens.review_scoring --predictions benchmarks/results/detector4-study-v5.predictions.json --input-root benchmarks/prospective_detector4 --annotations benchmarks/annotations/detector4-test.json --allow-provisional --output .local/archived-detector4-scores.json
```

For real review omit `--allow-provisional` and supply completed adjudicated labels.
Output paths are protected; select a new result filename. Remaining empirical
requirements are actual provider configuration, independent reviewers/adjudication
and consented participant responses. These metrics remain absent/null. No claim
of fully validated general detection is made.

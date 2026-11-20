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

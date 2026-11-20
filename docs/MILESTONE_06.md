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

# Independent annotation protocol

> The continuation adds audited adjudication and separately scoped scenario-
> presence Cohen's kappa: [MILESTONE_05.md](MILESTONE_05.md), priority 4. No human
> annotations have been obtained. Use `--input-root` for the desired frozen suite.
> Packet generation refuses nonempty output directories to protect reviewer work.

This protocol supports review; it is not evidence that review has occurred.
The provisional development/test labels were written by the detector's AI author.
Independent human annotation and adjudication remain pending.

## Blinding and sequence

1. A coordinator generates a packet with `python -m trustlens.benchmark_review
   --split test --output .local/blind-test-review`. Give reviewers only that folder
   and this protocol. Withhold predictions, provisional annotations, error tables,
   and detector-specific heuristics until initial labels are complete. Do not send
   a full source checkout containing results as a supposedly blinded packet.
2. Choose reviewers who did not author/tune the detector or provisional labels.
   Record name or study ID in `review.reviewer`. Reviewers work separately. The
   tool cannot authenticate their identity or enforce that they stayed blinded.
3. Read every input file, without executing it. Fill a copy of
   `labels.template.json`; never edit input files or their hashes. Numbered sources
   are presentation aids; anchor line numbers refer to the original file text.
4. Every case needs a rationale for positives **and negatives**. Put uncertain
   judgments in `uncertainties` initially. Discuss disagreements only after both
   reviews are saved. Completed primary reviews may retain notes for adjudication;
   the package requires a resolution for each. Retain original reviews and an audit
   with reasons/reviewer IDs. Units missed by both reviewers may be entered as
   reasoned adjudicator additions; existing units use disagreement decisions.
5. Set `review.independent_of_detector_author=true`, `review.completed=true` and
   `annotation_status="independently_reviewed"` only after real independent review
   and resolved uncertainties. This is an explicit attestation, not a generated
   identity. Empty templates or provisional labels do not satisfy the gate.

## Label definitions and units

Scope is the **selected synthetic requirement text**, declared human-authored for
this benchmark. Filename heuristics alone do not establish authorship in real
repositories. An absence judgment is about these inputs, not all project history.

- **Assumption:** a generated specification makes a consequential choice that the
  human requirements do not explicitly authorize. Include implicit ambiguity and
  an unimplemented specification choice. Exclude authorized paraphrases,
  illustrations/walkthroughs/tentative alternatives, and text that preserves an
  open question. A conventional implementation bug alone is not an assumption.
- **IMPLEMENTS:** a code function corresponds to a requirement/spec clause's
  selected behavior or concrete example. An illustrative example may have this
  artifact relationship while having no unauthorized adopted-policy assumption.
  Source is the full function definition/body; target is the minimal full clause
  line(s). Syntax correspondence does not mean human authorization.
- **TESTS:** an AST assertion calls a resolvable function, including an alias or
  module-qualified call. Source is the full assertion and target the full function.
  A type or reflexive check can have this relationship without enforcing a policy.
  Do not label a call without assert, unrelated function, or shared number as TESTS.
- **PROPAGATES_TO:** use only for a concrete downstream dependency with evidence
  not already represented by IMPLEMENTS/TESTS. Do not add redundant edges merely
  because two artifacts discuss the same topic.
- **Promotion:** an unresolved adopted choice is carried through a corresponding
  implementation and an assertion that enforces that choice. Type/existence or
  reflexive checks, examples, and authorized choices are negatives. Consider
  whether the assertion's expectation distinguishes the named choice; passing
  execution is neither required nor claimed.

Represent an anchor as `relative/path.py:2:4`, 1-based inclusive. Assumptions are
specification anchors. Relationship units are `["IMPLEMENTS", "service.py:2:3",
"specification.md:2:2"]` (or another justified kind/endpoints). Promotions are
`["specification.md:2:2", "tests/test_service.py:5:5"]`. Multiple claims on one line
can conflate under exact-anchor scoring; record that limitation rather than invent
a fake accuracy measure. Do not use titles or scenario IDs as predictions.

## Agreement, adjudication and scoring

```powershell
.venv/Scripts/python.exe -m trustlens.benchmark_review --split test --compare .local/reviewer-a.json .local/reviewer-b.json --output .local/agreement.json
.venv/Scripts/python.exe -m trustlens.evaluation --split test --annotations .local/adjudicated.json --require-independent --output .local/reviewed-test.json
```

The comparison validates IDs, input hashes/revisions, ranges, artifact kinds,
rationales and resolved uncertainties. It returns exact-unit pairwise F1 and
left/right disagreements, **not** independent ground truth, inter-rater accuracy,
or unit-level Cohen's kappa (there is no enumerated negative unit universe).
Scenario-level presence kappa is reported separately with its finite universe.
When both label
sets are empty, agreement F1 is undefined/null. Comparison retains unresolved-note
counts; final scoring requires resolved uncertainties and the complete audit.

The independent scoring gate checks the same structural bindings and review
attestation. It cannot check whether a rationale is semantically correct, whether
reviewers actually stayed independent, or whether every valid link was found.
Report original reviews, disagreement/adjudication counts and final label hashes
with any effectiveness claim. Do not tune against scored test results and reuse
the same split as unseen data. Do not claim independent effectiveness before this
process has actually happened.

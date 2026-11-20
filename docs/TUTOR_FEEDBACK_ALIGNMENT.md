# Tutor feedback alignment

## Siemens mentor direction · milestone 04

Matthias emphasized that feasible, well-validated concepts matter more than
production-ready tools requiring long-term hosting and maintenance. We therefore
prioritize bounded algorithms, independent review readiness, frozen prospective
test inputs, reproducibility, and honest error reporting. No UI redesign, new
infrastructure, hosting or integrations were added. [Milestone 04](MILESTONE_04.md)
records actual development/test metrics, the missing independent human review and
provider credentials, and a six-input fixed shipping experiment. Test F1 of .667
for assumptions and .333 for promotions does not support a broad effectiveness
claim. Perfect tuned development scores are not independent validation. The
historical technical response below remains relevant to the implemented graph.

The concept was approved with a critical condition: demonstrate substantial independent technical work beyond LLM API orchestration. A polished UI and generated findings alone are insufficient.

## Audit before this iteration

| Existing component | Working functionality | Gap |
| --- | --- | --- |
| Ingestion | Bounded public GitHub GETs, commit snapshots, no execution | No artifact provenance declaration or AST model |
| Analysis | Exact citation validation, curated demo, structured LLM adapter | Semantic detector depends on curated examples/LLM; no promotion algorithm |
| SQLite | Immutable analysis JSON and independent decision events | No persisted typed relationships or migration tracking |
| UI | Assumption Pool, source browser, alternatives, approval history | Graph label is roadmap-only |
| Tests | 28 backend and 5 frontend baseline tests | No graph, traversal, AST, or migration tests |

## Technical response

| Tutor concern | This iteration's contribution | Remaining work |
| --- | --- | --- |
| Independent algorithms | AST structure extraction, adjacency-index BFS, propagation paths, specific promotion pattern | Broader semantic linking, counterfactual analysis, risk ranking |
| Custom pipeline | Snapshot → AST/citation nodes → typed evidenced links → validation → relational persistence → queries | Explicit user-declared authoritative requirements |
| Meaningful database | Versioned additive node/edge/evidence-link tables; decision context retained | Cross-revision matching, identity, retention |
| Deterministic verification | Exact text/range checks, endpoint validation, migration/traversal/negative-case tests | Experimental alternate-behavior results; test assertions alone are not observed outcomes |
| Propagation complexity | Cycle-safe typed traversal returning witness paths and depth; code-to-test rule requires actual AST assertions | Evaluation on independently annotated repositories |
| Appropriate GenAI | Preserve semantic hypotheses and alternatives; mark LLM relationships as proposed | Provider integration tests and meaningful LLM/graph ablation |

The graph construction and algorithms must run without an LLM. A deterministic construction step does not make a semantic edge true: curated demo associations remain hypotheses and carry their rule and source evidence. Existing generated tests have undefined helpers; the graph must never imply they were executed or that they call the real implementation.

## Academic limits

Milestone 03 adds independently implemented expression-to-function matching, conservative import/assertion resolution, automatic typed graph construction, and exact-match evaluation/scoring with prediction-first artifact persistence. No ground-truth labels enter detectors or prompts. [Measured development-set results](EVALUATION.md) include errors and abstentions; they do not establish held-out accuracy. LLM-only/hybrid runners exist but their real-provider comparison is explicitly skipped while credentials are absent. The original curated demo remains clearly separate from automatic predictions.

This iteration is an implemented technical foundation, not proof of research novelty or detection accuracy. Do not count fixture annotations as independently discovered ground truth. Evaluation procedures, algorithm complexity, false-positive/negative examples, and integration limits are documented separately from test success.


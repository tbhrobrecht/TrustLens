# Development roadmap

> The five-priority continuation is locally implemented and verified; see
> [MILESTONE_05.md](MILESTONE_05.md). Next empirical work requires independent
> reviewers, real provider configuration and participants, with new frozen inputs
> for detector tuning. [RESEARCH_VALIDATION.md](RESEARCH_VALIDATION.md) distinguishes
> implemented measurements from the planned study. Older roadmaps are historical.

## Milestone 04: feasibility and validation first

Following Siemens mentor Matthias's direction, prioritize technically feasible,
well-validated concepts over an enterprise product with hosting/maintenance needs.
Implemented static v2 gap/prose/example improvements, a frozen nine-case prospective
split, blinded independent-review packets/gate, identical LLM request budgets and
a fixed six-input first-party shipping counterfactual. See [actual measurements
and limitations](MILESTONE_04.md). Independent human validation and live provider
comparison remain pending. The exposed test set must not be reused as unseen data.

1. Obtain independent blinded labels/adjudication and independently authored next
   test inputs, with claim-level scoring and less templated repository contexts.
2. Run configured LLM-only/hybrid comparisons and graph ablations with recorded
   budgets, repeated runs and model/provider details. Current runs are skipped.
3. Improve implicit numeric gaps, synonym authorization, preserved ambiguity and
   qualified calls using development data; score only on a new frozen test split.

No UI redesign, hosting, enterprise infrastructure or new integrations are planned
for the current PoC. The earlier roadmap sections below are historical milestones.

## Milestone 03 status and next priorities

Implemented automatic static/semantic relationship construction, a 12-scenario two-domain development benchmark, annotation isolation, prediction-first precision/recall/F1 scoring, optional direct LLM-only baseline, and existing-UI integration. See [EVALUATION.md](EVALUATION.md) for actual scores and skipped provider runs. Original milestone-02 scope below is retained as historical context.

1. Independent annotation review and held-out, less templated cases, including claim-level adjudication and assertions that call code without enforcing the selected interpretation.
2. Real configured LLM-only/hybrid evaluation with frozen model settings and graph/static-link ablations. Do not substitute mocks or static predictions for measured model performance.
3. Improve implicit ambiguity, prose/code equivalence, tentative/example handling, and qualified/relative import resolution. Keep uncertainty and abstention explicit. Counterfactual execution, cross-revision approval transfer, risk scoring, and participant studies remain later work.

## Current bounded iteration

- Preserve the original booking demo and explicit human review actions.
- Versioned additive SQLite graph storage; stable within-revision identities.
- Typed evidence-backed nodes/edges with provenance and uncertainty.
- Parse Python without executing it; extract files, classes, functions, branches, and assertions.
- Upstream/downstream traversal, witness propagation paths, and one promotion rule.
- Interactive graph from persisted backend data, source inspection, and current authorization.
- Regression, migration, graph, algorithm, and UI tests.

## Next three priorities

1. **Provenance and evaluation dataset:** user-declared authoritative requirements and generated artifact origins; shipping before/after-discount fixture; manually annotated positives and negatives across two domains, with LLM-only and graph ablations.
2. **Controlled counterfactual verification:** trusted fixture runner with fixed scenarios, time/resource bounds, before/after interpretations, and persisted `VerificationResult` data. Never execute arbitrary GitHub code. Report observed outcomes separately from predicted impact.
3. **Richer graph analysis:** cross-revision identity and explicit approval carry-forward, explainable heuristic risk prioritization, contradiction/missing-provenance diagnostics, and broader Python dependency resolution with ambiguity retained.

## Later

Background jobs/cancellation/token accounting, provider capability negotiation, authenticated teams, approval conflict policy, PR read-only checks, traceability graph scalability, VS Code integration, migrations/backup/retention tooling, and participant study (subject to agreement).

## Risks

Semantic links can be wrong despite exact citations; filename heuristics cannot establish human authorship. AST containment is not runtime dependency. Curated demo rules may overfit. Excluding proposed links reduces false certainty but may omit real propagation. A partial snapshot can hide requirements. Stable IDs are revision-local, not semantic cross-commit matches. Self-declared reviewers provide no identity guarantee. Test success does not establish calibrated research performance.


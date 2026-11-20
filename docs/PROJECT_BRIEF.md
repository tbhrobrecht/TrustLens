# TrustLens project brief

> Current continuation: [MILESTONE_05.md](MILESTONE_05.md) records algorithms,
> frozen component studies, observed counterfactuals and independent-review
> readiness. [RESEARCH_VALIDATION.md](RESEARCH_VALIDATION.md) separates measured
> evidence from planned human studies. Keep validation ahead of infrastructure;
> earlier status notes below are historical.

> Current milestone 04: [Feasibility and empirical validation](MILESTONE_04.md).
> Siemens mentor Matthias emphasized technically feasible, well-validated concepts
> over production tools needing long-term hosting/maintenance. The PoC prioritizes
> algorithms, reproducibility and measured effectiveness. Nine prospective test
> cases and blinded review tooling are added; independent annotation remains
> pending. A fixed first-party shipping counterfactual runs separately from
> repository ingestion and AI predictions. Older iteration boundaries below are
> historical, not the current implementation status.

Group 06, Heilbronn · Technical University of Munich × Siemens AG.

**TrustLens: Detecting and Managing Hidden Assumptions in AI-Generated Software** contributes to Siemens's “Judge or Trust? How Humans Stay the Decision Makers in Spec-Driven AI Development” within Human–AI Collaboration.

## Research problem

An agent can resolve an ambiguous requirement, repeat that resolution in specifications, code, tests, and documentation, and report passing tests without a human ever authorizing the interpretation. Technical correctness against a generated specification is different from authorized behavior.

Research question: How can we detect, trace, verify, and manage implicit assumptions introduced during AI-assisted development while retaining meaningful human control over consequential decisions?

Remain domain-independent; use public or synthetic repositories. Treat AI findings as hypotheses. Human authorization must be explicit, revision-specific, and independent of generated output.

## Four capabilities

1. **Decision Provenance Tracker:** requirements, assumptions, artifacts, evidence, and decisions linked through typed relationships.
2. **Assumption Promotion Detector:** interpretable patterns for an unresolved interpretation becoming a generated rule and test expectation. A downstream reference alone is insufficient.
3. **Counterfactual Impact Explorer:** compare alternate interpretations with observable outcomes in controlled, explicitly permitted fixtures; distinguish predictions from measurements.
4. **Human Decision Gate:** show context, alternatives, potential/measured impact, and clarification questions; persist Approve, Reject, and Clarify. Silence never authorizes.

## Iteration boundary

Preserve milestone 01's ingestion, Assumption Pool, evidence validation, provider adapter, and SQLite decision history. Add a persisted typed graph, AST-derived structures, deterministic traversal/propagation, one promotion pattern, and a real-data graph UI. SQLite remains sufficient. No arbitrary repository execution, new graph service, or LLM-generated authority is introduced.

The booking demo is the first integration fixture. The shipping example (“Orders above €100 qualify for free shipping”: before/after discounts) is the next controlled benchmark, not an implemented or evaluated result this iteration.

## Evaluation plan, not results

> Milestone 03 update: a 12-scenario, two-domain synthetic development benchmark and automatic static/semantic relationship pipeline are now implemented. Actual static metrics, annotation-isolation boundaries, known false positives/negatives, and skipped LLM comparisons are documented in [EVALUATION.md](EVALUATION.md). This is a single-author development set, not the independently reviewed or participant evaluation planned below. No counterfactual execution is implemented.

Prepare approximately 15–20 manually annotated cases across two small domains with assumption labels, relationship labels, promotion positives/negatives, and controlled counterfactual outcomes. Compare conventional testing, LLM-only review, and LLM plus TrustLens graph analysis. Include an ablation without graph rules to separate deterministic contribution from LLM performance.

Measure assumption and promotion precision/recall/F1, source/edge attribution accuracy, reproducible behavior differences, human decision correctness, review time/workload, and unnecessary clarifications. A study with at least five participants is planned, subject to course/sponsor agreement. Unit-test counts are not research accuracy metrics. Curated fixtures are integration examples, not an independent benchmark.


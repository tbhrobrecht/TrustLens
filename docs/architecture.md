# Architectural decisions · milestone 01

> Current: [MILESTONE_05.md](MILESTONE_05.md). SQLite schema 2 adds append-only
> controlled observations independently from AI analyses/decisions. Builder 5
> validates observation nodes and curated mapping edges. Research ablations run
> separately; weakened graphs are never persisted. No new service/dependency.

> Current milestone 04 is a local feasibility PoC, following Siemens mentor
> feedback. Static discovery v2, frozen prospective evaluation, blinded review
> packets, and a fixed first-party counterfactual CLI are documented in
> [MILESTONE_04.md](MILESTONE_04.md). Graph builder 3 rebuilds cached graphs using
> stored inputs/predictions without changing human decisions; SQLite schema remains
> 1. Observed shipping results are standalone typed JSON, separate from AI output,
> graph hypotheses and approvals. No general code runner or hosting was added.
> Earlier milestone boundaries below are retained as historical context.

> Milestone 03: [Automatic construction and evaluation](EVALUATION.md) adds a static/semantic discovery pipeline and isolated benchmark scorer. Stored analyses gain optional relationship/proposal fields with backwards-compatible defaults; graph rebuilding advances the builder version without changing SQLite table schema. Counterfactual execution remains deferred.

> Historical baseline retained. Iteration 02 extends this architecture as described in [Graph algorithms and contracts](GRAPH_ALGORITHMS.md). The persisted provenance graph, additive migration, static Python parsing, and potential-promotion rule are now implemented; cross-commit tracking, controlled counterfactual execution, risk scoring, and authenticated team review remain deferred. See [project brief](PROJECT_BRIEF.md), [tutor feedback alignment](TUTOR_FEEDBACK_ALIGNMENT.md), and [roadmap](ROADMAP.md).

## A reviewable vertical slice

This milestone combines initial candidate detection and a local human decision gate. It does not implement all four planned research modules. The product reviews decisions against requirements, not generic code defects.

FastAPI orchestrates independent ingestion, analysis, and persistence modules. Pydantic defines the authoritative backend contracts exposed through OpenAPI. The frontend uses corresponding TypeScript interfaces and one typed API client. Automatic client generation can replace the small handwritten mappings as the API grows.

## Snapshot evidence

A branch resolves once to a commit. Its tree supplies blob identifiers; saved source text preserves evidence after branch changes. Findings cite paths, 1-based inclusive ranges, exact full-line quotes, and evidence roles. Validation rejects unknown paths, invalid ranges, inexact quotes, missing requirement/decision roles, and affected artifacts outside the snapshot. Valid citations do not certify authorship or interpretation.

Ingestion accepts allowlisted text extensions and ignores symlinks, submodules, dependency folders, generated outputs, and common credential paths. It never executes an ingested file or reads arbitrary local paths. The tree API can return large metadata; truncated trees are rejected. Individual blobs and selected text are bounded. Path-order selection can omit useful requirements; selected files and warnings remain visible.

## Honest analysis modes

`AnalysisEngine` is a protocol over snapshot text. `DemoEngine` emits three curated definitions only when exact fixture evidence is selected. Excluding requirement/specification evidence suppresses its finding. Demo output never runs over arbitrary GitHub content.

`OpenAICompatibleEngine` uses a configurable chat-completions endpoint and JSON-schema responses. Pydantic rejects invalid or extra output fields. Repository text is untrusted data in a separate user message; system instructions warn against following file instructions. This reduces prompt-injection risk but cannot eliminate semantic manipulation. Exact citation validation provides a deterministic second boundary. Failed provider analysis saves no successful run and never substitutes demo output. Provider capability negotiation, strict-schema variations, retries, usage accounting, and token-aware limits are deferred.

Unconfigured GitHub reviews save an explicitly marked snapshot with no findings. Zero candidates never means zero assumptions. Model confidence is stored for research but omitted from UI ranking because it is not calibrated.

## Independent human authority

SQLite stores immutable analysis JSON. Decisions occupy a separate table with an increasing sequence, UUID, timestamp, finding/analysis IDs, action, self-declared reviewer, and required rationale. Status derives from the latest event. Earlier decisions remain inspectable. Approve, reject, and clarify all require explicit submission. AI output cannot supply status or decisions. Re-analysis creates fresh pending findings and never inherits approval automatically.

This is not a tamper-proof audit log: database access permits alteration. There is no authentication or reviewer verification. Keep the prototype on localhost. Network deployment requires identity, authorization, origin/CSRF policy, migrations, and retention procedures. Credentials stay server-side; provider response bodies are excluded from API error messages. The API exposes snapshot text intentionally for one local researcher.

## Deliberate simplicity

Analysis is synchronous from the client's perspective with asynchronous HTTP, one in-process lock, and an overall timeout. SQLite uses connections per operation, parameterized queries, and foreign keys. No ORM, distributed queue, plugin registry, vector store, or graph database is needed yet. Run one backend worker: the lock is per process. Concurrent review conflict policy is deferred.

React, TypeScript, Vite, Tailwind v4, Lucide, and local shadcn/ui-style primitives compose the UI. Radix supplies accessible modal behavior. CSS handles the compact review workspace and mobile list/detail transition. The UI covers empty/loading/error states, saved runs, source browsing, filters, evidence, alternatives, affected artifacts, impact, human decisions, and history. Roadmap labels do not imply implemented integrations.

## Deferred modules

- **Decision Provenance Tracker:** snapshots/citations exist; semantic graphs and cross-commit identity do not.
- **Assumption Promotion Detector:** demo and initial LLM candidates exist; validated benchmarks, promotion scores, and guaranteed coverage do not.
- **Counterfactual Impact Explorer:** textual alternatives/impact exist; causal simulation does not.
- **Human Decision Gate:** explicit local decisions/history work; team identity, approval policies, and merge enforcement are deferred.
- **GitHub/VS Code:** read-only GitHub ingestion exists; PR integration, webhooks, graph views, and extension protocol do not.

## Verification boundary

Backend tests use temporary SQLite and mocked GitHub/provider HTTP. Frontend component tests mock API calls. TypeScript checking and production bundling validate the build. These establish local behavior and boundaries, not detector accuracy or live provider compatibility. See `verification.md` for actual results.


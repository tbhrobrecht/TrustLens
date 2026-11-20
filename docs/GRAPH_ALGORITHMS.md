# Provenance graph contracts and algorithms · iteration 02

> Current research continuation: [MILESTONE_05.md](MILESTONE_05.md). Builder 5
> includes target-specific TESTS value expectations and persisted controlled
> VerificationResult nodes. SQLite schema 2 adds independent observation records.
> Curated fixture-to-finding correspondence remains a hypothesis and confers no
> authorization or claim of executing the repository. Older notes below are
> historical designs.

> Milestone 04 advances graph builder version to 3. Assertions gain an observed
> `value_expectation` syntax attribute, and automatic promotion excludes type,
> existence and reflexive checks. A new deterministic `prose_identifier_literal_v2`
> rule links constrained prose to sole string-return functions. Candidates no
> longer require an implementation match. Provenance and authorization semantics
> are unchanged. Cached graphs rebuild from stored predictions and decisions,
> never by rerunning detection. [Current algorithms, measurements and limits](MILESTONE_04.md).
> The controlled shipping CLI writes separate VerificationResult artifacts;
> the graph's reserved VerificationResult node is still not populated.

> Milestone 03 extends this historical design: automatic expression-based IMPLEMENTS and import/assertion-based TESTS links, validated semantic proposals, `curated` provenance, a general discovered-relation promotion pattern, and builder version 2. [EVALUATION.md](EVALUATION.md) describes the current pipeline, complexity, persistence compatibility, measured metrics, and limits. The original fixture-only rule below remains for backwards-compatible demo reviews; it is never used to predict benchmark answers.

## Boundaries

The core is independent of React, HTTP, and LLM calls: `ast_analysis.py`, `graph_builder.py`, `graph_validation.py`, and `graph_algorithms.py` operate on stored snapshot text and Pydantic models. SQLite adds relational `graph_snapshots`, `graph_nodes`, `graph_edges`, and `graph_edge_evidence`; endpoints and citation references have composite foreign keys scoped to an analysis. A dedicated graph database offers no concrete advantage for this bounded, local traversal workload.

`schema_migrations` version 1 adds tables without modifying original analyses/decision payloads. New analyses and their graph commit together. Human decisions and their updated graph commit together. Existing analyses are backfilled on first graph access, under the same SQLite write lock as review updates, using stored source text rather than today's demo files. Failed graph writes roll back decisions. Newer schema versions are refused. Back up the database before deploying any application upgrade; no destructive migration is provided.

Node/edge IDs hash repository name, exact revision, type, source anchor or content key. Composite analysis IDs permit equal node identities across repeated runs of an identical snapshot. HumanDecision IDs derive from persisted event IDs. Identity is stable within a revision; edits, scope-sensitive demo hashes, renamed files, changed titles, or changed citation sets can change identity. Cross-commit equivalence is not claimed.

## Node types

| Type | Current representation / authority |
| --- | --- |
| Requirement | Requirement-named file or cited clause; filename alone does not establish authorship. Cited clauses mark curated-demo or LLM-proposed origin. |
| Assumption | Existing candidate finding; status is read from independent human decision history. |
| SpecificationElement | Specification-named file or exact generated-decision citation. |
| CodeArtifact | File, class, function, branch, or assertion extracted with Python AST. |
| TestArtifact | Test-named file and its AST structures; no pass/fail outcome is inferred. |
| DocumentationArtifact | Remaining text file; classification is a filename heuristic. |
| Evidence | Exact quote with path, 1-based inclusive range, and revision. |
| HumanDecision | Persisted reviewer, action, note, timestamp, and revision; identity is self-declared. |
| VerificationResult | Reserved graph endpoint, not populated. Milestone 04's fixed shipping CLI writes separate typed observation artifacts, not graph nodes. |

AST extraction is language-aware only for Python. Other languages stay file-level. Explicit stack traversal extracts class/function/branch/assert structures, bounded to 60 per file and 400 per snapshot. Parse failures and structure limits create warnings. AST containment is observed syntax; unresolved helper calls, imports, dynamic dispatch, and runtime dependencies are not resolved. No ingested code is executed.

## Edge semantics and direction

All edges require a rule identifier, explanation, provenance, verification status, and one or more persisted Evidence IDs. Each source-located endpoint must overlap an attached citation. Source existence/range/exact quotes, revision, endpoint types, human event payload, and current authorization are checked before persistence and on retrieval.

| Edge | Stored direction and meaning | Emitted this iteration? |
| --- | --- | --- |
| DERIVED_FROM | Assumption → Requirement: candidate's claimed requirement origin | Yes, hypothesis |
| INTRODUCES_ASSUMPTION | Requirement/SpecificationElement → Assumption: claimed introduction | Reserved |
| IMPLEMENTS | CodeArtifact → Requirement/SpecificationElement: claimed implementation | Reserved; code correspondence uses uncertain propagation |
| TESTS | TestArtifact → CodeArtifact/SpecificationElement: test target | Reserved; original fixture helpers are unresolved |
| SUPPORTS | Evidence/VerificationResult → artifact/Assumption | Yes, exact candidate citation attachment; not semantic proof |
| CONTRADICTS | Evidence/VerificationResult → artifact/Assumption | Reserved; no contradiction detector is claimed |
| DEPENDS_ON | Dependent artifact → prerequisite artifact | Reserved |
| PROPAGATES_TO | Assumption/artifact → downstream representation | Yes, semantic hypothesis |
| REFERENCES | Artifact → contained/referenced artifact, or HumanDecision → Assumption/Evidence | Yes, AST containment or explicit decision reference |
| AUTHORIZED_BY | Assumption → latest approving HumanDecision in the same analysis | Yes, only current explicit approval |

Provenance categories: **observed** (syntax/citation attachment), **deterministic** (reproducible construction rule), **llm_proposed**, and **human_confirmed** (explicit review event). Verification is separate: observed, hypothesis, or human_confirmed. A deterministically constructed semantic edge remains a hypothesis. LLM edges can only be hypotheses. Confidence is nullable and uncalibrated, never a probability of correctness.

## Construction pipeline

1. Make file nodes using existing file-kind heuristics.
2. Parse Python text into bounded structures and observed containment edges, each with a source anchor.
3. Convert existing finding citations into exact Evidence, Requirement, SpecificationElement, and Assumption nodes. Attach semantic relations as hypotheses; LLM-origin relations are explicitly proposed.
4. For the local demo only, match explicit curated policy annotations against **all exact cited source anchors**, requiring AST-located assertions for test repetition. Add spec → code → test propagation hypotheses. Replace shortcut assumption → code/test edges with the longer justified chain.
5. Materialize every human decision event. Only the latest approval adds AUTHORIZED_BY; reject/clarify removes current authorization while preserving history.
6. Validate and persist within a transaction.

The curated `DEMO_CHAINS` mapping is an explicit fixture annotation, not a general-purpose semantic detector. It does not run on GitHub input. Existing snapshot citations must match the anchors; excluding/changing one prevents the chain. Email-only notification has no code citation and therefore no complete promotion chain. A changed legacy demo is not relinked using current fixture text.

## Algorithm A / C: propagation and potential impact

Build an adjacency index and perform deterministic breadth-first traversal with a visited set and queue. Sort outgoing edges by IDs for repeatable witnesses. Return one shortest witness path per reachable node, with edge IDs, depth, and an uncertainty flag. Cycles terminate; disconnected components remain excluded. Bounds: depth 1–20, at most 500 visited nodes; report truncation whenever a reachable unvisited node is omitted by a bound. This returns witnesses, not all exponentially many paths.

General upstream/downstream traversal normalizes `DERIVED_FROM`, `IMPLEMENTS`, `TESTS`, and `DEPENDS_ON` to origin → dependent, reversing their stored direction for downstream traversal. Other relationships retain their direction. AUTHORIZED_BY and SUPPORTS are excluded from dependency traversal. Default traversal excludes LLM proposals; `include_proposed=true` is explicit opt-in and returned paths retain uncertainty.

Assumption propagation traverses only PROPAGATES_TO, reporting distinct affected paths and maximum reached depth. Reach and depth are **graph-derived potential impact**, not empirical behavior or causal proof. Explicit approval suppresses the unresolved-promotion alert but does not erase the propagation graph.

Complexity with V nodes, E eligible edges, depth bound D: adjacency construction O(E), neighbor sorting O(sum(deg(v) log deg(v))), BFS O(V + E), plus O(VD) time/space for copied witness paths. The in-process bound caps returned paths. Rebuilding the adjacency index per request is intentional at this scale.

## Algorithm B: potential promotion rule

`unresolved_policy_repeated_as_test_expectation_v1` matches:

**pending/clarify Assumption → SpecificationElement → CodeArtifact → AST assertion in TestArtifact**.

All three edges must be the known candidate/curated rule types with attached valid evidence; LLM-proposed links do not qualify. This pattern suggests the unresolved choice became expected behavior. It does not claim a test ran, passed, invoked the implementation, or proved authorization. Missing code, no assertion, a generic reference, an approved/rejected assumption, or a proposed relationship does not match. Reject is distinct from unresolved: this rule does not detect “rejected policy persists”; that future rule must be explicit.

Return complete witness paths and deduplicated evidence. Up to 100 distinct terminal test witnesses are emitted. With adjacency indexing the join costs O(E + number of candidate length-three walks), worst-case O(E³) on a general dense graph. Current construction is sparse and bounded. The witness cap limits output, not every failed pattern scan. False negatives include unannotated semantic equivalences, other languages, documentation-only promotion, unresolved Python parsing, and missing snapshots. False positives include a correctly cited example/test that does not actually enforce a product policy; humans must inspect the chain.

## Algorithm E: implemented consistency subset

Reject dangling/ill-typed endpoints, duplicate identities, out-of-revision references, wrong quotes/ranges, unrelated relationship evidence, nonexistent evidence IDs, LLM links labeled observed, altered human event payloads, and authorization lacking the latest matching approval. Missing Python parsing is a warning. This is consistency validation, not semantic contradiction detection or proof of authorship. A comprehensive missing-provenance diagnostic system remains planned.

## APIs and UI

- `GET /api/analyses/{id}/graph`: persisted graph, additive legacy backfill if needed.
- `GET /api/analyses/{id}/graph/traverse?start=...&direction=upstream|downstream&max_depth=12&max_nodes=500&include_proposed=false`.
- `GET /api/analyses/{id}/findings/{finding_id}/propagation?include_proposed=false`.

The existing Analysis and decision response contracts are unchanged. The graph view uses these APIs. Assumption selection focuses its chain; nodes and edges reveal sources, exact quotes, review state, rule, provenance, and nullable confidence. Zoom and horizontal scrolling explore the canvas; keyboard-accessible buttons select nodes/relationships. Evidence nodes are available in the inspector rather than crowding the canvas. Upstream/downstream buttons run the backend algorithm. No graph data is hardcoded in production UI.

## Evaluation boundaries

Tests cover a positive chain (cancellation and retention), negative missing-code case (email), removed assertion link, LLM proposals, approvals/reopening, cycles/disconnection, bounds, stable IDs, invalid provenance, additive legacy migration with existing approvals, transactional rollback, API errors/contracts, and UI interactions. These are engineering tests, not measured detector precision/recall. The shipping counterfactual, risk heuristic, real provider tests, 15–20-case dataset, and participant study are future work.


# Verification record

Executed on 18 November 2026 on Windows, Python 3.12.2 and Node.js 22.18.0.

| Check | Actual result |
| --- | --- |
| `.venv/Scripts/python.exe -m pytest backend/tests -q` | **28 passed**. One Starlette warning: its installed TestClient deprecates httpx in favor of httpx2. |
| `npm.cmd test` in `frontend` | **5 passed**, one test file, Vitest 3.2.7 / jsdom. |
| `npm.cmd run build` in `frontend` | **Passed** TypeScript checking and Vite 6.4.6 production bundling. |
| Backend startup and `GET /api/health` | **Passed** via real localhost HTTP. Reported `status=ok`, `llm_configured=false`, and configured limits. |
| Browser / visual QA | **Blocked**. Browser access host was unavailable. Native Chrome fallback was stopped by Computer Use because it could not establish the current URL confidently. No visual or mobile-browser verification is claimed. |
| Live GitHub ingestion | **Not executed**. REST behavior was tested with mocked HTTP transports. |
| Live LLM analysis | **Not executed**. No provider credentials were configured; structured response and failure behavior were tested with mocked HTTP. |

The backend workflow tests exercise a real application and temporary SQLite file, all three human actions, reloading through a new app instance, immutable analysis payloads, and complete decision history. The frontend tests use mocked API calls and exercise demo labeling, exact source navigation, search/status filters, explicit reviewer/note submission, empty workspace behavior, and errors.

Dependency installation required sandbox network escalation. Frontend tests/build initially encountered sandbox parent-directory access restrictions in esbuild and passed when run through the permitted escalation. A frontend test's invalid Testing Library option was fixed before the passing run.

These checks do not establish semantic detection accuracy, exhaustive repository coverage, responsive visual quality, authenticated identity, or compatibility with every OpenAI-compatible provider.

## Iteration 02 · provenance graph (18 November 2026)

The previous section is retained as the milestone-01 record. Its results were not assumed: the baseline was rerun before changes (28 backend / 5 frontend tests and production build passed, with the same esbuild sandbox escalation).

| Executed check | Actual result |
| --- | --- |
| `.venv/Scripts/python.exe -m pytest backend/tests -q` | **52 passed**, including all 28 original tests. Same single Starlette/httpx TestClient deprecation warning. |
| `npm.cmd test` in `frontend` | **11 passed**, including all 5 original frontend tests, graph interactions, and navigation from the original finding detail. |
| `npm.cmd run build` in `frontend` | TypeScript and Vite production build **passed**. No new frontend dependency required. |
| Real localhost FastAPI HTTP smoke | **Passed** on port 8001 using separate `.local/iteration02-smoke.sqlite3`. Demo creation, graph retrieval, upstream traversal, propagation, and all three decision actions succeeded. |
| Demo graph observed through HTTP | **41 nodes, 32 edges**, three original findings. Promotion witnesses per finding: **1 / 0 / 1** (cancellation / email-only / retention). Cancellation depth: **3**. |
| SQLite integrity and restart/reopen checks | **Passed** integrity and foreign-key checks. Three smoke decision events retained after opening a new Store. Transactional rollback and additive migration/backfill with a pre-existing approval passed in tests. |
| Browser/visual/responsive QA | **Unavailable**: inventory again reported “The browser access host is unavailable.” No native browser input or security workaround was attempted. UI behavior was tested in jsdom, not visually verified. |
| Live GitHub and live LLM integrations | **Not executed** in this iteration. Existing mocked transport tests passed. |

The smoke database contains explicitly labeled automated fixture decisions, separate from the user's existing workspace database. The existing workspace database was inspected read-only; it was not migrated or modified during this run. Its application startup will perform the additive migration; old analyses backfill lazily on graph access.

New backend tests cover typed nodes/ranges/endpoints, source revision and exact evidence consistency, unsupported/corrupt relationships, altered human provenance, current authorization, stable within-revision identities, AST extraction without execution, parse/bound warnings, shortest witness paths, cycles, disconnected components, depth/count bounds, specific positive and negative promotion examples, LLM proposal opt-in, approval/reopening, graph persistence, API errors/contracts, legacy decision preservation, atomic rollback, and newer-schema refusal.

Frontend tests cover real API-client calls through mocks, graph selection from an existing finding, node/source and relationship inspection, uncalibrated/null confidence, backend traversal invocation, explicit proposal opt-in, approved/no-pattern interpretation, and graph-load failures. A new navigation test caught a confidence-label encoding issue; it was corrected before the passing run.

No measured behavioral experiment, research accuracy score, annotated 15–20-case dataset, participant study, real provider capability check, or cross-revision decision transfer is claimed. Curated graph annotations make the local integration reproducible; they are not independent evidence of general detector accuracy.

## Milestone 03 · automatic discovery and evaluation (18 November 2026)

The preceding sections remain historical records. Baseline checks were rerun before this milestone: 52 backend tests, 11 frontend tests, and the production build passed.

| Executed check | Actual result |
| --- | --- |
| `.venv/Scripts/python.exe -m pytest -q` | **81 passed**, including the entire previous suite. One existing Starlette/httpx TestClient deprecation warning. Root pytest configuration restricts collection to application tests. |
| `npm.cmd test` in `frontend` | **15 passed** across three files; original UI tests plus benchmark/method selection and graph behavior without candidate findings. |
| `npm.cmd run build` in `frontend` | TypeScript and Vite production build **passed**. No dependencies or infrastructure added. |
| Static benchmark CLI | **Completed**, 12 authored scenarios. Actual predictions, hashes, per-scenario errors, and micro metrics are in `benchmarks/results/static-v1.json` and `.predictions.json`. |
| LLM-only and hybrid benchmark CLI | **Skipped**, no provider configured. Explicit status files contain no metrics or substitute predictions. |
| Real HTTP smoke | **Passed** on localhost port 8002 with separate `.local/iteration03-smoke.sqlite3`. Benchmark list, static analysis, graph retrieval, propagation, approval/clarification, authorized negative, and original curated demo all succeeded. |
| Automatic smoke graph | **16 nodes, 11 edges, one promotion path of depth 3**. No curated edges. Approval suppressed and clarification reopened the alert. |
| SQLite | Smoke integrity/foreign-key checks passed. Tests verified stored discovered relationships, legacy JSON defaults, builder-version backfill, original payload preservation, and retained human authorization. |
| Live GitHub / live LLM | Not executed. GitHub mocked regression tests and structured LLM transport tests passed; semantic relationship/promotions, invalid source evidence, and proposal provenance are covered with mocks. |
| Browser visual / responsive QA | Not rerun in this milestone; remains unverified. Existing browser-access limitations are recorded above. Component tests are jsdom interaction checks, not browser layout verification. |

Executed static micro metrics:

| Task | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: |
| Assumption anchors | 6 / 1 / 3 | 0.8571 | 0.6667 | 0.7500 |
| Relationship anchors | 20 / 0 / 1 | 1.0000 | 0.9524 | 0.9756 |
| Promotion pairs | 3 / 1 / 2 | 0.7500 | 0.6000 | 0.6667 |

These are exact-anchor results on a **single-author synthetic development set**, not independently reviewed/held-out research accuracy. The detector incorrectly flags the illustrative example and misses implicit ambiguity, prose-only linkage, and the unimplemented-spec assumption. These failures remain visible. No counterfactual code execution or observed behavioral-impact claim is made.

Ground truth was excluded from detection and provider prompts. Tests forbid opening annotation paths during prediction, verify prediction artifacts precede label loading, check incorrect labels alter scores rather than predictions, and ensure failed scenarios are incomplete rather than scored as negatives. LLM-only promotion scoring uses direct semantic proposals, not graph-rule output.

The user's workspace database was not used for smoke decisions. The temporary HTTP server was stopped after verification. See [evaluation protocol](EVALUATION.md) for reproducible commands, algorithm boundaries, baseline definitions, and next priorities.


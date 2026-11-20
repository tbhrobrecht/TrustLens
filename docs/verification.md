# Verification record

## Executable research workflows · 20 November 2026

| Check | Actual result |
| --- | --- |
| Backend | **152 passed**. Coverage includes strict source/witness annotation checks, archived scoring without inference, uncertain-review adjudication, novel adjudicator additions, repeated-call bounds/resume, participant materials/consent/order/timing/withdrawal, and quantity/prose generalization. One existing Starlette/httpx warning. |
| Frontend/build | **15 tests passed**; TypeScript/Vite production build passed. No UI redesign/dependency addition. |
| Independent review readiness | Saved v4 predictions bind to original inputs. Default scorer awaits independent labels with null metrics; no human review/IAA score invented. |
| Model readiness | No API key/default model configured. Real provider calls/results absent; comparison orchestration tests use temporary stand-ins only. |
| Participant preparation | Actual local preparation: **6 planned slots, 30 tasks, 10 per condition**. Consent/response counts **0/0**; accuracy/time/workload null. Both readable and machine materials validated. Collection uses a separate local DB. |
| Detector v4 prospective test | Ten new inputs after source/budget freeze. Assumption P/R/F1 **.8333/1/.9091**; relationship **.9500/1/.9744**; promotion **.6000/1/.7500**. Single-AI-author provisional labels; no independent claim. |
| Retained errors | Numeric correspondence despite conflicting units; explicit permitted-range authorization missed. No tuning followed this test exposure. |
| Ablations | Promotion F1: citation-only **.7500**, no assertion guard **.6667**, no prose links **.4000**. Intervals include zero; no general improvement claim. |
| Repeatability/lineage | Byte-identical repeated detector-v4 predictions at checkpoint `1759e44`. Subsequent annotation-only correction invalidates whole-source freeze as designed; saved-prediction scoring works without replaying inference or rewriting history. |
| Preservation | Original frozen fixtures/labels/reports unchanged. Existing graph/review regression passes; no user application DB modified, external messages, push, or untrusted code execution. |

See [MILESTONE_06.md](MILESTONE_06.md). Actual independent labels, provider/model
configuration and consented participant data remain external requirements for new
empirical claims. Synthetic test judgments are not reported as human observations.

## Historical baseline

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

## Milestone 04 · feasibility and empirical validation (20 November 2026)

Following Siemens mentor Matthias's feedback, this iteration prioritizes bounded
algorithms, reproducible evidence and reviewable limitations. No UI redesign,
hosting, integration or new dependency was added. Earlier sections are historical.

| Executed check | Actual result |
| --- | --- |
| `.venv/Scripts/python.exe -m pytest -q` | **102 passed**; all prior tests retained, plus generic gap/prose/example cases, assertion-specificity negatives, blinded review isolation, frozen-input/detector enforcement, independent-review gate, cross-platform newline stability, controlled observations, and cached graph upgrade with original predictions/approval retained. One existing Starlette/httpx deprecation warning. |
| `npm.cmd test` in `frontend` | **15 passed** across three files. Initial sandbox run could not load esbuild config; the authorized run outside that filesystem restriction passed. |
| `npm.cmd run build` in `frontend` | TypeScript and Vite production build **passed**. |
| Static development CLI | **Completed** on all 12 original cases: assumption / relationship / promotion TP-FP-FN = **9-0-0 / 21-0-0 / 5-0-0**; all F1 = **1.0**. These cases were used to tune the detector. |
| Static prospective test CLI | **Completed** on nine new cases, with detector frozen before authoring and inputs frozen before first inference. TP-FP-FN = **4-3-1 / 16-0-1 / 1-2-2**; F1 = **.6667 / .9697 / .3333**. Provisional single-author labels, not independent validation. |
| Frozen detector and repeat predictions | Core algorithm hashes unchanged after test exposure. After fixture-only newline canonicalization, all task unit lists were verified identical to the first run on both splits (12 and 9 cases); metadata/revisions normalized for checkout portability. The manifest records this bookkeeping change. No test errors were tuned away. |
| Blinded packet generator | Ran successfully for nine test cases to `.local/blind-test-review`; only input sources, empty labels, hashes/revisions. No reviewer contacted or independent annotation performed. |
| Independent-review gate CLI | **awaiting_independent_review**, null metrics, retained predictions; CLI exits 1 as designed. No completed independent review or agreement score claimed. |
| LLM-only/hybrid CLI | Both methods attempted on both splits; all four **skipped**, null metrics, no provider calls/substitute predictions. Server settings had no API key or model. Mocked regression verifies identical prompts/input/token/temperature budgets for the two semantic methods. |
| Controlled shipping CLI | **Executed** two fixed first-party Decimal functions on six fixed inputs. **Two behavioral differences** recorded with source/fixture hashes and exact variant quotes in `benchmarks/results/shipping-counterfactual-v1.json`. No ingested code/tests executed. Results neither authorize a policy nor verify arbitrary repository behavior. |
| SQLite | Regression exercised builder-2-to-3 lazy rebuild, unchanged analysis JSON, retained explicit approval, suppressed approved promotion, integrity `ok`, and no foreign-key violations in an isolated test database. User workspace database was not modified. |
| `git diff --check` | Passed; only line-ending conversion notices for existing text files. |
| Live GitHub / browser QA | Not rerun. Existing mocked GitHub and component regressions passed; no new live integration or visual claim. |

Actual reports, error tables, remaining semantic limitations, reproduction commands,
annotation/adjudication protocol and the next three priorities are in
[MILESTONE_04.md](MILESTONE_04.md) and [ANNOTATION_PROTOCOL.md](ANNOTATION_PROTOCOL.md).
The new test set exposes false positives for walkthrough wording, synonym
authorization and preserved ambiguity, and misses an implicit retention choice and
module-qualified test linkage. Perfect development scores do not establish broad
effectiveness; prospective promotion F1 of .3333 is an important unresolved limit.

## Five-priority research continuation (20 November 2026)

All feasible priorities were implemented in sequence with a verified local commit
per priority. No push, deployment, new dependency or UI redesign occurred.

| Executed check | Result |
| --- | --- |
| Backend regression | **128 passed**, all original tests retained. Migration assertions now cover supported schema 2 and refuse future schema 3. One existing Starlette/httpx deprecation warning. |
| Frontend regression | **15 passed**, three files. Production TypeScript/Vite build passed. API types extended; UI unchanged. |
| Priority-1 prospective study | Nine new cases, frozen before inference: assumption/relationship/promotion F1 **.8889/.9714/.6667**. Single-AI-author provisional labels. Archived at the priority-1 commit; later algorithm changes intentionally invalidate that source freeze. |
| Final prospective component study | Eleven fresh cases authored after final backend/variant freeze: full-static TP/FP/FN **6/1/1**, **21/0/1**, **4/1/1**; F1 **.8571/.9767/.8000**. Full P/R/F1 and errors in `benchmarks/results/final-study-v4.md`. |
| Paired promotion ablations | Citation-only F1 **.7273**; without target-value guard **.6667**; without prose links **.6667**. Candidates/context held fixed. This is not an end-to-end graph-free baseline or causal generalization result. |
| Uncertainty | 2000 paired scenario resamples, seed 0. Every promotion F1 difference interval includes zero. No significance or independent-effectiveness claim. |
| Reproduction | Repeated frozen study passed source/input checks and produced **byte-identical prediction artifacts**; SHA-256 `a4b909eeca720b2aad3eaee2f450c50f411176e4fcfdeed94f469f6a3f2e5773`. Report timestamps and experiment run IDs vary. |
| Original freeze preservation | Git comparison against starting revision `f992d6b` showed no changes to milestone-04 test inputs, annotations or freeze. No detector/test tuning followed final study exposure. |
| Semantic variants | LLM-only/hybrid explicitly **skipped**, null metrics; credentials absent. Mocked tests cover shared budgets, response provenance/usage, refusals, truncation and one-response paired orchestration, not model accuracy. |
| Controlled observations | Actual fixed first-party runs: shipping **2/6**, cancellation **3/6**, retention **2/5** differing cases. No ingested repository execution. Observations persist independently and map to graphs through curated hypothesis edges. |
| Persistence/API | Tests cover observation API, unknown/extra execution requests, revision/finding binding, schema-1 upgrade, graph-cache rebuild, retained approval, unchanged AI payload, atomic rollback, SQLite integrity and FK checks. User workspace database not modified. |
| Independent review | Blinded empty packets generated; audited adjudication and agreement tooling tested. **No human labels, actual agreement scores or participant outcomes**. Human utility/time/workload unmeasured. |
| Live integrations/browser | No live provider/GitHub or visual browser check claimed. Existing mocked and component regressions pass. |
| Diff hygiene | `git diff --check` passed; existing text line-ending notices only. |

See [MILESTONE_05.md](MILESTONE_05.md) and [RESEARCH_VALIDATION.md](RESEARCH_VALIDATION.md).
Final errors remain visible: spelled-out authorization false positive and retry
lexical/prose attribution miss. Results on different test populations must not be
presented as a controlled before/after accuracy gain. Real credentials, independent
reviewers and participants are the remaining external evidence requirements.


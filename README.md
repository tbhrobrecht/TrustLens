# TrustLens

**Current: local LLM integration with Ollama.** Use `qwen3:8b` through the existing
semantic pipeline with no paid API credentials. Local working-tree and GitHub
reviews retain exact citations, graph provenance and explicit human decisions.
Readiness, model availability and verified inference are separate states; errors
never fall back to demo findings or another provider. Local `qwen3:8b` inference was verified on 2026-11-24 using an explicit
findings-only CPU profile with static graph links. The live comparison also
exposed false positives. [Installation, configuration, comparison and limitations](docs/LOCAL_LLM.md).

Repository requirements can include text PDFs, including instruction worksheets.
Snapshots retain original PDF hashes, extraction versions and page-to-line maps.
Missing requirements are shown as **Assumption assessment not run**, rather than
a successful clean review. New reviews are required to include documents omitted
from older immutable snapshots. A focused code scope can include separately
selected requirements paths in the existing review dialog.

A configurable compact request profile lets the model select source line ranges
and copies exact quotations from the snapshot, retaining evidence validation.
The CPU setup can explicitly select a smaller local model; the 8B reference
remains available. See the [local LLM guide](docs/LOCAL_LLM.md).

**Milestone 06: executable research workflows.** Strict annotation/adjudication checks,
saved-prediction scoring, bounded resumable model repeats and counterbalanced
participant collection are implemented. Discovery v4 also improves quantity words
and numeric prose links. Fresh provisional synthetic F1 is **.909/.974/.750** for
assumptions/relationships/promotions. Real model and human outcomes remain pending.
[Current workflows and commands](docs/MILESTONE_06.md) ·
[Actual study report](benchmarks/results/detector4-study-v5.md).

**Milestone 05 delivered five research increments.** Static v3 generalization,
audited semantic inference, persisted controlled observations, blinded adjudication
and reproducible ablations are implemented. On 11 fresh provisional synthetic
scenarios, assumption/relationship/promotion F1 is **.857/.977/.800**. Independent
human validation and live LLM comparison remain pending.
[Implementation and limits](docs/MILESTONE_05.md) ·
[Actual ablation report](benchmarks/results/final-study-v4.md) ·
[Research validation protocol](docs/RESEARCH_VALIDATION.md).

**Milestone 04: empirical feasibility first.** Following Siemens mentor Matthias's
feedback, prioritize validated algorithms and reproducible experiments over hosting
or production infrastructure. Static discovery v2, a frozen nine-case prospective
test split, blinded independent-review packets, consistent LLM budgets, and a fixed
shipping counterfactual CLI are implemented. Independent human review is pending;
live LLM comparisons are skipped because no credentials are configured.
[Actual results and reproduction commands](docs/MILESTONE_04.md) ·
[Annotation protocol](docs/ANNOTATION_PROTOCOL.md).

A TUM × Siemens research prototype for reviewing hidden assumptions in AI-generated software. TrustLens asks whether generated specifications, code, and tests introduced decisions that the original human requirements did not authorize.

This first milestone provides a local, single-user workflow: ingest a bounded snapshot → inspect candidate hypotheses and source evidence → explicitly approve, reject, or request clarification → retain human decisions independently in SQLite.

**Iteration 02 adds a persisted, typed provenance graph.** Choose **Trace provenance** on a finding or **Traceability graph** in navigation. Explore exact evidence, Python AST structures, downstream chains, and potential-promotion paths. Select a relationship to see its provenance, rule, and uncertainty. Semantic fixture links remain hypotheses; no repository tests or behavioral experiments are executed. [Research brief](docs/PROJECT_BRIEF.md) · [Tutor alignment](docs/TUTOR_FEEDBACK_ALIGNMENT.md) · [Graph design and algorithms](docs/GRAPH_ALGORITHMS.md) · [Roadmap](docs/ROADMAP.md).

**Milestone 03 adds automatic discovery and a 12-scenario benchmark.** In **New review**, choose **Research benchmark** → `shipping_basis` to run the offline static detector and inspect automatically discovered IMPLEMENTS/TESTS links. **Analysis method** also offers configured LLM semantic + static discovery on selected inputs. Ground truth stays outside detector inputs and is never served to the UI. See [evaluation protocol, executed metrics, and known errors](docs/EVALUATION.md).

## Run locally

Requirements: Python 3.11+ and Node.js 22+. Run commands from the repository root unless indicated. No credentials are needed for the demo.

PowerShell, terminal 1:

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python.exe -m pip install -e "./backend[test]"
Copy-Item .env.example .env
.venv/Scripts/python.exe -m uvicorn trustlens.api:app --host 127.0.0.1 --port 8000 --reload
```

PowerShell, terminal 2:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open **http://127.0.0.1:5173** and choose **Explore the demo**. The initial screen does not invent an analysis. It creates a real demo review when clicked. **New review** accepts repository, branch, file/folder scope, and file count. Source references open the stored snapshot at the cited line. Each human action requires a reviewer name and explanation; Activity and finding detail show decision history. Refreshing or restarting retains saved reviews.

On macOS/Linux use `python3 -m venv .venv`, `.venv/bin/python` instead of `.venv/Scripts/python.exe`, `cp .env.example .env`, and `npm` instead of `npm.cmd`. Activation is optional. Run the backend from the root so relative database paths resolve consistently.

Vite proxies `/api` to port 8000. API docs: **http://127.0.0.1:8000/docs**. Frontend production build: `cd frontend` then `npm.cmd run build`. Serving that build requires a reverse proxy for `/api`; FastAPI does not serve frontend assets.

## Analysis modes and configuration

Copy `.env.example` to `.env` and keep credentials server-side. Restart the backend after changes.

| Source / configuration | Behavior |
| --- | --- |
| Local demo, default method | Original explicitly labeled curated hypotheses. No LLM calls, even if configured. |
| Public GitHub, default method, LLM unconfigured | Saves a browsable snapshot. **No analysis runs and no findings are generated.** |
| Public GitHub, default method, LLM configured | Semantic findings/relationships plus static discovery; structured output and evidence validated before saving. |
| Local repository | Reads only the server-configured `TRUSTLENS_LOCAL_ROOT`; default semantic behavior matches GitHub. Selected contents identify the working-tree revision. |
| Any selected source, static method | Narrow offline automatic detector and Python relationship discovery. No LLM required; no code execution. |
| Research benchmark, default method | Static automatic analysis of the selected synthetic input scenario, without annotations. |
| Any selected source, hybrid method | Requires configured provider; failure is explicit and never silently replaced by static/demo findings. |

The sample configuration uses `LLM_BASE_URL=http://localhost:11434/v1`, `LLM_API_KEY=ollama` (a non-secret placeholder), and `LLM_MODEL=qwen3:8b`. Install and pull the model first; follow the [local LLM guide](docs/LOCAL_LLM.md) to allocate context and verify inference. Alternate models/providers remain configurable using the same settings. Remote endpoints require an explicit base URL. The provider must support `response_format.type=json_schema`; invalid responses fail without fallback. Set `TRUSTLENS_LOCAL_ROOT` to enable real local working-tree reviews in the existing dialog.

Optional `GITHUB_TOKEN` raises public-read rate limits. Only canonical `https://github.com/owner/repository` URLs are accepted; branches may contain slashes. Private repositories are unsupported. GitHub access uses REST **GET only**, resolves a branch to a commit, and reads blobs from that tree. No clone, dependency installation, import, repository test, or script execution occurs during ingestion. The demo reads only the fixed bundled fixture, never an arbitrary local path.

Default selection: allowlisted UTF-8 source/document formats, up to **30 files, 40,000 bytes per file, and 160,000 bytes total**. Configure hard bounds with `TRUSTLENS_MAX_FILES`, `TRUSTLENS_MAX_FILE_BYTES`, and `TRUSTLENS_MAX_TOTAL_BYTES`; requests cannot exceed server limits. Scope is an exact repository-relative file or folder prefix, not a glob. Lockfiles, build/dependency folders, symlinks, and common secret filenames are excluded. Filename exclusion is not secret scanning: inspect the scope before sending it to an LLM provider. Selection follows path order; skipped files and partial selections are reported. Truncated GitHub trees are rejected.

Text PDFs additionally use a separate original-file budget (2 MB each, 10 MB
total, 32 pages each by default). Extracted text obeys the existing text limits.
Scanned PDFs and image files have no OCR support. Document warnings and selected
baseline paths appear in review context; filename classification does not verify
authorship. See the [PDF coverage and tokenizer settings](docs/LOCAL_LLM.md).

## Project structure

```text
backend/trustlens/
  ingestion.py       # bounded, read-only snapshot acquisition
  analysis.py        # engine protocol, demo/LLM adapters, evidence validation
  models.py          # Pydantic API and structured-output contracts
  persistence.py     # immutable snapshots + append-only human decisions
  api.py             # FastAPI orchestration
  config.py          # server-side environment settings
  ast_analysis.py    # bounded Python structure extraction, never execution
  graph_models.py   # typed property graph contracts
  graph_builder.py  # deterministic, evidence-backed construction
  graph_validation.py # source, edge, and authorization consistency
  graph_algorithms.py # traversal, propagation, and promotion rule
  migrations.py     # additive SQLite schema versioning
  discovery.py      # automatic static relationship/candidate discovery and validation
  pipeline.py       # reusable static and semantic analysis orchestration
  benchmark_inputs.py # bounded synthetic input loader, no ground truth
  evaluation.py     # prediction-first exact-match scoring CLI
  benchmark_review.py # blinded input packets and reviewer disagreement reports
  counterfactual.py # fixed first-party shipping experiment, not repository execution
backend/tests/       # application tests
demo_repository/     # deliberately ambiguous, unexecuted analysis input
benchmarks/inputs/   # 12 synthetic repository scenarios
benchmarks/test_inputs/ # 9 frozen prospective test scenarios, CLI-only
benchmarks/annotations/ # scorer-only labels, never detector input
benchmarks/results/  # actual static report/predictions and skipped LLM status
frontend/src/
  api.ts             # typed client and HTTP errors
  components/        # evidence, source browser, repository/review dialogs
  components/ui/     # local shadcn/ui-style Button and Radix Dialog
  App.tsx            # review workspace
docs/architecture.md # architectural decisions and unfinished features
```

## Verify

```powershell
.venv/Scripts/python.exe -m pytest backend/tests -q
.venv/Scripts/python.exe -m trustlens.evaluation --output .local/evaluation-static.json
.venv/Scripts/python.exe -m trustlens.review_scoring --predictions benchmarks/results/detector4-study-v5.predictions.json --input-root benchmarks/prospective_detector4 --annotations benchmarks/annotations/detector4-test.json --allow-provisional --output .local/archived-detector4-scores.json
.venv/Scripts/python.exe -m trustlens.counterfactual --output .local/shipping-observed.json
cd frontend
npm.cmd test
npm.cmd run build
```

Run pytest against `backend/tests`, not the demo fixture. Tests cover persistence across restarts, human actions and required input, scope isolation, evidence validation, provider success/failure, GitHub URL restrictions, commit pinning, secret-path and symlink exclusion, rate-limit errors, bounds, demo labeling, source navigation, filtering, and explicit UI review submission.

SQLite defaults to `.local/trustlens.sqlite3` and is ignored by Git. Settings load the root `.env`; request bodies and provider output cannot override credentials. Backend ranges are in `backend/pyproject.toml`; exact tested versions are in `backend/requirements.lock`. Frontend installs use `frontend/package-lock.json`. See [verification record](docs/verification.md) for actual checks and limits.

## Scope and limitations

This localhost prototype has no authentication, verified reviewer identities, job queue, progress streaming, webhooks, or PR write-back. An additive, versioned migration introduces graph tables on startup; older snapshots backfill graphs on first access without changing analysis or decision payloads. Back up SQLite before upgrades. Reviewer names are self-declared. Approval applies to one finding in one snapshot and never changes GitHub. New analyses start pending and do not inherit approvals. One analysis runs at a time per backend process; `LLM_TIMEOUT_SECONDS` bounds inference and acquisition has a separate `TRUSTLENS_INGESTION_TIMEOUT_SECONDS` budget (180 seconds by default); analysis allows 60 extra seconds for orchestration. SQLite stores source text locally; deletion and cross-run matching are unfinished. Because the API is unauthenticated, it answers only loopback Host headers (`TRUSTLENS_ALLOWED_HOSTS`), refuses state-changing requests without the `X-TrustLens: 1` header the UI sends, caps request bodies at 64 KB, and caps append-only review records per analysis. Ingestion skips credential stores (`.claude/`, `.aws/`, `.ssh/`, `.docker/`, ...), secret-named files and files whose content looks like a private key or access token; such skips appear as snapshot warnings without the matched text.

Evidence validation establishes cited text exists at the stated lines. It cannot prove authorship, semantic entailment, calibrated confidence, or absence of other assumptions. File kinds use filename heuristics; the LLM must rely on content/provenance statements. Missing context may yield no candidates. The original demo remains curated. Static discovery v2 supports explicit ambiguity, introduced qualifiers and limited prose/string-return correspondence; broader semantics remain unreliable. On the provisional nine-case test split, assumption/relationship/promotion F1 is .667/.970/.333. Development F1 is 1.0 for each task after tuning; neither set is independently reviewed. AST extraction is Python-only. LLM-inferred links remain proposed and excluded from default traversal; opt in explicitly. The counterfactual CLI executes only two fixed first-party shipping functions, never ingested code; it is separate from review authorization and detection scores. General repository execution, semantic cross-commit matching, risk scoring, and VS Code integration remain outside current scope. See [architectural decisions](docs/architecture.md).

## Next three development tasks

1. Obtain blinded independent labels and adjudication; create the next test version with an independent author and claim-level units.
2. Execute configured LLM-only/hybrid comparisons and graph ablations with frozen budgets; the small local smoke comparison is verified; full frozen-model comparisons remain pending.
3. Run the planned participant comparison of source, graph and graph plus controlled observations. Human decision-support effectiveness remains unmeasured. See [current research priorities](docs/MILESTONE_05.md).

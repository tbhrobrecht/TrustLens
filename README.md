# TrustLens

A TUM × Siemens research prototype for reviewing hidden assumptions in AI-generated software. TrustLens asks whether generated specifications, code, and tests introduced decisions that the original human requirements did not authorize.

This first milestone provides a local, single-user workflow: ingest a bounded snapshot → inspect candidate hypotheses and source evidence → explicitly approve, reject, or request clarification → retain human decisions independently in SQLite.

**Iteration 02 adds a persisted, typed provenance graph.** Choose **Trace provenance** on a finding or **Traceability graph** in navigation. Explore exact evidence, Python AST structures, downstream chains, and potential-promotion paths. Select a relationship to see its provenance, rule, and uncertainty. Semantic fixture links remain hypotheses; no repository tests or behavioral experiments are executed. [Research brief](docs/PROJECT_BRIEF.md) · [Tutor alignment](docs/TUTOR_FEEDBACK_ALIGNMENT.md) · [Graph design and algorithms](docs/GRAPH_ALGORITHMS.md) · [Roadmap](docs/ROADMAP.md).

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
| Local demo | Explicitly labeled curated deterministic hypotheses from the fixture. No LLM calls, even if configured. |
| Public GitHub, LLM unconfigured | Saves a browsable snapshot. **No analysis runs and no findings are generated.** |
| Public GitHub, LLM configured | Sends selected text to an OpenAI-compatible endpoint, parses structured JSON, and validates evidence before saving. |

Set `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` to enable GitHub analysis. The URL is the provider's API root, including `/v1` where required. The provider must support `response_format.type=json_schema`. Incompatibility, invalid JSON, unknown paths, or inexact line quotes fail the review; there is no silent fallback. Automated provider tests use mocked HTTP, not live credentials.

Optional `GITHUB_TOKEN` raises public-read rate limits. Only canonical `https://github.com/owner/repository` URLs are accepted; branches may contain slashes. Private repositories are unsupported. GitHub access uses REST **GET only**, resolves a branch to a commit, and reads blobs from that tree. No clone, dependency installation, import, repository test, or script execution occurs during ingestion. The demo reads only the fixed bundled fixture, never an arbitrary local path.

Default selection: allowlisted UTF-8 source/document formats, up to **30 files, 40,000 bytes per file, and 160,000 bytes total**. Configure hard bounds with `TRUSTLENS_MAX_FILES`, `TRUSTLENS_MAX_FILE_BYTES`, and `TRUSTLENS_MAX_TOTAL_BYTES`; requests cannot exceed server limits. Scope is an exact repository-relative file or folder prefix, not a glob. Lockfiles, build/dependency folders, symlinks, and common secret filenames are excluded. Filename exclusion is not secret scanning: inspect the scope before sending it to an LLM provider. Selection follows path order; skipped files and partial selections are reported. Truncated GitHub trees are rejected.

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
backend/tests/       # application tests
demo_repository/     # deliberately ambiguous, unexecuted analysis input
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
cd frontend
npm.cmd test
npm.cmd run build
```

Run pytest against `backend/tests`, not the demo fixture. Tests cover persistence across restarts, human actions and required input, scope isolation, evidence validation, provider success/failure, GitHub URL restrictions, commit pinning, secret-path and symlink exclusion, rate-limit errors, bounds, demo labeling, source navigation, filtering, and explicit UI review submission.

SQLite defaults to `.local/trustlens.sqlite3` and is ignored by Git. Settings load the root `.env`; request bodies and provider output cannot override credentials. Backend ranges are in `backend/pyproject.toml`; exact tested versions are in `backend/requirements.lock`. Frontend installs use `frontend/package-lock.json`. See [verification record](docs/verification.md) for actual checks and limits.

## Scope and limitations

This localhost prototype has no authentication, verified reviewer identities, job queue, progress streaming, webhooks, or PR write-back. An additive, versioned migration introduces graph tables on startup; older snapshots backfill graphs on first access without changing analysis or decision payloads. Back up SQLite before upgrades. Reviewer names are self-declared. Approval applies to one finding in one snapshot and never changes GitHub. New analyses start pending and do not inherit approvals. One analysis runs at a time per backend process with a 150-second overall timeout. SQLite stores source text locally; deletion and cross-run matching are unfinished.

Evidence validation establishes cited text exists at the stated lines. It cannot prove authorship, semantic entailment, calibrated confidence, or absence of other assumptions. File kinds use filename heuristics; the LLM must rely on content/provenance statements. Missing context may yield no candidates. The demo illustrates three curated assumptions and two annotated promotion chains, not general detection quality. AST extraction is Python-only. Generic GitHub semantic links are LLM-proposed and excluded from default traversal; opt in explicitly. Controlled counterfactual execution, semantic cross-commit matching, risk scoring, and VS Code integration are deferred. See [architectural decisions](docs/architecture.md).

## Next three development tasks

1. Add user-declared authoritative requirements and artifact origins; build the shipping threshold fixture and a manually annotated two-domain evaluation set with LLM-only/graph ablations.
2. Implement bounded counterfactual scenarios in a trusted fixture runner, persisting observed results separately from predictions.
3. Extend graph analysis with cross-revision matching, explicit approval carry-forward, interpretable risk factors, and ambiguity-aware dependency resolution. See [roadmap](docs/ROADMAP.md).

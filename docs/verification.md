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


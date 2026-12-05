# Local LLM integration with Ollama

TrustLens reuses its OpenAI-compatible HTTP adapter, Pydantic output contract,
evidence validators, automatic-analysis pipeline, graph builder and SQLite review
store. No OpenAI client SDK, account, ChatGPT session or paid API key is needed.
The reference configuration uses a downloaded open-weight `qwen3:8b` model.

## Install and configure

Install [Ollama](https://ollama.com/download) for your operating system. Start a
local server with these settings. If the desktop app already owns port 11434,
quit it first or configure the same environment/context in that app and restart.
These environment variables belong to the **Ollama process**, not TrustLens's `.env`.

```powershell
$env:OLLAMA_NO_CLOUD="1"
$env:OLLAMA_CONTEXT_LENGTH="32768"
ollama serve
```

In another terminal, download the model and inspect the installed identifiers:

```powershell
ollama pull qwen3:8b
ollama list
```

Downloading weights requires network access once. Local inference uses those
weights without personal API credentials. Ollama documents
[local-only mode](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)
and [context allocation](https://docs.ollama.com/context-length).
On Linux/macOS, use `OLLAMA_NO_CLOUD=1 OLLAMA_CONTEXT_LENGTH=32768 ollama serve`.

Copy `.env.example` to `.env` only if you do not already have configuration;
otherwise edit these values in the existing file:

```dotenv
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=qwen3:8b
LLM_TIMEOUT_SECONDS=300
LLM_PROBE_TIMEOUT_SECONDS=5
LLM_CONTEXT_WINDOW=32768
LLM_MAX_OUTPUT_TOKENS=6000
LLM_TEMPERATURE=0
LLM_EXTRA_BODY={}
# Optional: a real working-tree directory on the backend machine
TRUSTLENS_LOCAL_ROOT=C:/path/to/repository
```

Restart the backend after changing `.env`. Defaults in code point to localhost
with the placeholder key, but leave the model unset until explicitly configured.
The sample environment selects the complete reference configuration. The key
`ollama` is a non-secret compatibility placeholder; local Ollama ignores it.
See [Ollama's compatibility API](https://docs.ollama.com/api/openai-compatibility).

## Run reviews without changing the workflow

Start the backend and frontend using the main README. In **New review**, select
**Local repository** or **Public GitHub**, then **Semantic + static**. Choose a
small file/folder scope containing both requirements and generated artifacts.
The optional **Requirements baseline paths** field accepts comma-separated exact
repository-relative `.md`, `.txt` or `.pdf` paths. These documents are included
alongside the code scope, subject to the same exclusions and hard bounds. A
requested baseline that cannot be included fails the request explicitly.
Local repository reads only `TRUSTLENS_LOCAL_ROOT`; request bodies cannot select
an arbitrary disk root. It includes current uncommitted text and uses a hash of
selected paths and contents as the revision. GitHub still downloads public,
commit-pinned blobs through the existing bounded ingestion path. The GitHub token
is optional and is never sent to the LLM.

The existing demo/default path remains explicitly curated. Selecting **Semantic
+ static** on that same demo instead performs real inference. Benchmarks default
to static; **Static (offline)** always avoids the LLM. A configured default review
of a GitHub or local source uses hybrid analysis. An unconfigured default saves an
ingestion-only snapshot with no findings. A failed semantic request saves **no
analysis**, even if static discovery could have produced findings.

Example API request (backend at port 8000):

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/analyses -Method Post `
  -ContentType application/json `
  -Body '{"source":"local","analysis_method":"hybrid","max_files":10,"scope":""}'
```

Evidence must quote complete, exact source lines in the stored snapshot. Findings
require both human-requirement and generated-decision citations; unknown files,
invalid line ranges, role mismatches and unsupported graph anchors reject the
whole response. Filename classification and declared authorship remain unverified.
Semantic relationships retain `llm_proposed` provenance and remain excluded from
default graph traversal. Findings start pending; approve/reject/clarify still need
an explicit reviewer and note, independently of model output.

## Readiness and inference verification

| Check | Meaning |
| --- | --- |
| `GET /api/health` | Settings and application health only; no provider requests. `llm_configured` is retained for existing clients. |
| `GET /api/llm/status` | A bounded `GET {LLM_BASE_URL}/models`; no repository text is sent. |
| `POST /api/llm/verify` | One synthetic authorized fixture through the production schema/evidence pipeline. No saved review. Shares the analysis lock. |
| Successful semantic review | Validated inference plus exact evidence, persisted as a review with run metadata. |

Status separates `configured`, `reachable`, `model_available`, and
`inference_verified`. `null` means unknown/not checked, never success. Any HTTP
response establishes reachability, including access errors. Model availability
means the **exact configured ID** appeared in `/models`. Missing/unsupported
listing means unknown; explicit inference verification can still succeed. A
successful POST establishes model availability and verified inference even if
listing is unsupported. A listed model can still fail inference.

The GET status does not perform inference. Its `last_verification`, if present,
records the last successful inference in this backend process; it is historical,
timestamped, and separate from the fresh availability probe. Restarting clears
that status record; persisted analyses retain their run metadata. A failed POST
reports `inference_verified=false`; a request skipped before inference leaves it
unknown. Verification means a valid response, not correct detection or approval.

The repository dialog shows these states and offers a synthetic verification
button. Checking readiness does not trigger verification automatically.

## Structured output, model switching and errors

For slower local machines, `LLM_REQUEST_FORMAT=compact` with
`LLM_OUTPUT_SCOPE=findings` uses a smaller, provider-independent JSON-schema
contract. Every selected source line is retained; nonblank lines receive bounded
citation IDs mapped to their original files and line numbers. The model selects
requirement and decision IDs in separate mandatory fields instead of reproducing
quotations, counting lines or choosing provenance roles. TrustLens resolves those
references directly against the immutable snapshot and
then applies the existing role, range and exact-evidence validators. It does not
search for intended text, repair quotations or accept references outside the
snapshot. A provider returning quotation fields in this contract is rejected.
The persisted finding/evidence and graph contracts remain unchanged. A correctly
resolved citation still cannot establish semantic entailment or authorization.

`LLM_MAX_FINDINGS` (1–20) is an explicit per-request candidate budget, not a
completeness guarantee. Compact responses also constrain rationale/impact length
and evidence count to limit generation time. Compact requests support findings
with static graph discovery; `LLM_REQUEST_FORMAT=full` retains the original full
semantic graph/proposal contract. No request-format downgrade occurs on failure.
Frozen budgets and saved runs record the configured format. The review dialog
shows elapsed time, and errors distinguish acquisition, inference and the overall
analysis deadline instead of treating every timeout as an oversized repository.
GitHub acquisition has its own bounded deadline, configured with
`TRUSTLENS_INGESTION_TIMEOUT_SECONDS` (default 180, maximum 300 seconds), separate
from inference plus its 60-second orchestration allowance. Individual HTTP/PDF
limits still apply.

The adapter sends one non-streaming `POST /chat/completions`, using `model`,
`temperature`, `max_tokens` and `response_format.type=json_schema`, with the
`AnalysisOutput` schema and strict object properties. It does not use Ollama-only
SDKs, `/api/chat`, hard-coded model branches or provider guessing. See
[structured outputs](https://docs.ollama.com/capabilities/structured-outputs).
Only final message content is parsed; reasoning traces are not repository evidence.
JSON fences, prose wrappers, malformed envelopes, incomplete/refused outputs and
invalid evidence are rejected rather than repaired or replaced.

To switch locally, `ollama pull <model>` and change `LLM_MODEL` to the exact
installed ID. A different OpenAI-compatible server may use another
`LLM_BASE_URL`, key and model without code changes. Setting a remote base URL
explicitly authorizes sending the selected snapshot there; the UI labels it an
explicit remote endpoint. TrustLens never selects a remote provider as a default
or fallback. HTTP redirects are disabled and environment proxies are ignored.
An administrator-configured local server/proxy must itself be trusted; use
`OLLAMA_NO_CLOUD=1` to disable Ollama cloud models and web search.

`LLM_EXTRA_BODY` is an optional JSON object for provider extensions. For Ollama's
OpenAI-compatible chat-completions API, use `{"reasoning_effort":"none"}` to
disable Qwen3 thinking. The native API's `think` boolean is not a supported
chat-completions field in Ollama 0.40.16 and is silently ignored there.
It cannot override model, messages, schema, streaming or core budgets. Leave it
empty for the reference request, and verify again after a change. Thinking models
may consume the output budget before producing JSON; do not treat their reasoning
as a usable result. Parameters and thinking controls differ across models/versions.

`LLM_OUTPUT_SCOPE=full` retains semantic findings, relationship proposals and
promotion proposals. For a CPU-focused hybrid review, set
`LLM_OUTPUT_SCOPE=findings`: the LLM produces assumption findings with the same
strict evidence validation, while existing static discovery supplies graph links.
The schema constrains semantic relationship/promotion arrays to empty in this
profile; a provider ignoring that constraint is rejected. This is an explicit
configuration choice, never a fallback after a failed response. Full semantic
graph proposals remain available without code changes by switching back to `full`.

| Error code | Action |
| --- | --- |
| `not_configured` | Set all three LLM settings. |
| `unreachable` / `timeout` | Start/check the server; allow time for cold loading or CPU inference. |
| `model_unavailable` | Install the configured ID; `ollama pull qwen3:8b` for the reference. |
| `model_or_endpoint_unavailable` | HTTP 404 may mean a missing model or incorrect API root. Check both. |
| `context_limit` / `input_limit` | Narrow scope or increase matching server/client budgets. Source is never truncated to fit. |
| `output_limit` | Narrow scope or adjust output/context budget; partial findings are discarded. |
| `unsupported_request` | Check JSON-schema support and configured extensions; no JSON-mode downgrade. |
| `malformed_response` / `invalid_evidence` | No review saved. Inspect scope/model capability and retry explicitly. |
| `access_denied` / `provider_error` | Check the configured server; no alternate endpoint is tried. |

Analysis errors keep a readable `detail` string for existing UI clients and add an
`X-TrustLens-Error` header. Timeouts return HTTP 504; other semantic failures use
502. Provider response bodies, credentials and repository text are not exposed in
error messages. There are no automatic retries or fallback predictions.

## Hardware and context limits

The reference [Q4_K_M model download](https://ollama.com/library/qwen3:8b) is about
5.2 GB. Download size is not total runtime memory. Budget additional RAM/VRAM for
context, runtime and the OS. A machine with 16 GB RAM is a practical starting
point for small scopes; GPU acceleration and more memory improve latency. This is
planning guidance, not a measured minimum for this machine. On this measured CPU
setup, the small Poker repository exceeded practical interactive latency with 8B;
loading the weights does not imply usable review speed. CPU operation may
need a longer timeout. Use `ollama ps` to inspect CPU/GPU offloading and allocated
context. Reduce model size/context if memory is insufficient, then reverify.

Without an explicitly configured tokenizer, the client estimates input conservatively using UTF-8 bytes of the actual message
contents, including line numbering, system messages, schema and a framing
allowance, and reserves `LLM_MAX_OUTPUT_TOKENS`. Repository JSON is compact, while
source line text and original line numbers are preserved exactly. JSON transport
escaping is decoded before tokenization and is not counted a second time. This
estimate is intentionally stricter than typical tokenization;
some inputs that would fit will be rejected. `LLM_CONTEXT_WINDOW` is a declared
budget, not a command that changes the provider context. Set the Ollama allocation
separately and check it. A generic OpenAI-compatible API cannot prove the actual
tokenizer or detect every server-side silent truncation. Large repositories need
explicit scope selection; this milestone does not implement chunking or retrieval.

Optionally set `LLM_TOKENIZER_PATH` to an existing local Hugging Face
`tokenizer.json` and `LLM_TOKENIZER_MODEL` to the exact `LLM_MODEL` ID. Counting
then uses that vocabulary, with a 512-token framing allowance, schema accounting
and the unchanged output reserve. TrustLens never downloads a tokenizer at runtime
or transmits text to a token-counting service. It records the tokenizer SHA-256,
counting method and estimated input count in inference metadata. The declared
model binding is an operator assertion, not proof that a custom model uses that
vocabulary. A missing/invalid file or model-binding mismatch fails before inference;
update or clear both settings when switching models. `tokenizer_configuration`
identifies these errors. A server's chat template may differ from the estimate.

To reproduce the optional reference tokenizer setup, create the local directory,
download only the public vocabulary, and verify its hash before configuring it:

```powershell
New-Item -ItemType Directory -Force .local/tokenizers
curl.exe --fail --location https://huggingface.co/Qwen/Qwen3-8B/resolve/b968826d9c46dd6066d109eabc6255188de91218/tokenizer.json --output .local/tokenizers/qwen3-8b-tokenizer.json
Get-FileHash .local/tokenizers/qwen3-8b-tokenizer.json -Algorithm SHA256
```

The expected SHA-256 is recorded in the execution record below. This one-time
download sends no repository contents. Use a matching vocabulary for other models;
clear the optional settings to return to the conservative byte bound. For model
comparison matrices, use separate plans with matching tokenizer configurations,
or clear the tokenizer settings for a common conservative counting policy.

## PDF requirements and assessment coverage

Allowlisted text PDFs are extracted locally in a disposable subprocess, with a
20-second timeout and 512 MiB process-memory limit. Defaults are 2 MB per original,
10 MB total PDF originals and 32 pages per PDF; configure `MAX_PDF_SOURCE_BYTES`,
`MAX_PDF_TOTAL_BYTES`, `MAX_PDF_PAGES` and `PDF_TIMEOUT_SECONDS`. Extracted text
also obeys the existing per-file and aggregate text budgets. Encrypted, malformed,
oversized and image-only documents are excluded with warnings; explicitly selected
baseline paths fail closed if exclusion prevents inclusion. No OCR is performed.

Snapshots retain original SHA-256/size, extraction version, physical page counts
and page-to-line mappings. Exact evidence still cites stored text lines; the UI
also shows PDF pages and a commit-pinned original link for GitHub. Extraction
normalizes line endings and trailing whitespace. Layout, diagrams and images can
be lost; compare important evidence against the original. Worksheet/instruction
filenames are eligible requirements heuristics, not verified human authorship or
approval. PNG/JPEG contents and scanned requirements remain unsupported.

Semantic assumption detection requires selected requirements evidence. When no
baseline is present, the pipeline saves the bounded source/static structure but
skips inference and records `assessment.status=missing_requirements`, with
`llm_inference_performed=false`. The UI says **Assumption assessment not run**;
zero is not a successful clean assessment. Legacy saved reviews derive the same
coverage warning from their actual sources. Saved snapshots and human decisions
are never rewritten. When a baseline is present, an accepted zero-result response
means no supported candidates were returned, without completeness guarantees.
Transport/schema verification, document coverage, semantic validity and human
authorization remain separate questions.

## Reproduce tests and the paired comparison

From the repository root:

```powershell
.venv/Scripts/python.exe -m pytest backend/tests -q
.venv/Scripts/python.exe -m trustlens.llm_smoke --base-url http://localhost:11434/v1 --model qwen3:8b --output .local/ollama-smoke.json
cd frontend
npm.cmd test
npm.cmd run build
```

The smoke command uses real HTTP unless called by mocked tests. It checks model
listing, then sends exactly one semantic request per available case, with no
retries. It always runs static analysis on the same selected source bytes.
Report contents include full findings/citations, revisions, model response IDs,
elapsed times, optional token usage, request/response/provider/prompt hashes and
budgets. No usage is invented when a provider omits it. It never reads your
configured repository root. Remote smoke endpoints additionally require
`--allow-remote`. Exit codes: 0 all responses validated; 1 inference failed;
2 unavailable/unconfigured. A schema-valid response with zero findings is a
successful transport/inference check, not proof of semantic quality.

The fixtures in `benchmarks/local_llm/` contain explicit authorship statements.
Their case names/expectations are not part of model input. The authorized case
approves a 24-hour deadline; the unauthorized case leaves the deadline unspecified
while the generated specification and code adopt 24 hours; the ambiguous case
keeps a deadline unresolved and labels 24 hours an illustrative example only.
No ingested code is executed. These three synthetic cases are an integration
comparison, not independently labeled research validation.

### Execution record: 2026-11-24

The initial probe found no reachable Ollama server. On the user's subsequent
setup request, Ollama **0.40.16** was installed from the official portable Windows
archive, selecting the CPU runtime instead of unused CUDA/Vulkan libraries after
the full installer download stalled. The executable's Authenticode signature was
valid and identified **Ollama Inc.**; archive entries passed size/CRC checks. The
runtime resides in `.local/ollama/`, and model weights use the standard user
`~/.ollama/models` directory. The installed model manifest digest is
`500a1f067a9f782620b40bee6f7b0c89e17ae61f686b92c24933e4ca4b2b8b41`.

The setup uses the requested localhost endpoint and `qwen3:8b`, with a 32K context,
a 900-second CPU inference deadline, and these explicit settings in the ignored
root `.env`:

```dotenv
LLM_EXTRA_BODY={"reasoning_effort":"none"}
LLM_OUTPUT_SCOPE=findings
```

The first attempted thinking-control field (`think:false`) was found to be
unsupported by this version's OpenAI chat-completions request structure and was
corrected. A subsequent full-proposal response failed strict evidence validation;
no analysis or fallback findings were saved. The explicit findings-only profile
was then selected for this CPU setup. It keeps semantic assumption detection and
exact citation validation, while static discovery supplies graph relationships.
Full semantic graph proposals remain configurable with `LLM_OUTPUT_SCOPE=full`,
but were not successfully verified in this setup. The UI discloses the selected
profile. This profile is selected before inference, not as automatic error recovery.

The server is bound to `127.0.0.1:11434`, with `OLLAMA_NO_CLOUD=1` confirmed in its
startup log. A per-user Windows login shortcut starts `.local/start-ollama.ps1`
in the background. The runtime directory was added to the user PATH for future
terminal sessions. To start it manually from the project root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .local/start-ollama.ps1
```

TrustLens's existing backend was reloaded with the new configuration. A real
`POST /api/llm/verify` passed the schema/evidence pipeline in **11.6 seconds** using
the dedicated, explicitly authorized notification-policy fixture: **654 prompt
tokens, 20 completion tokens**. No repository acquisition or saved review is part
of this readiness check. Its metadata is `.local/ollama-verification.json`.
`GET /api/llm/status` now reports configured/reachable/model available and a
successful timestamped `last_verification`. The UI displays a same-model
successful record without automatically running inference again; current
availability and the historical timestamp remain separate.

The actual three-case smoke comparison also completed, using real HTTP and
unmodified provider responses. The setup harness additionally retained the raw
synthetic responses locally for diagnosis; these are not mocked predictions.
The reproducible CLI remains `python -m trustlens.llm_smoke`.

| Fixture | Static findings | Actual semantic findings | Response validation |
| --- | ---: | ---: | --- |
| Prose-authorized 24-hour cutoff | 0 | 1 | Passed; 151.4 seconds |
| Unauthorized 24-hour deadline | 1 | 1 | Passed; 161.2 seconds |
| Requirement remains ambiguous | 0 | 1 | Passed; 194.4 seconds |

The model identified the unauthorized 24-hour rule with exact requirement,
specification and code citations. It also raised an equality-boundary hypothesis
in the prose-authorized case. That case authorizes the cutoff in prose but does
not give the formal comparison expression. Its boundary interpretation is not
independently adjudicated. In the ambiguity case, the model flagged the unresolved
deadline despite the specification marking the 24-hour example as unselected;
this is a false-positive warning, not evidence that a policy was adopted.
Citation validity establishes source existence, not correctness or entailment.
These results are a small integration comparison, not research efficacy metrics.
No hypothesis was automatically approved or substituted with a demo result.

The complete paired results are `.local/ollama-smoke.json`; the setup/readiness
record is `.local/ollama-setup-status.json`. Earlier unavailable/failed attempts
are retained separately in `.local/`. All contain synthetic inputs or setup
metadata; no personal repository was reviewed during setup.

Validation passed: **191 backend tests**, **139 frontend tests**, and the frontend
production build. The backend reports one existing Starlette/httpx deprecation
warning. Frontend test/build execution needed broader filesystem access because
esbuild's config resolution was blocked by the workspace sandbox; both succeeded
with access granted for those commands.

Remaining limits: this machine has about 16 GB RAM and Intel integrated graphics,
so the reference model runs on the CPU. The tiny semantic cases took roughly
2.5?3.2 minutes each on the shared machine; larger scopes can take longer or exceed
configured budgets. Keep scopes small. The model overflags ambiguous requirements,
and full semantic graph proposals failed the initial evidence check. Exact text
validation cannot establish authorship, calibrated confidence, human intent or
absence of approval elsewhere. Local acquisition is not atomic, and filename
exclusions are not secret scanning. Human review remains required. No personal
API credentials, cloud inference, automatic commits or pushes were used.

### Context-guard follow-up: 2026-11-24

The public `tbhrobrecht/Poker-Template` snapshot reproduced a false context-limit
rejection: eight selected files contained 9,510 source bytes, but the guard counted
JSON transport escaping a second time. The old conservative input-plus-output
budget was 33,531 against a 32,768-token context. Counting actual message contents
and compact schema JSON, with the framing allowance and output reserve retained,
reduces this to about 29,800. The repository JSON is compacted without changing
any source line, file selection or original line number. No model or context-size
increase was needed. Genuinely oversized requests still fail before transmission,
with the estimated input, output reserve and configured limit in the error.

A cold CPU inference then exceeded the former 900-second deadline while processing
5,120 of 5,303 input tokens. The local `.env` inference deadline was increased to
1,800 seconds; the model and 32K context remained unchanged. Cold runs can therefore
be substantially slower than the earlier tiny smoke cases. A subsequent retry
was intentionally cancelled while reloading the API's missing-baseline handling;
no failed or interrupted analysis was persisted.

That earlier eight-file selection had no artifact classified as human requirements. Since
all accepted findings already require such evidence, the provider schema now
requires an empty findings array when no eligible baseline is selected. Providers
ignoring that restriction still fail evidence validation. A specific snapshot
warning explains that requirement-backed findings are unavailable and asks for a
human-authored requirements document. README text is not silently reclassified,
missing requirements are not invented, and no demo findings are substituted.
Static graph links and the complete snapshot remain available.

**Correction:** the repository itself does contain requirements, in six PDF
worksheets that this earlier ingestion path excluded. The forced-empty response
and green ready banner did not constitute a useful requirement comparison. The
PDF/coverage follow-up below supersedes that behavior; the old immutable review
is retained as a record of its actual incomplete source selection.

The final request through `POST /api/analyses` succeeded with HTTP 201:

- Analysis: `8ed20f63-7c40-4fe9-b8cf-d83614da047d`.
- Commit: `26b49d4ada688d62bfdbf4a6f01fc78a1026286c`.
- Model/mode: `qwen3:8b`, hybrid; all eight files retained.
- Usage: 5,303 prompt tokens and 22 completion tokens.
- Final warm inference: 13.6 seconds; this reused the previously processed input
  and is not a cold-performance measurement.
- Findings: zero, with the explicit missing-requirements warning. This does not
  establish absence of unauthorized decisions or approval in other material.
- Actual saved response: `.local/poker-review-response.json`.

All **195 backend tests passed**, including regression cases for double-encoding,
quote/Unicode/line preservation, genuine oversize rejection, and absent-baseline
handling. No frontend code changed in this follow-up. No commit or push was made.

### PDF coverage follow-up: 2026-11-24

Inspection of the full pinned GitHub tree found six instruction worksheets plus
the workshop slides. The current ingester selects **15 files**, including **29 PDF
pages**, with **32,698 bytes** of extracted/text source. All six worksheets are
eligible requirements baselines. This is source coverage, not a claim that every
requirement has been interpreted correctly. `helpful_terminology.png` is still
outside supported text/PDF extraction.

On this machine, the optional local tokenizer is configured as:

```dotenv
LLM_TOKENIZER_PATH=.local/tokenizers/qwen3-8b-tokenizer.json
LLM_TOKENIZER_MODEL=qwen3:8b
```

The file was obtained from the official `Qwen/Qwen3-8B` tokenizer at revision
`b968826d9c46dd6066d109eabc6255188de91218`; its SHA-256 is
`aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4`.
It is an ignored local setup artifact, not bundled with the application. The full
15-file prompt estimates **17,478 input tokens plus 6,000 output tokens**, fitting
the unchanged 32,768 context declaration. This verifies ingestion and the client
budget, not a full-repository inference run or the server's exact template count.

For a reproducible focused review in **New review**, select **Public GitHub**,
enter `https://github.com/tbhrobrecht/Poker-Template`, branch `main`, code scope
`game.py`, and requirements baseline
`workstations/game_py_student_worksheet.pdf`. Select **Semantic + static**.
Leave scope empty for all eligible files, at the cost of a much slower CPU run.
Refresh the frontend and create a **new** review; saved reviews keep the sources
they originally ingested and now show the missing-baseline coverage warning.

The worksheets provide explicit implementation instructions. A missing `TODO`
implementation is not, by itself, evidence of a decision introduced without
authorization. Findings must still cite an actual requirement and an actual
adopted decision. Zero supported findings can be legitimate for a scaffold and
still says nothing about functional completeness or undiscovered assumptions.

Validation: **212 backend tests**, **147 frontend tests**, and the production build
passed. Coverage includes local/GitHub PDF acquisition, original checksums,
physical page mappings, exact quotations, invalid/limited documents, subprocess
timeouts, explicit baseline selection outside code scope, positive PDF-backed
candidate validation, local tokenizer bounds/configuration failures, legacy review
warnings and preservation of human review/graph interactions.

The real focused `game.py`/worksheet request ran against local `qwen3:8b` and
returned a response, but **failed evidence/relationship validation**. No new
analysis, candidates or human decisions were saved. This is a failed semantic
review, not a successful zero-finding result. The local runner reported 3,302
prompt tokens, 2,036 decoded tokens and about 28.2 minutes of model processing;
the request including acquisition took about 29 minutes. Those are runner log
observations, not a persisted validated `LLMRun`. The response was not rewritten,
retried or replaced. The same two artifact objects produced zero static
candidates; semantic candidate counts are unavailable because validation failed.
The diagnostic error is `.local/poker-pdf-focused-review.json`; the identical-source
offline result is `.local/poker-static-focused.json`.

The model therefore remains unreliable for this real review despite passing
earlier synthetic integration checks. The root repository prompt fits the client
budget, but full-repository inference has not been verified and is likely too
slow on this CPU setup. Validated citations would still not prove semantic
correctness. Frozen comparison/smoke budgets now include local vocabulary identity
and PDF bounds; changed source/budgets require new prospective plans rather than
rewriting archived research results.

After the failed repository review, `POST /api/llm/verify` succeeded again with
the actual local model: **25.3 seconds, 630 prompt tokens and 20 completion
tokens**. Readiness reports configured/reachable/model available/verified inference
as true, with the successful synthetic timestamp. The saved verification record
is `.local/ollama-verification-after-pdf.json`. This verifies the small synthetic
schema/evidence request; it does **not** change the Poker review's failed status.

### CPU timeout follow-up and explicit smaller-model choice: 2026-11-24

The later full-repository 8B attempt consumed its deadline processing **16,165
prompt tokens**, before returning findings. The small code repository also contains
29 pages of instructional PDFs; per-line JSON and the full proposal schema added
overhead. The generic timeout message incorrectly implied that a smaller repository
was the universal remedy. Acquisition failures, inference timeouts and the overall
request deadline now have distinct messages/codes, and the dialog shows elapsed time.

The new explicit compact profile retains **all 15 artifacts and all source lines**.
The actual 8B runner received **12,025 prompt tokens**; its allocation fell from
about **10.35 GB** (32K context, f16 cache) to **6.77 GB** (16K, q8_0 cache).
These are allocation/input observations, not a completed runtime comparison. That
8B diagnostic was cancelled when the user selected a smaller local default.
No predictions were generated from the cancelled request.

An interim smaller-model CPU profile was tested at the user's request. The final active profile is recorded below:

```dotenv
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=qwen3:1.7b
LLM_OUTPUT_SCOPE=findings
LLM_REQUEST_FORMAT=compact
LLM_MAX_FINDINGS=2
LLM_MAX_OUTPUT_TOKENS=2048
LLM_CONTEXT_WINDOW=16384
LLM_TIMEOUT_SECONDS=900
LLM_EXTRA_BODY={"reasoning_effort":"none"}
LLM_TOKENIZER_PATH=.local/tokenizers/qwen3-1.7b-tokenizer.json
LLM_TOKENIZER_MODEL=qwen3:1.7b
```

The initial memory experiment used `OLLAMA_FLASH_ATTENTION=1` and
`OLLAMA_KV_CACHE_TYPE=q8_0`. It reduced allocation, but the smaller-model CPU
prefill remained slow: 6,144 tokens took 402 seconds. That diagnostic was cancelled
for a controlled runtime comparison; no review or predictions were saved.

The final CPU startup script and user environment instead set
`OLLAMA_CONTEXT_LENGTH=16384`, `OLLAMA_FLASH_ATTENTION=0` and
`OLLAMA_KV_CACHE_TYPE=f16`, retaining loopback binding and `OLLAMA_NO_CLOUD=1`.
The interim `qwen3:1.7b` allocation was about **4.43 GB** in this configuration, and
6,144 prompt tokens took **139 seconds**. This is a local observation, not a
general claim about attention kernels on other hardware. The q8 run's initial
portion overlapped regression checks, so the observations are not an isolated
hardware benchmark. Ollama documents these settings and the cache tradeoff in its
[official FAQ](https://github.com/ollama/ollama/blob/main/docs/faq.mdx).

The installed interim `qwen3:1.7b` manifest digest is
`8f68893c685c3ddff2aa3fffce2aa60a30bb2da65ca488b61fff134a4d1730e7`.
Its tokenizer was verified from `Qwen/Qwen3-1.7B` revision
`70d244cc86ccca08cf5af4e1e306ecf908b1ad5e`, SHA-256
`aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4`.
Both model/tokenizer choices are explicit configuration; no fallback is used.

`qwen3:8b` remains installed as the original reference, and `.env.example` retains
that reference configuration. To switch back, change `LLM_MODEL=qwen3:8b` and use
the original `qwen3-8b-tokenizer.json` path with
`LLM_TOKENIZER_MODEL=qwen3:8b`; restart the backend and reverify. Keep compact mode
for lower overhead, or explicitly select the full request/proposal profile with
matching context/output budgets. No automatic model or provider fallback exists.

Validation: **224 backend tests**, **147 frontend tests**, and the frontend
production build passed. New checks exercise compact source preservation, positive
candidate resolution, unknown/zero source IDs, role mismatches,
unexpected generated quotation fields, candidate-budget enforcement and acquisition
failure classification. Smaller-model detection quality remains a separate live
check and is not established by these mocked regressions.


### Final active CPU profile and actual results

The user's explicit preference was a smaller local model for speed. The active
root `.env` now selects this profile; `qwen3:8b` remains installed as the original
reference and `.env.example` retains that reference configuration:

```dotenv
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=ollama
LLM_MODEL=qwen2.5-coder:1.5b
LLM_OUTPUT_SCOPE=findings
LLM_REQUEST_FORMAT=compact
LLM_MAX_FINDINGS=2
LLM_MAX_OUTPUT_TOKENS=2048
LLM_CONTEXT_WINDOW=16384
LLM_TIMEOUT_SECONDS=900
LLM_EXTRA_BODY={}
LLM_TOKENIZER_PATH=.local/tokenizers/qwen2.5-coder-1.5b-tokenizer.json
LLM_TOKENIZER_MODEL=qwen2.5-coder:1.5b
```

Install it with `ollama pull qwen2.5-coder:1.5b`. Its installed manifest digest is
`d7372fd828518a4d38b1eb196c673c31a85f2ed302b3d1e406c4c2d1b64a0668`.
The official tokenizer source is `Qwen/Qwen2.5-Coder-1.5B-Instruct`, revision
`2e1fd397ee46e1388853d2af2c993145b0f1098a`, SHA-256
`c0382117ea329cdf097041132f6d735924b697924d6f6fc3945713e96ce87539`.
Its bytes also matched official Git blob SHA-1
`443909a61d429dff23010e5bddd28ff530edda00`. Runtime token counting stays local.

The final compact contract uses bounded source-line IDs with separate mandatory
requirement/decision fields, preventing missing-role or invented-location replies
from being accepted. Multiple selected lines retain their individual original
citations. Nonblank lines receive IDs; blank source lines remain present. Every
selected file is retained. Confidence is model-selected on a discrete
0/0.25/0.5/0.75/1 scale, remains uncalibrated, and is never repaired from a percentage.
The earlier line-range prototype was rejected after a real response invented
locations and cited only supporting context; no failed result was saved.

Actual completed runs against commit `26b49d4ada688d62bfdbf4a6f01fc78a1026286c`:

| Run | Actual result |
| --- | --- |
| Full selected GitHub snapshot, model pass | 15 files, 6 requirements worksheets; 385.7 seconds; 12,412 prompt / 592 completion tokens; validated and persisted as `13a3b4e7-a477-4713-aa07-95b86bd403b7`. The already acquired snapshot was reused, so this excludes download time. |
| Normal `POST /api/analyses`, fresh GitHub acquisition | HTTP 201 in 107.0 seconds; 15 files, same commit and request hash; 83.8 seconds inference with warm provider cache; 12,412 prompt / 582 completion tokens; saved review `f253cea5-0947-4e4c-816a-acc22acf7b08`. This is not a cold-performance measurement. |
| Final `POST /api/llm/verify` | Actual local response validated in 17.4 seconds; 482 prompt / 198 completion tokens; configured, reachable, available and historical verified inference all recorded. This check does not establish semantic quality. |

The full model pass returned two pending hypotheses titled **Unimplemented TODOs**.
These are not confirmed unauthorized decisions. They appear to confuse incomplete
workshop implementations with adopted policies. The exact same API snapshot
produced **zero static candidates**. The live synthetic comparison is also weak:

| Fixture | Static candidates | Semantic hypotheses | Interpretation |
| --- | ---: | ---: | --- |
| Authorized | 0 | 1 | Overflags an already authorized rule as unimplemented. |
| Unauthorized | 1 | 1 | Misstates the requirement and frames the chosen deadline as an implementation defect. This is not a correct semantic detection claim. |
| Ambiguous, unselected example | 0 | 1 | Treats an unselected/open policy as an unauthorized decision. |

These are exposed development fixtures used while improving the request contract,
not independent research validation. A classification-first output experiment did
not improve their results and was not retained. Both smaller-model trials showed
poor reasoning; valid JSON and exact citations do not make their explanations
correct. **The CPU integration works, but this small model is not a reliable
assumption detector.** Human review remains mandatory. Larger models/hardware and
independent validation remain future work; no remote provider or demo prediction
was substituted to hide this limitation.

Artifacts are `.local/poker-compact-live-report.json`,
`.local/poker-compact-review.json`, `.local/poker-api-cpu-report.json`,
`.local/poker-api-cpu-review.json`, `.local/poker-api-cpu-static.json`,
`.local/ollama-smoke-qwen2.5-coder-1.5b-final.json`, and
`.local/final-cpu-llm-verification.json`. Failed/interim trials remain separately
identified in `.local/`. Existing saved reviews and human decisions were retained.

Final checks: 224 backend tests passed; 147 frontend tests passed, with the final
readiness/dialog changes additionally covered by their 13 focused tests; the
production build passed. No commits, pushes, paid API credentials or external
repository inference were used.

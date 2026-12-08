# Evaluation on demo projects and open-source specs

## Data

- **Development demo projects** (`benchmarks/demo_repos/`): clinic appointments, food
  delivery, library loans. 19 planted decisions, 7 restatements. Answer key
  `benchmarks/annotations/demo-repos.json`, written before the first run. The v5 rules
  were developed while looking at these, so their scores here are not a fair test.
- **Held-out demo projects** (`benchmarks/demo_repos_heldout/`): parking garage, account
  recovery. 14 planted decisions, 5 restatements. Answer key
  `benchmarks/annotations/demo-repos-heldout.json`, written **before** the v5 rules were
  implemented. Same author as the rules, so not independent.
- **Open-source Kiro spec projects** (`benchmarks/open_source/repos.json`): each has a
  feature `requirements.md` and a generated `design.md`, pinned to a commit. Three were
  used while removing structural noise ("tuning"); two were only run after the rules
  were frozen ("fresh"). No answer key exists, so only precision is reported, judged by
  one person (`benchmarks/open_source/judgments-v5.json`).

A finding counts as a hit when its cited decision is a planted specification line or
the code implementing it. Anything else is a false alarm.

## Rules v5 (discovery version 5)

The v4 rules only fired when a spec line shared two words with exactly one requirement
line and introduced a time quantity or a before/after/only qualifier. v5 adds:

- **Committed values**: any number, clock time, number word or multiple ("twice",
  "double") that no related requirement line states. Unit-equivalent amounts
  ("21 days" vs "three weeks") are not new. Distinctive numbers (3+ characters, such as
  404 or 0.25) are not new if any requirement line states them.
- **Policy cues**: only, never, always, at most/least, capped, blocked, locked, rejected,
  deleted, silently, automatically, by default, permanently, expires, instead of,
  rather than, not accepted, if/unless. A requirement's WHEN/WHILE/WHERE covers a spec's
  "if".
- **Looser matching**: one shared word is enough; ties no longer suppress a line. A
  spec line on a topic no requirement mentions is cited against the requirements'
  open-questions line, if there is one.
- **Structural noise removed**: fenced code blocks, table separators, testing sections,
  URLs and ports, dates, versions, years, colours and cross-references
  ("Requirements 1.1", "Property 3").
- Lines in one file restating the same new numbers become one finding.
- "Open questions" (plural) is now recognised as an explicitly open requirement.

Hybrid mode keeps rule findings alongside LLM findings. A rule finding is dropped as a
duplicate when the LLM cited the same decision line, or the same number in the same file.

## Results

| Data | Method | Found | False alarms |
| --- | --- | --- | --- |
| Development (19) | Rules v4 | 2 | 0 |
| Development (19) | Rules v5 | 18 | 1 |
| Development (19) | Rules v4 + Mistral 7B | 11 | 0 |
| Development (19) | Rules v5 + Mistral 7B | 19 | 1 |
| Held-out (14) | Rules v4 | 3 | 0 |
| **Held-out (14)** | **Rules v5** | **13** | **0** |
| Held-out (14) | Rules v5 + Mistral 7B | 13 | 0 |
| Synthetic benchmark (9 assumptions) | Rules v4 and v5 | 9 | 0 |

With Mistral, some decisions are reported twice (28 findings for 19 decisions in development, 18 for 14 held-out) because the LLM cites code lines while the rules cite the spec line; duplicates are not counted as false alarms but a reviewer sees them.

Misses with rules v5: "doctors see patient phone numbers" (a disclosure decision with no
number or cue) and "users are notified by email" (email already appears in a related
requirement line). The development false alarm is "A cart can only contain items from
one restaurant": "only" is new wording for "one restaurant at a time".

Open-source specs, rules v5 only:

| Repos | Findings | Product decisions | Unrequested process choices |
| --- | --- | --- | --- |
| 3 tuning repos, before noise fixes | 30 | 3 | 8 |
| 3 tuning repos, after | 15 | 3 | 0 |
| **2 fresh repos** | **8** | **5** | **1** |

Fresh-repo decisions: AES-256 at rest, TLS 1.3 in transit, anonymising data before AI
processing, an unrequested OCR receipt-scanning feature, and defining disposable income
as income after fixed expenses. The second fresh repo produced no findings; without an
answer key it is unknown what was missed. Remaining noise is mostly design-overview
sentences and "For any…" property lines that restate requirements. A German design
against English requirements defeats word matching.

The open-source design documents (about 50k tokens) exceed Mistral 7B's 32k context,
so the LLM step could not run on them.

## Limits

Planted projects and answer keys are ours. Open-source precision is one person's
judgment. Mistral output is not fully repeatable at temperature 0.

## Reproduce (from `backend/`)

    python ../benchmarks/run_demo_repos.py static demo_repos demo-repos.json
    python ../benchmarks/run_demo_repos.py static demo_repos_heldout demo-repos-heldout.json
    python ../benchmarks/run_open_source.py static
    LLM_BASE_URL=http://localhost:11434/v1 LLM_API_KEY=ollama LLM_MODEL=mistral:7b \
      LLM_REQUEST_FORMAT=compact LLM_OUTPUT_SCOPE=findings \
      python ../benchmarks/run_demo_repos.py hybrid demo_repos demo-repos.json

Raw output: `benchmarks/results/demo-repos-*.json`, `open-source-static-v5.json`.

# Demo repository evaluation

Three small projects in `benchmarks/demo_repos/` (clinic appointments, food delivery,
library loans). Each has human requirements, an AI-style generated specification,
Python code and tests. The specifications contain 19 planted decisions the
requirements leave open, and 7 lines that only restate the requirements.

The answer key (`benchmarks/annotations/demo-repos.json`) was written before the first
run. A finding counts as a hit when its cited decision is a planted specification line
or the code that implements it; any other finding is a false alarm.

| Method | Found | False alarms | Time per project |
| --- | --- | --- | --- |
| Rules only | 2 / 19 | 0 | ≤ 10 ms |
| Rules + Mistral 7B (Ollama, compact) | 10 / 19 | 0 | 12–36 s |
| Rules + Mistral 7B, merged (current hybrid) | 11 / 19 | 0 | 17–40 s |
| Rules + llama3.2 3B (Ollama, compact) | 0 / 19 | 0 | 1–4 s |

Per project with Mistral 7B: library 5/6, delivery 3/6, clinic 2/7. Misses are mostly
plain numeric limits (slot length, fees, no-show block, fee formula). The first Mistral run
replaced rule findings with LLM findings, so the two rule hits (SMS reminders, hold expiry)
were lost. Hybrid mode now keeps rule findings whose decision lines the LLM did not cite:
11/19 (clinic 3/7, delivery 2/6, library 6/6). Ollama output is not fully repeatable at
temperature 0: the merged run lost the minimum-order finding the first run had.

Limits: the projects and answer key are ours, three projects is small, and a single
run at temperature 0 was scored.

Reproduce from `backend/`:

    python ../benchmarks/run_demo_repos.py static
    LLM_BASE_URL=http://localhost:11434/v1 LLM_API_KEY=ollama LLM_MODEL=mistral:7b \
      LLM_REQUEST_FORMAT=compact LLM_OUTPUT_SCOPE=findings \
      python ../benchmarks/run_demo_repos.py hybrid

Raw output: `benchmarks/results/demo-repos-*.json` (`-merged` is the current hybrid mode).

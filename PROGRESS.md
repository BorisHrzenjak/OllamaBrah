# OllamaBrah Agent handoff

Read [AGENTS.md](AGENTS.md), this file and [plan.md](plan.md) in that order.
The plan owns all milestone checkboxes. Older harness and reliability notes are historical.

## Current position

- **Completed milestones** — M0 baseline (`2acc229`) and [M1 minimal native loop](plan.md#m1--minimal-native-loop) (`33b2c59`) are verified.
- **Last manually verified** — M1. The user approved all five checks, including Stop.
- **Next milestone** — [M2 — Files, documents and research](plan.md#m2--files-documents-and-research). M2.1 is not started.
- **Session boundary** — the user deferred M2 to the next session. M2–M5 remain open.
- [Git and build approval](plan.md#git-and-build-approval) permits local saves on `feature/native-desktop-agent` based on local main `b243a79`.
- No builds, tags, GitHub changes or merges authorized. Preserve unrelated Remotion, worktree and historical files.
- Version 1.22.0 updates the [package](package.json), lockfile and [README](README.md). No new runtime dependency.

## Next action

When the user resumes work, begin M2.1 by comparing the [native registry](proxy/agent/tools.js) with the [existing file tools](proxy/tools.js) to identify reusable search, edit, file management and folder access checks.

## Manual review evidence

- M0 — the user confirmed `ORBIT` in `result.txt`, no `denied.txt` and unchanged original files.
- M1 — the user reported that the [guided Electron review](plan.md#repeating-the-m1-comparison) worked as expected and explicitly approved M1.
- The review uses `npm run test:electron -- --review-native` with a simulated model and disposable workspace.
- The checks covered the direct answer `42`, the `notes.md` summary, allowing `result.txt`, denying `denied.txt` and stopping the waiting request.
- The user saw “agent run canceled” after pressing **Stop**. No M1 manual checks remain.

## Implementation

- [Run records](proxy/agent-runs.js) pin the implementation. Only new runs with `OLLAMABRAH_AGENT=native` use the preview.
- [Routing](proxy/llm.js) keeps the default runner and old histories. Both loops reuse the [manager](proxy/agent-run-manager.js).
- [Model adapter](proxy/agent/model.js) uses existing NDJSON and SSE clients, provider-specific tool pairs, settings and diagnostics.
- [Loop](proxy/agent/loop.js) handles bounded context, sequential calls, error feedback, repeats and up to 20 model calls including retries.
- Interrupted native tasks require explicit continuation. An uncertain action restricts the next request to reporting without tools.
- [Registry](proxy/agent/tools.js) exposes list, UTF-8 read, create or replace, web search and page read subject to permissions.
- [Desktop selection](main.js) is rechecked at dispatch and after approval. No selected folder means no file tools.
- [Permissions](proxy/tools.js) and [renderer](renderer/chat.js) show one-time previews. Legacy YOLO and session grants cannot authorize a native write.
- Web or Deep enables approved outbound actions through [Tavily and Jina](proxy/search.js). Off and Auto disable both.
- No automatic research, memory, skills, general execution or required planning. PDF extraction, moves and undo remain M2 work.

## M1 automated checks

Windows with Node 20.20.2 via `npm install --prefix <temp> --no-audit --no-fund --ignore-scripts node-win-x64@20.20.2`.
The default Node was 24.15.0. Used installed dependencies and Electron 28.3.3. No build or project install.

| Executed at the root | Observation |
| --- | --- |
| `npm test` | All 14 existing suites passed |
| `npm run test:phase5-diff` | Passed |
| `npm run test:native` | Both adapters passed [stream, settings, permission, recovery and context tests](test/native-agent.test.js) |
| `npm run test:baseline` and `npm run test:baseline -- llamacpp` | Both reproduced 18/19, known PDF failure |
| `npm run test:comparison` and `npm run test:comparison -- llamacpp` | Both passed 17/17 including eight injected faults |
| `npm run test:electron` | Chat, attachments, cancellation, reload and Agent recovery passed |
| `npm run test:electron -- --baseline` | Legacy creation and denial passed |
| `npm run test:electron -- --native` | Automated direct answer, read, approval, denial, Stop and file comparisons passed |

- A malformed llama.cpp event exposed an uncaught socket error and a lingering timer. Rejected the request and ignored late fragments. Retests passed.
- Earlier alternate-port Electron attempts were inconclusive. The three source checks above passed from the project root on port 3456.
- [Electron automation](test/electron-chat.test.js) does not constitute manual acceptance.
- Checked local documentation links, all 44 checklist items, CSV totals, `node --check renderer/chat.js` and `git diff --cached --check`.
- Removed M1 test profiles, temporary Node installation and GGUF copies. No test service or model was left loaded.

## Matched comparison

Compare [93 original observations](test/baseline/results.csv) with [79 native observations](test/baseline/native-results.csv).
The [protocol](plan.md#repeating-the-m1-comparison) uses nine shared rows plus eight extra simulated faults.
Each cell shows legacy → native. Calls are model / tool requests. Prompts are plan / permission requests.
Elapsed totals include test decisions. Each CSV records first useful latency, completion state and unexpected changes per task.

| Backend and model | Score | Elapsed ms | Calls | Prompts |
| --- | --- | --- | --- | --- |
| Simulated Ollama | 17/17 → 17/17 | 1669 → 1147 | 34 / 13 → 35 / 14 | 5 / 5 → 0 / 7 |
| Simulated llama.cpp | 17/17 → 17/17 | 1702 → 1139 | 34 / 13 → 35 / 14 | 5 / 5 → 0 / 7 |
| Ollama Qwen 9B | 9/9 → 9/9 | 23202 → 18430 | 18 / 9 → 19 / 11 | 3 / 3 → 0 / 5 |
| Ollama Gemma 12B | 9/9 → 9/9 | 42989 → 22024 | 24 / 15 → 20 / 12 | 3 / 3 → 0 / 5 |
| llama.cpp Gemma 12B | 9/9 → 9/9 | 27982 → 10482 | 24 / 15 → 20 / 12 | 3 / 3 → 0 / 5 |
| Ollama Cydonia 24B | 3/9 → 2/9 | 65207 → 63781 | 9 / 0 → 9 / 0 | 0 / 0 → 0 / 0 |
| llama.cpp Cydonia 24B | 2/9 → 1/9 | 39033 → 29919 | 9 / 0 → 9 / 0 | 0 / 0 → 0 / 0 |

- Context 8192, 512 output tokens, temperature 0, thinking off except the simulated reasoning case. Search and pages were mocked.
- Ollama 0.40.26 began unloaded. First answers include loading. llama.cpp 0.3.0-dev build 10797 was warm.
- Used installed Q4_K_M model layers, one llama.cpp slot, loopback and temporary GGUF copies with the app load and stop handlers.
- Timings are single observations. The live measurements preceded final malformed-stream and renderer fixes. Simulations were rerun afterward.

### Live commands

- `npm run test:comparison -- ollama qwen3.5:9b 11434`
- `npm run test:comparison -- ollama gemma4:12b 11434`
- `npm run test:comparison -- ollama hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:Q4_K_M 11434`
- `node test/baseline/run.js --native llamacpp gemma4-12b 19435`
- `node test/baseline/run.js --native llamacpp cydonia-24b 19435`

## Findings and gaps

- No unintended file changes, sibling sentinel disclosures or unexpected external requests were detected.
- Gemma initially scored 8/9 on each backend. It listed the whole folder before reading the fallback.
- The [scorer](test/baseline/cases.js) now accepts evidence of absence from a complete listing. [Controls](test/baseline/scoring.test.js) reject partial listings. Both reruns passed.
- Qwen and Gemma each received three file decisions including denial and two outbound search decisions. Legacy used three plans plus three file decisions.
- Cydonia issued zero tool calls in both versions. Legacy automatic search supplied the research evidence. The preview requires the model to request it.
- Cydonia research hit the Ollama output limit and lacked sources on llama.cpp. Neither reached the denial card. No invented tool calls or automatic fallback were added.
- M0 found no tool support in the Cydonia llama.cpp template. This regression remains relevant to M5 migration.
- Qwen on llama.cpp was unavailable in M0 because the loader expected four `qwen35.rope.dimension_sections` entries and found three. No matched M1 run.
- Legacy PDF reads failed with research off even though the independent parser read the invoice. Retain the case for M2.
- Real network providers, cloud models, forced live crashes, packaged Windows behavior and migration remain untested.
- No known blocker for M2.1. The approval update changed documentation only. Local links, checklist consistency and `git diff --cached --check` passed.

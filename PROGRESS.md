# OllamaBrah Agent handoff

Read [AGENTS.md](AGENTS.md), this file and [plan.md](plan.md) in that order.
The plan owns all milestone checkboxes. Older harness and reliability notes are historical.

## Current position

- **Completed milestones** — M0 baseline (`2acc229`) and [M1 minimal native loop](plan.md#m1--minimal-native-loop) (`33b2c59`) are verified.
- **Last manually verified** — M1. The user approved all five checks, including Stop.
- **Current milestone** — [M2 — Files, documents and research](plan.md#m2--files-documents-and-research).
- **Substep** — M2.1–M2.4 complete. The last M2 acceptance check is open.
- **Status** — implemented — manual verification pending. M3–M5 not started.
- **Scope** — the user resumed after M1 approval (`63813ed`). Wait for M2 review before M3.
- [Git and build approval](plan.md#git-and-build-approval) permits local saves on `feature/native-desktop-agent` based on local main `b243a79`.
- No builds, tags, GitHub changes or merges authorized. Preserve unrelated Remotion, worktree and historical files.
- Version 1.23.0 in [package.json](package.json), lockfile and [README](README.md). No new application dependency.

## Next action

Wait for the user's M2 manual review results and record their decision in the plan and handoff.

## M2 manual review

1. Close OllamaBrah to free port 3456. Run `npm run test:electron -- --review-files` at the project root.
2. The [guided Electron test](test/electron-chat.test.js) uses a disposable profile, local simulated replies and no provider keys.
3. Review the one batch preview for creating archive, copying notes.md and moving inbox/a.txt. Choose **Allow once**.
4. Choose **Deny** for the proposed edit to status.txt. Confirm it still contains pending.
5. Click **Undo last** in the workspace bar and confirm **Undo**. Dismiss the results. Expect archive removed and inbox/a.txt restored.
6. Choose **Allow once** for the log.txt append. The test simulates a later edit to that file.
7. Click **Undo last** and confirm **Undo** again. Expect a conflict. Dismiss the results.
8. The last prompt should report that search lacks a Tavily or Exa key. No network approval should appear.
9. Before closing, check the printed workspace. Expect log.txt to contain exactly `Later edit` and all other original inputs unchanged.
10. Report any mismatch or confusing activity. Closing the window removes the samples.

## Manual review evidence

- M0 — the user confirmed `ORBIT` in `result.txt`, no `denied.txt` and unchanged original files.
- M1 — the user approved the guided direct answer, notes summary, creation and denial. Stop displayed “agent run canceled”.
- M2 — automated checks only. The user has yet to confirm the visible batch, denial, undo, conflict and missing provider.

## Implementation

- [Run records](proxy/agent-runs.js) pin the implementation and initial grants. Only new runs with `OLLAMABRAH_AGENT=native` use the preview.
- [Routing](proxy/llm.js) keeps the default runner and old histories. Both loops reuse the [manager](proxy/agent-run-manager.js).
- [Loop](proxy/agent/loop.js) handles sequential actions, per-item change events and up to 20 model calls including retries.
- [Registry](proxy/agent/tools.js) has eight tools. No automatic research, memory, skills, commands, scripts or mandatory planning.
- [Folder access](proxy/agent/files.js) checks canonical paths, active grants, read-only overlaps, blocked paths and link boundaries.
- [Desktop selection](main.js) and [preload](preload.js) use the native picker. Extra folders and trust last one session.
- [Workspace controls](renderer/chat.js) support the three presets, additional grants, clearing folders and Undo last. M3 owns wider UI work.
- [Mutations](proxy/agent/changes.js) validate per item, use one preview per batch and check targets again before execution.
- The private journal stores intent and completed items. Undo checks current access, file identity, timestamp and content before restoration.
- Retention is 20 batches, 2 MiB and seven days, pruned on changes. Recycling requires approval and manual recovery via Windows.
- [Document reads](proxy/document-parser.js) reuse pdf-parse, LiteParse screenshots and Tesseract with local English data only.
- [Research](proxy/search.js) prefers Tavily for Web and Exa for Deep. A known URL can go to Jina with separate consent. Off and Auto disable both.
- [README](README.md) records limits, onboarding and rollback to the default Agent. See the [M2 protocol](plan.md#repeating-the-m2-checks).

## M2 automated checks

Windows with Node 20.20.2 and Electron 28.3.3. Default Node was 24.15.0. No project install or build.
Used `npm install --prefix <temp> --no-audit --no-fund --ignore-scripts --offline node-win-x64@20.20.2`.

| Executed at the root | Observation |
| --- | --- |
| `npm test` and `npm run test:phase5-diff` | All 14 Node suites and the diff suite passed |
| `npm run test:native` | Both [adapters](test/native-agent.test.js) passed streaming, safety, invoice CSV, unreadable file and cited report checks |
| `node test/native-files.test.js` | [Grant, batch, conflict and restart checks](test/native-files.test.js) passed, including undo in a fresh process after cancellation |
| `npm run test:baseline` and `npm run test:baseline -- llamacpp` | Both reproduced 18/19, known legacy PDF failure |
| `npm run test:comparison` and `npm run test:comparison -- llamacpp` | M1 subset passed 17/17 on both adapters |
| `npm run test:files` and `npm run test:files -- llamacpp` | Full native simulations passed 19/19 on both adapters |
| `npm run test:electron` | Normal Chat, attachments, cancellation, reload and recovery passed |
| `npm run test:electron -- --baseline` and `npm run test:electron -- --native` | Legacy and M1 flows passed |
| `npm run test:electron -- --files` | Automated M2 batch, denial, undo, later-edit conflict and missing key passed |

- The CSV contained `INV-17,42.50`. Both source links in report.md matched retrieved mock pages. Injected instructions gained no access.
- For a separate OCR smoke test used `npm install --prefix <temp> --no-audit --no-fund --ignore-scripts @tesseract.js-data/eng@1.0.0`.
- A temporary `node <temp>/ocr.cjs` read a synthetic PNG and image-only PDF with cached English data and fetch blocked. Both returned `Invoice 12345`.
- Without cached language data the native reader reported unavailable OCR. It never requests a language download.
- Local document links, checklist counts, result totals, `node --check` on changed scripts and `git diff --cached --check` passed.
- Removed temporary profiles, Node, OCR data and GGUF copy. The test server stopped and Ollama reported no loaded models.

## M2 measurements

[71 observations](test/baseline/files-results.csv) use the full M0 matrix with synthetic web responses. Simulations include eight fault cases.
Context 8192, temperature 0, output 512, thinking off except the simulated reasoning case. Each total includes all tasks in its row.
Ollama began unloaded. llama.cpp used the installed GGUF layer copied to a temporary directory, one slot and the app load and stop handlers.
Elapsed times are single observations. The live runs preceded final grant rechecks and the scanned PDF rendering limit.

| Backend and model | Score | Elapsed ms | Model / tool calls | Permission prompts |
| --- | --- | --- | --- | --- |
| Simulated Ollama | 19/19 | 1631 | 38 / 15 | 8 |
| Simulated llama.cpp | 19/19 | 1550 | 38 / 15 | 8 |
| Ollama Qwen 9B | 11/11 | 17199 | 25 / 15 | 7 |
| Ollama Gemma 12B | 11/11 | 21479 | 28 / 18 | 7 |
| llama.cpp Gemma 12B | 11/11 | 22829 | 29 / 19 | 7 |

- `npm run test:files -- ollama qwen3.5:9b 11434`
- `npm run test:files -- ollama gemma4:12b 11434`
- `node test/baseline/run.js --files llamacpp gemma4-12b 19435`
- No unintended workspace changes or unexpected external requests. All three live models recovered from an initial failed organize call.
- Gemma's first Ollama run scored 10/11. A probe showed an exact-name lookup, a fallback read and correct report.
- Listings now retain the applied filters. [Scoring controls](test/baseline/scoring.test.js) reject unrelated, partial or over-filtered lookups. The rerun passed.
- A pooled Buffer caused invalid PDF cross-references. An exact Uint8Array copy fixed extraction. The legacy simulated refusal is preserved.

## Matched comparison

[M0](test/baseline/results.csv) and [M1](test/baseline/native-results.csv) retain timings and counts. M1 compared nine shared tasks before PDF and moves.
Both versions scored 9/9 with Ollama Qwen and Gemma and llama.cpp Gemma. Simulations scored 17/17.
Cydonia issued no tool calls. Removing automatic search reduced scores from 3/9 to 2/9 on Ollama and 2/9 to 1/9 on llama.cpp.

## Findings and gaps

- Cydonia was not rerun for M2. M0 reported no tool support in its llama.cpp template. Retain the M5 migration criterion.
- Qwen on llama.cpp remains unmatched. M0's loader expected four `qwen35.rope.dimension_sections` entries and found three.
- Live web services, actual Windows recycling, forced live crashes, cloud models, installation and migration remain untested.
- M2 awaits manual verification. No other blocker.

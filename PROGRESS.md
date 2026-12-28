# OllamaBrah Agent handoff

Read [AGENTS.md](AGENTS.md), this file and [plan.md](plan.md) in that order.
The plan owns all milestone checkboxes. Older harness and reliability notes are historical.

## Current position

- **Completed milestones** — M0 baseline (`2acc229`) and [M1 minimal native loop](plan.md#m1--minimal-native-loop) (`33b2c59`) are verified.
- **Last manually verified** — [M2 — Files, documents and research](plan.md#m2--files-documents-and-research) (`cbf23ac`, approval `5993cda`).
- **Current milestone** — [M3 — Conversation experience](plan.md#m3--conversation-experience) (`6b164f7` plus M3.4 disconnect fix). Implemented — manual verification pending.
- **Delivery A** — ready for the guided Electron check. **Delivery B** — not started. Wait for explicit M3 review before M4.
- **Scope** — the user authorized M3 after approving M2. M4 and M5 remain open.
- [Git and build approval](plan.md#git-and-build-approval) permits local saves on `feature/native-desktop-agent` based on local main `b243a79`.
- No builds, tags, GitHub changes or merges authorized. Preserve unrelated Remotion, worktree and historical files.
- Version 1.24.0 in [package.json](package.json), lockfile and [README](README.md). No new application dependency.

## Next action

Obtain the user's result from `npm run test:electron -- --review-files` for the post-fix conflict check before the [M3 review](#m3-manual-review).

## M3 manual review

Close OllamaBrah first. Use the root command above with port 3456 free. Follow terminal prompts in the temporary profile.

1. Choose Allow once for the single report preview. After reload, check one collapsed summary and one `report.txt`.
2. Click Open and Show in folder. Confirm `Orion | Ada | 14 May | pending`. Keep the report, then click the next-check button.
3. Deny the edit. Expect a missing-file reply, then press Stop for the waiting task. Check `stage=pending` in status.txt.
4. After automatic reload, choose Continue on the interrupted task. Check Earlier chat shows Original answer.
5. Under Agent Runs select “Read notes.md and status…” and check the original chat with one report. Close to remove samples.

This is a guided simulation with real desktop file buttons. No M3 user confirmation yet.

## M2 manual review

The user approved the guided Electron flow (`npm run test:electron -- --review-files`) and specifically confirmed undo and conflict detection.
During M3 the user repeated this check. The append succeeded once, then the simulated Ollama follow-up failed with `fetch failed` before conflict testing.
Closing idle connections during the follow-up reproduced the exact assertion with ECONNRESET. The original log lacks the socket code.
The [Ollama client](proxy/llm.js) identifies local disconnects before headers. The loop retains results and counts one reconnect against its budget.
Post-fix forced disconnect and delayed approval Electron runs passed. One append, one approval, and Undo preserved `Later edit`. User retest pending.

## Manual review evidence

- M0 — the user confirmed `ORBIT` in `result.txt`, no `denied.txt` and unchanged original files.
- M1 — the user approved the guided direct answer, notes summary, creation and denial. Stop displayed “agent run canceled”.
- M2 — the mixed batch, denial, successful undo, later-edit conflict and missing provider worked as expected.

## Implementation

- [Run records](proxy/agent-runs.js) pin the implementation and initial grants. Only new runs with `OLLAMABRAH_AGENT=native` use the preview.
- [Routing](proxy/llm.js) keeps the default runner and old histories. Both loops reuse the [manager](proxy/agent-run-manager.js).
- [Loop](proxy/agent/loop.js) handles sequential actions, per-item change events and up to 20 model calls including retries.
- [Registry](proxy/agent/tools.js) has eight tools. No automatic research, memory, skills, commands, scripts or mandatory planning.
- [Folder access](proxy/agent/files.js) checks canonical paths, active grants, read-only overlaps, blocked paths and link boundaries.
- [Desktop selection](main.js) and [preload](preload.js) use the native picker. Extra folders and trust last one session.
- [Workspace controls](renderer/chat.js) support the three presets, additional grants, clearing folders and Undo last. The default Agent retains its separate controls.
- [Mutations](proxy/agent/changes.js) validate per item, use one preview per batch and check targets again before execution.
- The private journal stores intent and completed items. Undo checks current access, file identity, timestamp and content before restoration.
- Retention is 20 batches, 2 MiB and seven days, pruned on changes. Recycling requires approval and manual recovery via Windows.
- [Document reads](proxy/document-parser.js) reuse pdf-parse, LiteParse screenshots and Tesseract with local English data only.
- [Research](proxy/search.js) prefers Tavily for Web and Exa for Deep. A known URL can go to Jina with separate consent. Off and Auto disable both.
- [README](README.md) records limits, onboarding and rollback to the default Agent. See the [M2 protocol](plan.md#repeating-the-m2-checks).

- [Activity](renderer/agent/activity.js) and [styles](renderer/agent/activity.css) show a single pending preview, optional timings and file actions.
- The [shared reader](renderer/chat-stream.js) handles native events. Reconnect uses the saved pointer and original conversation.
- Each turn retains the run ID, compact steps and output references. Follow-ups include output paths only under matching grants.
- Open and Show resolve recorded events in Electron and recheck grants. Only allowlisted document and image types support Open.
- Undo checks the latest journal ID. A stale selection cannot undo another change. Interrupted tasks wait for Continue.

## M3 automated checks

Windows with Node 20.20.2 and Electron 28.3.3. Default Node was 24.15.0. No project install or build.
Used `npm install --prefix <temp> --no-audit --no-fund --ignore-scripts --offline node-win-x64@20.20.2`.

| Executed at the root | Observation |
| --- | --- |
| `npm test` and `npm run test:phase5-diff` | All 14 Node suites and the diff suite passed |
| `npm run test:native` | Both [adapters](test/native-agent.test.js) passed streaming, safety, invoice CSV, unreadable file and cited report checks |
| `node test/native-files.test.js` via `test:files` | [Grant, batch, conflict and restart checks](test/native-files.test.js) passed, including undo in a fresh process after cancellation |
| `npm run test:baseline` and `npm run test:baseline -- llamacpp` | Both reproduced 18/19, known legacy PDF failure |
| `npm run test:comparison` and `npm run test:comparison -- llamacpp` | M1 subset passed 17/17 on both adapters |
| `npm run test:files` and `npm run test:files -- llamacpp` | Full native simulations passed 19/19 on both adapters |
| `npm run test:electron` | Normal Chat, attachments, cancellation, reload and recovery passed |
| `npm run test:electron -- --baseline` and `npm run test:electron -- --native` | Legacy and M1 flows passed |
| `npm run test:electron -- --files` | Automated M2 batch, denial, undo, later-edit conflict and missing key passed |
| `npm run test:electron -- --conversation` | [New M3 checks](test/electron-chat.test.js) passed with simulated Ollama `qwen3:qa` |

- After the disconnect fix, reran `npm test`, `test:native`, both `test:files` simulations and all five Electron commands above. All passed.
- The new native test drops a connection after an approved append. Verified identical retry payload, no repeated action, budget, retry limit and cloud exclusion.
- Reload during approval kept its ID. Reload after the write retained one answer and output, one permission decision and one change.
- Verified report bytes and unchanged inputs. Denial, failed read, Stop, explicit recovery and switching from an old chat passed.
- Shell calls were intercepted. Invalid IDs, missing events, script opening, revoked grants and stale Undo were rejected.
- Model switching worked. Simulated microphone denial exposed a stuck loading label. Fixed the reset and confirmed it on rerun.
- Real file associations, Explorer and visual approval remain user checks. No microphone recording or real audio playback.
- Inspected synthetic Electron captures for approval and result layout. No live model reruns for M3. See earlier measurements below.
- Local links, checklist counts, version agreement, `node --check` on changed scripts and `git diff --cached --check` passed.

## M2 measurements

[71 observations](test/baseline/files-results.csv) use the full M0 matrix with synthetic web responses. Simulations include eight fault cases.
Context 8192, temperature 0, output 512, thinking off except the simulated reasoning case. Each total includes all tasks in its row.
The M2 runs predate final grant rechecks and the scanned PDF rendering limit. See [the M2 protocol](plan.md#repeating-the-m2-checks).
Both simulations scored 19/19. Three real local runs scored 11/11 with no unintended workspace changes or external requests.

- `npm run test:files -- ollama qwen3.5:9b 11434`
- `npm run test:files -- ollama gemma4:12b 11434`
- `node test/baseline/run.js --files llamacpp gemma4-12b 19435`

## Matched comparison

[M0](test/baseline/results.csv) and [M1](test/baseline/native-results.csv) retain timings and counts. M1 compared nine shared tasks before PDF and moves.
Both versions scored 9/9 with Ollama Qwen and Gemma and llama.cpp Gemma. Simulations scored 17/17.
Cydonia issued no tool calls. Removing automatic search reduced scores from 3/9 to 2/9 on Ollama and 2/9 to 1/9 on llama.cpp.

## Findings and gaps

- Cydonia was not rerun for M2. M0 reported no tool support in its llama.cpp template. Retain the M5 migration criterion.
- Qwen on llama.cpp remains unmatched. M0's loader expected four `qwen35.rope.dimension_sections` entries and found three.
- Live web services, actual Windows recycling, forced live crashes, cloud models, installation and migration remain untested.
- No technical blocker. M3 manual review is outstanding.

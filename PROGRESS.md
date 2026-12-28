# OllamaBrah Agent handoff

Read [AGENTS.md](AGENTS.md), this file and [plan.md](plan.md) in that order.
The plan owns all milestone checkboxes. Older harness and reliability notes are historical.

## Current position

- **Completed milestones** — M0 baseline (`2acc229`), M1 loop (`33b2c59`), M2 file tools (`cbf23ac`), M3 conversation experience (`6b164f7` and `b3b149b`) and M4 desktop tools (`defd6a1`).
- **Last manually verified** — [M4](plan.md#m4--general-pc-assistant). Deliveries A and B approved.
- **Current milestone** — [M5 — Verification and migration](plan.md#m5--verification-and-migration). M5 in progress. M5.1, M5.2, M5.3a and M5.4a implemented — manual verification pending. M5.3b awaits validation.
- [Git and build approval](plan.md#git-and-build-approval) permits local saves on `feature/native-desktop-agent` based on local main `b243a79`.
- No builds, tags, GitHub changes or merges authorized. Preserve unrelated Remotion, worktree and historical files.
- Version 1.26.0 in [package.json](package.json), lockfile and [README](README.md). No new application dependency.

## Next action

With OllamaBrah closed, have the user rerun `npm run test:migration -- --review`. Keep the terminal open. Choose **Allow once** for result.txt, then use the blue buttons **Next**, **Next**, **Finish review** in the three windows.

## M5 migration

- [Test harness](test/migration.test.js) launches four real source Electron processes using simulated Ollama `qwen3:qa` and a fresh workspace.
- The first process seeds an older profile with SQLite history, settings, a previous Chat and Agent task, and a simulated interrupted append. Later processes operate on a copy.
- `npm run test:migration` passed native → legacy → native. The original profile stayed byte-identical. Only `result.txt` was added. One change and one answer persisted.
- [Startup](proxy/llm.js) no longer honors `AGENT_AUTO_RESUME_INTERRUPTED_RUNS=1`. An interrupted append stayed idle and `log.txt` remained `start!`. Only explicit continuation requested inference.
- [Event replay](proxy/agent-run-manager.js) marked expired plan and permission requests resolved. Legacy continuation used legacy tools without stale session or YOLO grants.
- First review required restoring a hidden candidate window. Verified ORBIT and start! in that run. The [Electron harness](test/electron-chat.test.js) now checks visibility before asking for input (`2a0861f`).
- The user confirmed using Undo or Undo last after candidate PASS because the instructions were unclear. Removing the required output stopped the test before rollback. Manual rollback and return remain pending.
- The [migration harness](test/migration.test.js) now displays a test-only step and blue button after each successful phase. These buttons use the app's title-bar Close handler. Each phase checks both files, then the parent compares the workspace and original profile after every close.
- Node 24.15.0 ran `node --check test/migration.test.js`, `node --check test/electron-chat.test.js`, `npm run test:migration` and `npm run test:electron -- --files` successfully. Automated Electron checked button positions and activated each new control. Both restarts, final byte checks and separate Undo, denial and conflict tests passed. No production app or version change.
- Check “Written once.”, “rollback agent reply” and “return agent reply” with history intact. The test verifies both files automatically. Optional inspection must happen before Finish review removes the disposable data.
- Expect `PASS original profile byte-identical, only the approved output added`. This tests switching implementations in source, not downgrading an installed app.

## M4 manual review

The user approved `npm run test:desktop-ui -- --review` with simulated Ollama and real PowerShell. Stop and restart recovery worked. They confirmed `once.txt` contained FIRST and SECOND and no `denied.txt` was created.

- [M4 implementation](plan.md#m4--general-pc-assistant) keeps PC capabilities session-only. Arbitrary code has Windows user access. No sandbox or undo.
- M4 local Ollama clip demo used ffprobe and disposable inputs. Gemma 4 12B reported both durations correctly. Denied Qwen 3.5 9B's proposed write in a read-only script. Inputs stayed intact.

## Previous manual reviews

- M0 — user confirmed ORBIT, no denied file and unchanged inputs. M1 — direct answer, summary, creation, denial and Stop confirmed.
- M2 — user confirmed batch operations, denial, undo and later-edit conflict. A later transient disconnect was reproduced and fixed in `b3b149b`. User retest preserved Later edit.
- M3 — user approved `npm run test:electron -- --review-conversation`. File actions, denial, Stop, recovery and Earlier chat passed.
- User confirmed one report containing `Orion | Ada | 14 May | pending` and one answer. The bottom “Read notes.md a…” entry owned the report. Approval saved in `d1e96e1`.

## Implementation

- [Run records](proxy/agent-runs.js) pin the implementation and initial grants. Only new runs with `OLLAMABRAH_AGENT=native` use the preview.
- [Routing](proxy/llm.js) keeps the default runner and old histories. Both loops reuse the [manager](proxy/agent-run-manager.js).
- [Loop](proxy/agent/loop.js) handles sequential actions, per-item change events and up to 20 model calls including retries.
- [Registry](proxy/agent/tools.js) retains eight file and web tools. Desktop capabilities are optional. No automatic research, memory, skills or mandatory planning.
- [Folder access](proxy/agent/files.js) checks canonical paths, active grants, read-only overlaps, blocked paths and link boundaries.
- [Workspace controls](renderer/chat.js) and [preload](preload.js) use native pickers, session grants and three file presets.
- [Mutations](proxy/agent/changes.js) recheck reviewed targets. Undo checks the latest journal, permissions and conflicts. Keep 20 batches, 2 MiB and seven days.
- [Document reads](proxy/document-parser.js) reuse pdf-parse, LiteParse screenshots and Tesseract with local English data only.
- [Research](proxy/search.js) prefers Tavily for Web and Exa for Deep. A known URL can go to Jina with consent. Off and Auto disable these tools.
- [Activity](renderer/agent/activity.js) displays previews and output actions. [Events](renderer/chat-stream.js) reconnect to the saved run in its original conversation.

## M5 regression checks

Windows with Node 20.20.2 and Electron 28.3.3. Default Node was 24.15.0. No project install or build.
Used `npm install --prefix <temp> --no-audit --no-fund --ignore-scripts --offline node-win-x64@20.20.2`.

| Executed at the root | Observation |
| --- | --- |
| `npm test` and `npm run test:phase5-diff` | All 14 Node suites and the diff suite passed |
| `npm run test:native` | Both simulated [adapters](test/native-agent.test.js) passed streaming, safety, document and research tests, missing utility and approved PowerShell fallback |
| `node test/native-files.test.js` via `test:files` | [Grant, batch, conflict and restart checks](test/native-files.test.js) passed, including undo in a fresh process after cancellation |
| `npm run test:baseline` and `npm run test:baseline -- llamacpp` | Both reproduced 18/19, known legacy PDF failure |
| `npm run test:comparison` and `npm run test:comparison -- llamacpp` | M1 subset passed 17/17 on both adapters |
| `npm run test:files` and `npm run test:files -- llamacpp` | Full native simulations passed 19/19 on both adapters |
| `npm run test:electron` | Normal Chat, attachments, cancellation, reload and recovery passed |
| `npm run test:electron -- --baseline` and `npm run test:electron -- --native` | Legacy and M1 flows passed |
| `npm run test:electron -- --files` | Automated M2 batch, denial, undo, later-edit conflict and missing key passed |
| `npm run test:electron -- --conversation` | [M3 checks](test/electron-chat.test.js) passed with simulated Ollama `qwen3:qa` |
| `npm run test:desktop` and `npm run test:desktop-ui` | Windows process and child cleanup, 1 s and 2 s clips, approvals, Stop and restart passed |
| `npm run test:migration` | [M5 source comparison](plan.md#m5-migration-review) passed |

- Above Electron tests used simulated models. Simulations ran without execution except for the explicit PC scenarios.
- Local links, checklist counts, version agreement, `node --check` on changed scripts and `git diff --cached --check` passed.

## Matched comparison

- M4 approval saved as `13f530e`. [M5 results](test/baseline/migration-results.csv) and [totals](plan.md#m5-matched-comparison) use the M0 matrix. Historical [M2 data](test/baseline/files-results.csv) remains separate.
- Used Node 20.20.2 via the same offline temporary install as M4. Both `npm run test:baseline` and `npm run test:files` repeated with and without `-- llamacpp`. Simulations 18/19 legacy (PDF) and 19/19 native.
- `npm run test:files -- ollama qwen3.5:9b 11434` and `npm run test:files -- ollama gemma4:12b 11434` both passed 11/11.
- `npm run test:files -- ollama hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:Q4_K_M 11434` passed 2/11.
- Local llama-server 10797 with Ollama GGUF blobs, `--host 127.0.0.1 --port 19435 --ctx-size 8192 --parallel 1 --jinja --no-webui` and matching aliases.
- `node test/baseline/run.js --files llamacpp gemma4-12b 19435` passed 11/11. Repeated with `cydonia-24b` for 1/11.
- Measured a 4K context failure with all 17 tools. Adjusted [context fitting](proxy/agent/loop.js). `npm run test:native` passed including escaped results.

## Additional Cydonia checks

- [JSON adapter](proxy/agent/structured.js) uses the provider schema only when explicitly selected for a new native task. The [model adapter](proxy/agent/model.js) buffers until complete. One action or answer uses the existing loop.
- `npm run test:native` covered denial, format pinning, malformed and incomplete responses, inactive ordinary examples and diagnostics on both adapters.
- Set `$env:OLLAMABRAH_AGENT_FORMAT='json'` for these local processes only. Ran `node test/baseline/run.js --files llamacpp cydonia-24b 19435` and `node test/baseline/run.js --files ollama hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:Q4_K_M 11434`.
- [Supplemental observations](test/baseline/structured-results.csv) include the initial 10/11 Ollama batch failure and the stopped llama.cpp run (4/5). An approved fixture edit joined two lines in `status.txt`. Reproduced by tracing the actual file bytes.
- Revised general instructions on inspection, exact edits and recovery. Both backends passed 11/11 twice without mismatches. [Counts and timings](plan.md#m5-optional-structured-responses) stay separate from ordinary tool calls.
- Tests used 8192 context, temperature 0, output 512, thinking off and fixture search results. The temporary llama.cpp server stopped and the Ollama test model was unloaded.

## Findings and gaps

- Cydonia lost one research case per backend without automatic search. No actual calls despite Ollama advertising tools. llama.cpp /props reported no tool support.
- Qwen llama.cpp unavailable. Loader expected four rope dimension sections and found three. No download or model change.
- Keep legacy as the default pending review. Ordinary Cydonia remains below M0 on both backends. No inferred calls from prose, automatic research or model-specific routing.
- M5.3b remains open. Preserve old records, rollback and Chat helpers through validation. Rerun tests and refresh user docs after switchover.
- Manual Windows checks remain for clean install, offline files, both real backends, optional web, missing runtimes, interruption and shutdown. M5.4b packaging awaits explicit build approval after implementation. No release requested.

# OllamaBrah Agent handoff

Read [AGENTS.md](AGENTS.md), this file and [plan.md](plan.md) in that order.
The plan owns all milestone checkboxes. Older harness and reliability notes are historical.

## Current position

- **Completed milestones** — M0 baseline (`2acc229`), M1 loop (`33b2c59`), M2 file tools (`cbf23ac`) and M3 conversation experience (`6b164f7` and `b3b149b`).
- **Last manually verified** — [M3](plan.md#m3--conversation-experience). Delivery A approved.
- **Current milestone** — [M4 — General PC assistant](plan.md#m4--general-pc-assistant). M4.1–M4.4 implemented — manual verification pending. M5 not started.
- [Git and build approval](plan.md#git-and-build-approval) permits local saves on `feature/native-desktop-agent` based on local main `b243a79`.
- No builds, tags, GitHub changes or merges authorized. Preserve unrelated Remotion, worktree and historical files.
- Version 1.25.0 in [package.json](package.json), lockfile and [README](README.md). No new application dependency.

## Next action

Wait for the user's result from `npm run test:desktop-ui -- --review` before marking M4 verified or starting M5.

## M4 manual review pending

Close OllamaBrah, run the command above from the project root and follow the terminal prompts.
The test uses simulated Ollama `qwen3:qa`, a disposable workspace and real Windows PowerShell.
1. In PC tools enable only **Allow command and script requests**, then Done.
2. Check the preview and allow FIRST once. Deny the command for `denied.txt`.
3. Allow the child-process script. Wait for the terminal to report both processes running, then press Stop.
4. Allow SECOND. The test deliberately exits mid-script and restarts Electron. Choose Continue once.
5. Check the terminal reports cleanup and no duplicate execution. Before closing, check `once.txt` contains only FIRST and SECOND on separate lines, with no `denied.txt`.
6. Close the window to remove the test profile. Report the observations or the failing step. Each approval expires after five minutes.

## M4 implementation and evidence

- [PC tools](proxy/agent/desktop.js) add system details, process names and IDs, supported app and item opening and opt-in clipboard text.
- The [main process](main.js) owns three session switches. Only the native chat window can return a matching one-time PC decision.
- [Execution](proxy/agent/execution.js) checks live grants, working directory and executable before dispatch and again when the supervisor is ready.
- [Windows job](proxy/agent/job.ps1) owns the process tree. Temporary scripts are compared, locked and deleted. Startup cleans orphaned scripts.
- Commands need a writable grant and approval even under Trusted. Denial blocks further arbitrary execution for that run.
- Code runs as the Windows user and can use the network or leave the selected folders. No sandbox or undo. Packaged JavaScript stays off.
- Declared and recognizable installs require another decision. Hidden installer behavior cannot be reliably detected in arbitrary code.
- `npm run test:desktop` passed PowerShell, pwsh and Python. Verified unavailable runtime, invalid and oversized output, exit 7, altered inputs, revocation and denial.
- Stop, shutdown, timeout and parent exit stopped both observed PIDs. Verified selective startup cleanup and two generated video durations (1 s and 2 s).
- `npm run test:desktop-ui` passed the [two-process Electron flow](test/desktop-electron.js). Real restart preserved a single FIRST and SECOND, reset capabilities and offered tool-free Continue.
- Intercepted app launches, clipboard and extra installation confirmation. Rejected changed previews and HTTP approvals. Inspected synthetic UI captures.
- Fixed two test issues before rerunning. The child fixture had an escaped path error and the initial restart harness replaced the test conversation store.

## M4 live clip demonstration

- Local Ollama, port 11434, 8192 context, temperature 0, output 512, thinking off. Ran a disposable inline `node` harness via `manager.startAgentRun`.
- Generated silent MP4 files at 10 fps with `ffmpeg -f lavfi -i color=size=32x32:rate=10` and separate `-t 1.2` and `-t 2.5`.
- Asked for discovery, read-only PowerShell and a separate `write_file` report. Test decisions were made after inspecting individual requests. These are not user acceptance.
- `qwen3.5:9b` discovered ffprobe and listed clips but proposed writing directly and collecting all format fields. Denied the script. Five calls, no report, both original clips unchanged.
- `gemma4:12b` recovered from an initial bare ffprobe exit 1, proposed a correct script, then saved the reviewed report. Four calls and three decisions.
- `ffprobe -v error -select_streams v:0 -show_entries stream=duration,nb_frames -of csv=p=0` confirmed autumn.mp4 at 2.5 s (25 frames) and violet sky.mp4 at 1.2 s (12 frames).
- Report matched both entries. Inputs byte-identical and no leftover script. No live llama.cpp M4 run. These experiments are outside M0 scores.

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

## M4 regression checks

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

- Above Electron tests used simulated models. Simulations ran without execution except for the explicit PC scenarios.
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
- Live web services, actual Windows recycling, real clipboard changes and app launches, cloud models, installation, package and migration remain untested.
- No technical blocker for M4.

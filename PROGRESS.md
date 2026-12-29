# OllamaBrah Agent handoff

Read [AGENTS.md](AGENTS.md), this file and [plan.md](plan.md) in that order.
The plan owns all milestone checkboxes. Older harness and reliability notes are historical.

## Current position

- **Completed milestones** — M0 baseline (`2acc229`), M1 loop (`33b2c59`), M2 file tools (`cbf23ac`), M3 conversation experience (`6b164f7` and `b3b149b`), M4 desktop tools (`defd6a1`) and M5 verification and migration (tested revision `2b50e8c`).
- **Last manual review** — [M5](plan.md#m5--verification-and-migration) approved with documented limitations. M5.4c.2c [F3 comparison](plan.md#m5-windows-package-review) complete for tested scope. Installed llama.cpp and PowerShell worker checks were skipped. Clean installation was deferred.
- **Published** — [v1.28.0](https://github.com/BorisHrzenjak/OllamaBrah/releases/tag/v1.28.0) at `b418227`. After refreshing `origin/main`, ran `git switch main` and `git merge --ff-only --quiet feature/native-desktop-agent`. Only documentation changed after `2b50e8c`.
- `git tag -a --cleanup=whitespace v1.28.0 -F releases/v1.28.0.md` preserved headings. Verified the annotation and pushed `main` and `v1.28.0` together using `git push --atomic`. [Windows build](https://github.com/BorisHrzenjak/OllamaBrah/actions/runs/52593966675) succeeded. Release initially showed the commit subject. Corrected with `gh release edit` and verified the [prepared notes](releases/v1.28.0.md) via `gh api`.
- Confirmed latest public release, installer, blockmap and update metadata. Streamed the public installer (223,881,138 bytes) without running it. SHA-512 matched `latest.yml` and SHA-256 matched GitHub (`f5672ec749bf15dc95e0a693dcb6b786af8499afe972a0253cbca021e59c2018`). The local test installer is a separate build.

## Next action

During the next authorized release, compare the live body with the committed notes and verify the installer. Preserve unrelated Remotion, worktree and historical files.

## Release workflow

The [notes fix](plan.md#release-workflow-maintenance) is for future tags. Parsed the YAML with `js-yaml` and ran only the notes step in PowerShell. Output matched the corrected v1.28.0 body from `gh api`. Mismatched tags and missing, whitespace-only and empty files were rejected. No release or installer build requested.

## Independent QA handoff

- [Original DeepSeek review](plan.md#m5-independent-qa) — INCOMPLETE. 18 PASS, two KNOWN legacy PDF misses. Ollama reproduced the format limitations. B3/B4 and broader hands-on coverage remain incomplete.
- [Focused follow-up](qa/PLAYBOOK.md#focused-follow-up-for-qa-01-and-qa-04) — PASS in `logs/qa/2026-12-29T09-10-39-421Z-21932/FINAL.md`. DeepSeek verified OllamaBrah diagnostics and unchanged storage keys. Source Electron only.
- `npm run qa -- source chat legacy-chat legacy-agent agent files-ui conversation` passed 6/6. `npm run test:electron -- --packaged=dist/qa-missing-archive` exited 1 as expected. `npm run qa -- source pc-ui full-access migration` passed 3/3. All new profiles were removed and 56 older profiles remained.

## M5 Full access

- Windows Node 24.15.0 reruns passed `npm test`, `node test/native-files.test.js`, `npm run test:native`, `npm run test:desktop` and `npm run test:files` with and without `-- llamacpp`. Both simulated adapters checked new tasks and continuation. Real models have not exercised Full access.
- M5.4b.1 verified in source. The user confirmed `npm run test:desktop-ui -- --full --review` passed, explicitly including persistence after restart. The [review](test/full-access.js) used simulated Ollama and real PowerShell to check ORBIT outside the workspace and denial after switching back.
- Electron 28.3.3 passed `npm run test:desktop-ui` (default and `-- --full`), `npm run test:migration` and `npm run test:electron` (default, `-- --legacy`, `-- --files` and `-- --conversation`).

## M5 migration

- `npm run test:migration` passed native → legacy → native. The original profile stayed byte-identical. Only `result.txt` was added. One change and one answer persisted.
- [Startup](proxy/llm.js) no longer honors `AGENT_AUTO_RESUME_INTERRUPTED_RUNS=1`. An interrupted append stayed idle and `log.txt` remained `start!`. Only explicit continuation requested inference.
- [Event replay](proxy/agent-run-manager.js) marked expired plan and permission requests resolved. Legacy continuation used legacy tools without stale session or YOLO grants.
- The user completed `npm run test:migration -- --review` on `0efe0f1` and confirmed all three windows opened correctly and everything passed. This covers source Electron with simulated inference.

## M4 manual review

The user approved `npm run test:desktop-ui -- --review` with simulated Ollama and real PowerShell. Stop and restart recovery worked. They confirmed `once.txt` contained FIRST and SECOND and no `denied.txt` was created.

- M4 local Ollama clip demo used ffprobe and disposable inputs. Gemma 4 12B reported both durations correctly. Denied Qwen 3.5 9B's proposed write in a read-only script. Inputs stayed intact.

## Previous manual reviews

- M0 — user confirmed ORBIT, no denied file and unchanged inputs. M1 — direct answer, summary, creation, denial and Stop confirmed.
- M2 — user confirmed batch operations, denial, undo and later-edit conflict. A later transient disconnect was reproduced and fixed in `b3b149b`. User retest preserved Later edit.
- M3 — user approved `npm run test:electron -- --review-conversation`. File actions, denial, Stop, recovery and Earlier chat passed.
- User confirmed one report containing `Orion | Ada | 14 May | pending` and one answer. The bottom “Read notes.md a…” entry owned the report. Approval saved in `d1e96e1`.

## Implementation

- [Run records](proxy/agent-runs.js) pin native by default. `OLLAMABRAH_AGENT=legacy` selects rollback for new tasks. Missing implementation on old records remains legacy.
- [Routing](proxy/llm.js) removed the shadowed chat handler. Both endpoints use the [manager](proxy/agent-run-manager.js). The legacy durable runner remains for rollback and older continuations.
- [Settings](renderer/chat.js) → Agent Mode uses [preload](preload.js) and [main](main.js) to persist Structured JSON per backend and model or GGUF path. Changes affect new native tasks. The JSON environment override locks the setting.
- [Loop](proxy/agent/loop.js) handles sequential actions, per-item change events and up to 20 model calls including retries.
- [Registry](proxy/agent/tools.js) retains eight file and web tools. Desktop capabilities are optional. No automatic research, memory, skills or mandatory planning.
- [Folder access](proxy/agent/files.js) checks canonical paths, active grants, read-only overlaps, blocked paths and link boundaries.
- [Workspace controls](renderer/chat.js) and [preload](preload.js) use native pickers, session grants and four presets. Only Full access persists.
- [Mutations](proxy/agent/changes.js) recheck reviewed targets. Undo checks the latest journal, permissions and conflicts. Keep 20 batches, 2 MiB and seven days.
- [Document reads](proxy/document-parser.js) reuse pdf-parse, LiteParse screenshots and Tesseract with local English data only.
- [Research](proxy/search.js) prefers Tavily for Web and Exa for Deep. A known URL can go to Jina with consent. Off and Auto disable these tools.
- [Activity](renderer/agent/activity.js) displays previews and output actions. [Events](renderer/chat-stream.js) reconnect to the saved run in its original conversation.

## M5 regression checks before Full access

Earlier source checks used Windows with Node 20.20.2 and Electron 28.3.3. Default Node was 24.15.0.
Used `npm install --prefix <temp> --no-audit --no-fund --ignore-scripts --offline node-win-x64@20.20.2`.

| Executed at the root | Observation |
| --- | --- |
| `npm test` and `npm run test:phase5-diff` | All 14 Node suites and the diff suite passed |
| `npm run test:native` | Both simulated [adapters](test/native-agent.test.js) passed streaming, safety, document and research tests, missing utility and approved PowerShell fallback |
| `node test/native-files.test.js` via `test:files` | [Grant, batch, conflict and restart checks](test/native-files.test.js) passed, including undo in a fresh process after cancellation |
| `npm run test:baseline` and `npm run test:baseline -- llamacpp` | Both reproduced 18/19, known legacy PDF failure |
| `npm run test:comparison` and `npm run test:comparison -- llamacpp` | M1 subset passed 17/17 on both adapters |
| `npm run test:files` and `npm run test:files -- llamacpp` | Full native simulations passed 19/19 on both adapters |
| `npm run test:electron` and `npm run test:electron -- --legacy` | Normal Chat, attachments, cancellation, reload and recovery passed on both routes |
| `npm run test:electron -- --baseline` and `npm run test:electron -- --native` | Legacy and M1 flows passed |
| `npm run test:electron -- --files` | Automated M2 batch, denial, undo, later-edit conflict and missing key passed |
| `npm run test:electron -- --conversation` | [M3 checks](test/electron-chat.test.js) passed with simulated Ollama `qwen3:qa` |
| `npm run test:desktop` and `npm run test:desktop-ui` | Windows process and child cleanup, 1 s and 2 s clips, approvals, Stop and restart passed |
| `npm run test:migration` | [M5 source comparison](plan.md#m5-migration-review) passed |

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

## Rollout validation

- [Rollout results](test/baseline/rollout-results.csv) and [comparison](plan.md#m5-rollout-results) retain all 88 new observations. Local weights, same options and fixture web responses. Qwen with JSON failed organization without mutations. Gemma passed both formats on both backends.
- `node test/baseline/run.js --files ollama qwen3.5:9b 11434` and the same with `gemma4:12b` passed 11/11 per model. `node test/baseline/run.js --files llamacpp gemma4-12b 19435` passed 11/11.
- `node test/baseline/run.js --files --json ollama hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:Q4_K_M 11434` and `node test/baseline/run.js --files --json llamacpp cydonia-24b 19435` passed 11/11. This flag exercises a disposable model preference.
- No unwanted changes or unexpected network attempts in the 55 selected-format cases. Old failures remain recorded. Standard tool calls are still unreliable for Cydonia. Qwen llama.cpp remains unavailable due to loader metadata.

## Real model check

- User confirmed the source Electron review on Ollama, including switching models and retaining each format after restart. Both runs used `%TEMP%\ollamabrah-review-CWi03m\Ollama\workspace`.
- Read-only Node inspection of the two test runs showed one read of `notes.md` and one approved write to `report.txt` each. Qwen 3.5 9B (Standard tool calls) requested `Project Orion|Ada|14 May`. Cydonia 24B (Structured JSON) replaced it.
- Inline Node checks using `test/baseline/fixtures.js` (`seed` and `snapshot`) confirmed all eight original files and the guard were unchanged. Only the final report was available on disk, containing `Project Orion|Owner Ada|Due 14 May\n`.
- User skipped the manual llama.cpp check because no model was configured. Earlier automated llama.cpp comparisons used Ollama weight blobs directly.

## Local Windows package
- `npm run build -- --publish never --config.directories.output=dist/m5-1.28.0` exited 0 on `2b50e8c`. `Get-Item` confirmed the [installer and archive](plan.md#m5-windows-package-review). SQLite reported `EBUSY` but its bytes matched the cached Electron v119 x64 dependency.
- F1 — DeepSeek ran `npm run qa -- archive dist/m5-1.28.0`. Chat, files and conversation passed 3/3 in development Electron 28.3.3 with simulated inference. Installer hash matched. No leftover QA processes. See `logs/qa/2026-12-29T18-24-59-095Z-32664/FINAL.md`.
- F2/F3 — Owner used Ollama `qwen3.5:9b` on the existing installation. All exercised [walkthrough](qa/WINDOWS-F2.md) checks worked as expected, consistent with comparable source results. Skipped llama.cpp (no model) and PowerShell worker tests. Clean install deferred. No separate version, web or runtime details supplied.

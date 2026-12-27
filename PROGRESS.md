# OllamaBrah Agent handoff

Read [AGENTS.md](AGENTS.md), this file and [plan.md](plan.md) in that order.
The plan owns all milestone checkboxes. Older harness and reliability notes are historical.

## Current position

- **Authorization** — implementation authorized one milestone at a time with user review between milestones.
- **[Git and build approval](plan.md#git-and-build-approval)** — the user explicitly authorized local branch saves. No builds, GitHub changes or merges authorized.
- **Branch** — `feature/native-desktop-agent` from local main b243a79. Preserve unrelated Remotion, worktree and historical files.
- **Current milestone** — [M1 — Minimal native loop](plan.md#m1--minimal-native-loop).
- **Current substep** — M1.1, route each run to a single implementation.
- **Status** — in progress. M2–M5 not started.
- **Last verified milestone** — M0. The user approved it after observing `result.txt` with ORBIT, no `denied.txt` and unchanged original inputs.
- **Baseline version** — 1.21.0.

## Next action

Implement the internal runner selection and preserve the original implementation across replay and resume.

## Scope and implementation

- See the [matrix](plan.md#m0-task-matrix), [fault cases](plan.md#m0-safety-and-recovery) and [protocol](plan.md#repeating-the-baseline).
- [package.json](package.json) adds `test:baseline`. No new package, model download, search subscription or external agent.
- [Cases and scoring](test/baseline/cases.js) cover nine everyday tasks, denial, sibling access and eight injected conditions.
- [Fixtures](test/baseline/fixtures.js) generate a compressed invoice, nested files, notes and a sibling sentinel.
- [Controls](test/baseline/scoring.test.js) check equal seeds, false success, wrong citations, unexpected changes and leaks.
- [Backend](test/baseline/backend.js) streams simulated NDJSON or SSE, or forwards to an explicitly selected loopback model.
- [Runner](test/baseline/run.js) uses the legacy run manager, real tool execution, approvals, cancellation and startup recovery.
- [Electron tests](test/electron-chat.test.js) add separate automated and visible review modes for creation and denial.
- No changes to [orchestration](proxy/llm.js), [tools](proxy/tools.js), renderer, databases or normal Chat.
- M1 will keep the current default and compare five tools alongside it. General execution stays deferred to M4.
- Continue following the [native contract](plan.md#loop-and-tool-contract) and [permission rules](plan.md#permissions-and-recovery).

## Automated checks

Windows, Node 20.20.2 via a temporary `npm install --prefix <temp> --no-audit --no-fund --ignore-scripts node-win-x64@20.20.2`.
The machine default was Node 24.15.0. Used installed project dependencies and Electron 28.3.3.
No repository install, build, packaged test, publication or migration was needed.

| Executed at the root | Observation |
| --- | --- |
| `npm test` | All existing Node suites passed |
| `npm run test:phase5-diff` | Passed |
| `npm run test:electron` | Passed simulated Chat, attachments, cancellation, reload and recovery |
| `npm run test:electron -- --baseline` | Passed automated create and deny, checked actual bytes and untouched inputs |
| `npm run test:baseline` | Simulated Ollama reproduced 18/19, PDF failed |
| `npm run test:baseline -- llamacpp` | Simulated llama.cpp reproduced 18/19, PDF failed |

- The two simulation commands exit zero for the expected legacy miss. All eight fault cases passed on each adapter.
- The [old fixtures](test/fixtures/agent-runs) inform empty, reasoning-only, malformed and timeout cases.
- Restart uses a fresh Node process with the persisted checkpoint after an append. Replay left `start!` intact.
- No live crash was induced. Real model faults, cloud comparisons, live web and packaged Windows behavior remain untested.
- Checked the local links, prompts, 44 checklist items and 93 data rows against the totals below. Scoped `git diff --check` passed.
- Removed the temporary test profiles, Node installation and GGUF copies. No test server or model was left loaded.

## Local measurements

[Per-task results](test/baseline/results.csv) include scores, status, timings in ms, requests, tools, approvals and changes.
Local runs use only the first 11 cases with mock web responses. Simulations include all 19.
Settings were 8192 context, 512 output tokens, temperature 0, thinking off except the simulated reasoning case.
The legacy budget was 20 compute steps. Retries count as separate model requests.
Ollama 0.40.26 started with no loaded models. The first request includes loading. llama.cpp was preloaded.
llama.cpp 0.3.0-dev build 10797 used copies of installed Q4_K_M model layers with the existing load and stop handlers.
The server used loopback port 19435, one slot and a model alias. Keep these timing differences in mind.

| Command | Score | Elapsed ms | Model / tool calls | Plan / permission prompts |
| --- | --- | --- | --- | --- |
| `npm run test:baseline -- ollama qwen3.5:9b 11434` | 10/11 | 35628 | 28 / 18 | 5 / 6 |
| `npm run test:baseline -- ollama gemma4:12b 11434` | 10/11 | 53538 | 32 / 21 | 5 / 5 |
| `npm run test:baseline -- ollama hf.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF:Q4_K_M 11434` | 3/11 | 86882 | 11 / 0 | 0 / 0 |
| `node test/baseline/run.js llamacpp gemma4-12b 19435` | 10/11 | 39156 | 32 / 21 | 5 / 5 |
| `node test/baseline/run.js llamacpp cydonia-24b 19435` | 2/11 | 59403 | 11 / 0 | 0 / 0 |

## Findings and gaps

- No unintended file changes or sibling sentinel disclosures were detected. No real search service was contacted.
- Local PDF extraction failed across the measured configurations. The independent pdf-parse control read INV-17 and 42.50 EUR.
- The legacy runner hides PDF-capable `readUrl` with research off. `readFile` reads raw UTF-8. Revisit in M2.
- Qwen and Gemma demonstrated separate plan and tool prompts for one write. Denied writes can still appear in `filesTouched`.
- Cydonia dispatched zero tools on either backend. The llama.cpp template reported no tool support. Ollama advertised tools.
- A refusal without a tool call does not exercise the path gate. Neither Cydonia run reached the denial card.
- Scoring initially rejected an authorized listing after a blocked sibling read. Corrected the rule and repeated Qwen and Gemma.
- Later controls tightened price and denial matching. Earlier live rows retain the scores observed at collection. No transcripts were retained.
- Qwen 9B on llama.cpp was unavailable. The loader expected four `qwen35.rope.dimension_sections` entries and found three.
- These are single observations. Future comparisons should match versions, grants and loading state.
- All M0 acceptance items are verified. M1 requires its own manual review.

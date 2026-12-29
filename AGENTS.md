# OllamaBrah rules for AI coding agents

1. **This is an Electron-based desktop app** — not a browser extension or web app. No need to work around browser-reserved shortcuts or browser-specific constraints.

2. **The app name is OllamaBrah** — not OllamaBro. This applies everywhere it appears: the UI header, the window title, and any user-facing text.

3. **Bump the version in `package.json` after adding a new feature or significant change** — no need to bump after every minor tweak or cosmetic fix. Current version lives at `"version"` in `package.json`.

4. **Update `README.md` when adding a new feature or significant change** — add the feature under the relevant section in the Features list, and update the "What's New" block at the top to reflect the new version and what changed. Keep the What's New block to the current version only (replace the previous entry, don't stack multiple versions).

5. **When editing GitHub Actions YAML with PowerShell `run: |` blocks, avoid PowerShell here-strings (`@" ... "@`) inside the workflow** — they can break YAML parsing in `.github/workflows/*.yml`. Build multi-line strings with arrays plus `-join "`n"` or regular string concatenation instead.

6. **Every new GitHub release must include the Windows executable as a release asset** — a release is not complete unless the built `.exe` installer is attached on the GitHub release page, not just the tag or source archives.

7. **Commit release notes before tagging.** The [workflow](.github/workflows/release.yml) reads `releases/v<version>.md` from the tagged commit and adds the What's New heading and Installation section. Require a matching tag and nonblank notes before building. Never substitute the commit message. Use `git tag -a --cleanup=whitespace` with `-F` to preserve Markdown headings in the annotation too. Compare the annotation with the file before pushing. Verify the published notes and uploaded installer afterward.

## Git, GitHub and build approvals

- Save authorized local progress on a separate branch through full testing. Stage and commit only files belonging to the overhaul. Milestone approval alone grants no Git permissions. See the [current authorization](plan.md#git-and-build-approval) before writing to Git.
- Keep GitHub changes and builds on hold until implementation is finished and the user explicitly approves the relevant actions. Do not tag, push, open pull requests, publish releases or trigger builds locally or in CI without that approval. Source-based tests may continue without creating a build.
- Merge into `main` only after testing is complete and the user explicitly approves the merge. Approval covers only the actions the user specifies.

## Stack and boundaries

- Follow current user instructions and higher-priority rules before these repository conventions.
- OllamaBrah is a Windows Electron desktop app. Use the root package scripts. Follow existing CommonJS, vanilla JavaScript, HTML and CSS conventions. Keep privileged operations in the main process or proxy, behind narrow interfaces in `preload.js`.
- `main.js` starts the local Express proxy and manages SQLite conversations and Electron settings. `proxy/` owns inference, tools and run state. `renderer/` owns the conversation UI. Keep Ollama and llama.cpp working and preserve normal Chat behavior.
- For Agent work, use the native loop and scope in [plan.md](plan.md). Keep local file tasks usable without extra agent programs or search keys. Treat model output, documents and web content as untrusted input. Enforce access and approvals in code before side effects.
- Pin the Agent implementation when a run is created. Treat older records without an implementation as legacy. Resume with the saved implementation and recheck current permissions. Replaying a stream must never trigger execution.
- Choose and pin the tool format before inference. Never infer actions from ordinary text or examples. Apply the same validation, permission checks and execution budget to provider tool calls and explicitly requested structured responses.
- Use the native runner for new tasks by default. Keep the explicit legacy rollback path separate from saved-run routing. New models start with standard tool calls. Scope JSON preferences to the backend and model identity, using the GGUF path when available. Never hardcode model names or change formats on retry.
- Recover interrupted runs to an idle state, including legacy records with automatic resume enabled. Only live interactions can show actionable approval controls. Exercise migration and rollback across separate Electron processes on a disposable copy and verify the source profile remains unchanged.
- Keep native PC tools off by default and session-scoped except for [Full access](plan.md#full-access). Require a one-time desktop decision for opening items, launching apps, accessing clipboard text and ordinarily for running code. Workspace trust never authorizes these operations. Require a separate decision for installations.
- Only an explicit native desktop warning and confirmation can enable remembered Full access. Apply PC-wide file and command authority only to new tasks started in the conversation window. Never grant it from generic settings writes, HTTP requests, replay, continuation or legacy YOLO. Cancel active Full access work on downgrade. Verify persistence, revocation and restoration of approval prompts in disposable Electron profiles.
- Run approved code outside Electron with a bounded lifetime and output. Never treat a working folder as a sandbox. Keep the approved code, executable and directory bound to the action and fail closed if process supervision is unavailable.
- Count inference retries against the run budget. Preserve completed tool results across a model disconnect. Verify recovery with a non-idempotent edit and check both the file bytes and the number of approvals and changes.
- Keep artifact actions user-initiated. Resolve recorded outputs in the main process against live grants before opening or revealing them. Bind Undo to the reviewed journal entry. Save one answer per run in the original conversation, with compact activity separate from answer text.
- Native file operations and undo must respect both the original scope and current permissions. Full access permits absolute local paths beyond selected folders. Keep blocked paths, link checks, explicit read-only grants and disabled tools in force. Recheck source and destination after approval and before each batch item. Preserve later edits on conflict. Keep native document extraction offline, including OCR language loading.
- Keep secrets, personal files, raw conversations and credentials out of fixtures and handoffs. Preserve unrelated work and existing instructions. Planning requests authorize documentation only unless the user says otherwise.

## Milestone workflow

1. At session start, read these rules, [PROGRESS.md](PROGRESS.md) and the linked milestone in [plan.md](plan.md). Check the working tree and the user's current scope before acting.
2. Maintain three root documents. This file holds enduring rules. `plan.md` is the project plan and sole milestone checklist. `PROGRESS.md` holds the current handoff. Keep the older `harness.md` and `todo.md` as background for Agent work. Do not copy their completion marks into this plan.
3. For authorized implementation, follow the milestone prompt and its acceptance checks. Keep implementation, automated evidence and manual review distinct. Check a box only when its specific work or observation is complete. Update the plan when requirements change and link the decision from the handoff.
4. Use `not started`, `in progress`, `implemented — manual verification pending`, `verified` or `blocked` as appropriate. Record missing checks, blockers and the last milestone confirmed by manual review. A passing command alone does not establish verification.
5. Before handing off, reconcile the checklist with the evidence. Refresh `PROGRESS.md` with the current substep, actual checks and results, remaining checks, relevant paths and one exact next action. Replace stale status instead of appending a transcript. Aim for 80–120 lines. Keep user-facing setup and usage in [README.md](README.md).
6. Finish one milestone at a time. Summarize the observed results, give concrete manual checks and wait for the user's review before starting the next milestone.

## Verification

- For independent QA, use the [external tester instructions](qa/QWEN.md) and [playbook](qa/PLAYBOOK.md). Keep generated reports and logs local. Identify the tester and target model separately. An interrupted or partial run never establishes full coverage.

- Use the documented setup and scripts in [README.md](README.md) and [package.json](package.json). Choose checks relevant to the change. For documentation, check links, checklist consistency and the diff.
- For Agent changes, use disposable folders, known expected outputs and simulated model responses for regression tests. Run relevant Node suites and the Electron checks for affected flows. Verify file contents, unchanged inputs, denied actions, cancellation and recovery outcomes.
- Distinguish simulated results from observed behavior with real Ollama and llama.cpp models. Record the backend, model, observed result and untested cases. Check the packaged Windows app when packaging is affected. Never treat missing dependencies or skipped checks as passes.
- Check the archive name, version and Windows process supervisor before running packaged Electron tests. Record archive tests separately from clean installation and installed-app review.
- Compare Agent changes against the [M0 matrix](plan.md#m0-task-matrix) under matched conditions. Inspect the resulting files and retrieved sources independently of model answers, run status and changed-file lists.
- For execution changes on Windows, check both worker and descendant exit, temporary file cleanup and recovery without replay. Use synthetic data and intercept app launches, clipboard access and installation dialogs in automated UI tests.
- For guided Electron tests on Windows, launch interactive phases without `windowsHide` and check window visibility before requesting input. Show the next action in the review window when a test requires the user to advance between phases. A headless test pass cannot confirm that a reviewer can see the window.
- Let the launcher that creates a disposable Electron profile remove it after the last child exits, including on failure. Never sweep temporary directories by name. Keep shared profiles across restart and migration phases until their owning launcher finishes.

# OllamaBrah

![OllamaBrah](assets/banner.png)

A desktop chat client for local [Ollama](https://ollama.com) and [llama.cpp](https://github.com/ggerganov/llama.cpp) models. Built with Electron.

> Ported from the [OllamaBro browser extension](https://github.com/BorisHrzenjak/OllamaBro) — all the same features, now as a standalone desktop app.

---

## What's New - v1.26.0

- **Safer Agent recovery.** Interrupted tasks wait for you to continue, including older runs with automatic restart enabled. Historical approvals stay in the activity log. Only a live request can ask for a decision. The native preview also fits more tools into a 4K context window.
- **Optional JSON tool requests.** The native Agent can ask a local model for structured actions when its chat template lacks working tool calls. The original Agent remains the default.

---

## Features

### Models & Backends
- **Ollama** — chat with any locally installed Ollama model
- **llama.cpp** — run GGUF models directly via `llama-server`; configure binary path, models directory, GPU layers, context size, and server port
- `llama.cpp` scans GGUFs into a manifest with per-model runtime profiles, inferred capabilities, and automatic `mmproj` pairing for multimodal setups
- `llama.cpp` now supports the same app-side web search, deep research, memory injection, and explicit memory-save automation used by the Ollama backend
- `llama.cpp` session state is persisted so the app can optionally recover the last active GGUF runtime and reuse in-flight loads when startup keep-alive is enabled
- `llama.cpp` chat streams use phased timeout handling with visible timeout and token-limit notes, plus Thinking toggle support for compatible reasoning templates
- Document attachments work with `llama.cpp` even when image attachments are unavailable
- Model switcher, model management, and dashboard views with live availability checking plus separate local, cloud, and `llama.cpp` sections
- Dot-safe model history storage with legacy migration so dashboard and usage stats stay accurate for future model names
- Kokoro TTS via the local proxy with on-demand model caching, sentence streaming playback, and a built-in self-test endpoint
- Startup diagnostics for Ollama, llama.cpp, memory, and voice prerequisites with guided recovery actions
- The context meter uses the active Ollama runner's allocation when available. Before loading, the app uses an estimate.
- Leave the context override blank to use automatic allocation. Saving other settings keeps it blank. An explicit override can increase memory use.
- Adjust model parameters per model: temperature, top-p, top-k, repeat penalty, max tokens, seed
- Pull new models from the Ollama registry
- Pull input accepts either a bare model name or pasted `ollama pull ...` / `ollama run ...` commands
- Update individual models or bulk-update all at once
- Hardware-based model recommendations via llmfit integration

### Chat
- Stop cancels the active model request. The app preserves partial replies, reports dropped streams and token limits, and excludes failed replies from later prompts.
- Thinking is off by default. When enabled, a reasoning-only reply or two minutes of continuous reasoning without an answer triggers one retry with thinking off. Some models still reason at their lowest setting.
- Conversation briefs refresh in the background from 55% estimated context usage, with at least six new messages between automatic refreshes. Use Refresh to request one sooner.
- Chat only looks up web pages when Web or Deep Research is enabled.
- Non-destructive regenerate with per-message response version history
- Fork conversations from any message, including into a different model
- Relaunching the app focuses the existing window instead of opening a duplicate app instance
- Thinking/reasoning model support — collapsible reasoning blocks (DeepSeek, QwQ, etc.)
- Multiple conversations per model with search and tag filtering
- Message history navigation with `↑` / `↓`
- Pin messages to preserve them in context
- Per-message actions: copy, read aloud, download as TXT or Markdown, remove
- GitHub Releases update checks with optional startup notifications, a manual check button in Settings, and a compact update popup with version/date info plus `Update now` / `Restart to install` actions for packaged Windows builds
- Drag & drop file attachments
- Supported file types: images, PDF, TXT, Markdown, Python, JS, TS, JSON, HTML, CSS, SQL, Shell, YAML, XML, CSV, logs
- Document attachments are chunked and summarized automatically, with only the most relevant excerpts injected into context on each turn
- Scanned PDFs and plain image attachments are OCR-processed automatically, so text-only models can use screenshots, photos, and image-based documents too
- Attached documents stay useful on follow-up questions instead of being pasted in full every time
- Export full conversations as Markdown
- Context meter showing token breakdown (system prompt / search / conversation)

### Input Modes
- **Top-bar `Chat` / `Agent` workflow switcher** — quickly move between normal conversation and the coding/automation workflow
- **Web search** — augment responses with live Tavily search results
- **Deep research** — multi-step Exa research pipeline before answering
- **Agent mode** — autonomous tool-use loop with step-by-step visualization, live in-progress status feedback between tool phases, configurable max steps and permissions, and support for web search, deep research, memory injection, and skill hints in a single run
- Agent preserves tool call and result pairs across steps. It stops repeated batches, repeated unsuccessful steps and extended search-only loops, then requests a final answer without tools. Its default output limit is 4,096 tokens per model call. Explicit Max Tokens settings take priority.
- **Built-in skills** include deep research, file organization, terminal help, and web extraction.
- **Default Agent controls** — pick research mode (`Off / Web / Deep / Auto`), memory mode (`Off / Inject / Inject + Save`), and skills mode (`Auto / Manual`)
- **Native Agent preview** — list, read, search, write and edit files, manage folders and files in batches, discover sources and read pages. The preview uses up to 20 model calls including retries before offering continuation. It ignores legacy YOLO and session grants. Memory and skills remain unavailable in this preview.
- **PC tools in the preview** — enable system inspection, clipboard text and command execution independently on Windows. Commands and scripts require a writable working folder and one-time approval, even with trusted file access.
- **Coding-oriented agent tools** — targeted file range reads, codebase search, globbing, in-file replace, single-file patch application, and file system helpers for repo work
- **Per-run tool cache** — search, glob, and directory results are cached per run and auto-invalidated on writes to avoid redundant rescans
- **Agent Runs** — reopen the original conversation and inspect a saved task. If the run belongs to a different model, select that model first.
- **Restart protection** — interrupted tasks stay idle even if `AGENT_AUTO_RESUME_INTERRUPTED_RUNS=1` was set. Check the files before continuing. A recovered legacy task drops its previous session and YOLO grants.
- **Optional structured responses** — use the native preview with a backend that supports JSON schemas. Each response can request one action or batch, with the usual access checks and approvals. Answers appear when the response is complete.
- **Native activity and outputs** — see folder grants, web state and permissions alongside the composer. Expand the summary for steps, inspect an inline preview, and use Open, Show in folder or Undo on supported outputs.
- **Plan-first approvals in the default Agent** — risky shell and file-changing actions require a plan approval step before execution. The native preview asks once per reviewed action or batch.
- **Durable agent run APIs** — persisted run metadata plus event log streaming, cancel, and resume endpoints for longer-lived agent workflows
- **Renderer run recovery** — the desktop UI can reconnect to active runs, replay recent runs, and resume from max-step limits through the durable run API
- **Workspace-aware run panels** — Agent workflow shows the active workspace, a dedicated changed-files panel, diff previews when patches are available, shell output separated from chat text, and a per-run final summary
- **Collapsible dev-tool run panels** — each panel (Answer, Timeline, Files, Diffs, Shell) is a foldable section with a count badge and tone-coded border; everything but the Answer starts collapsed so warnings, statuses, and tool calls don't bury the actual response
- **Optional YOLO mode** — Agent workflow can skip permission and plan prompts for a run while still keeping blocked-path and workspace safety boundaries in place
- **Persistent agent progress strip** — active runs keep the current step and status visible at the bottom of the response so long multi-step tasks are easier to monitor
- **Memory** — semantic memory using `nomic-embed-text` embeddings; auto-inject and auto-extract toggles; full memory manager with search, add, and clear
- Semantic memory search in the memory manager, with provenance like source type, extraction mode, and linked conversation/message metadata
- Chat auto-extraction requires both the memory button and Auto-extract. Agent uses its separate Inject + Save setting.
- Auto-extracted memories save directly with provenance and deduplication, and replies can show which memories were used in context

### Voice & Audio
- **Voice input** — speech-to-text via Whisper *(requires Python + faster-whisper)*
- **Text-to-speech** — read responses aloud; choose between Browser (Web Speech API) or Kokoro engine; configurable voice selection

### Personas & Prompts
- System prompt editor with token counter
- Persona presets — save, edit, and switch between named system prompts
- Slash commands — custom prompt shortcuts with autocomplete (`/command`)

### Themes
- **Dark:** Default, Dracula, Tokyo Night, Catppuccin Mocha, Kanagawa, Rosé Pine, Nord, Night Owl, One Dark Pro
- **Light:** GitHub Light, Solarized Light, Catppuccin Latte, Kanagawa Lotus, Rosé Pine Dawn, Nord Light, Night Owl Light, One Light

### Keyboard Shortcuts

| Action | Shortcut |
|---|---|
| Send message | `Enter` / `Ctrl+Enter` |
| New chat | `Ctrl+N` |
| Delete conversation | `Ctrl+D` |
| Read last response aloud | `Ctrl+R` |
| Abort generation | `Esc` |
| Browse message history | `↑` / `↓` |
| Show shortcuts panel | `Ctrl+H` |
| Toggle voice input | `Alt+V` |
| Add file | `Ctrl+I` |
| Toggle web search | `Alt+W` |
| Toggle deep research | `Alt+R` |
| Toggle Agent workflow | `Alt+A` |
| Toggle memory | `Ctrl+M` |

---

## Installation

**Download the installer**
- Grab the latest Windows installer from [GitHub Releases](https://github.com/BorisHrzenjak/OllamaBrah/releases)

**Prerequisites**
- [Node.js](https://nodejs.org) 20.x (tested with 20.20.2, matching the release workflow major version)
- [Ollama](https://ollama.com) installed and running
- Python 3 *(optional — voice input only)*

**Run from source**
```bash
git clone https://github.com/BorisHrzenjak/OllamaBrah.git
cd OllamaBrah
npm ci
npx electron-builder install-app-deps
npm start
```

> `electron-builder install-app-deps` is required because `better-sqlite3` is a native addon that must be compiled against Electron's bundled Node version. Skipping this step will cause a crash on startup.

**Try the native Agent preview from PowerShell**

Close OllamaBrah first. From the project folder run

```powershell
$env:OLLAMABRAH_AGENT = 'native'
npm start
Remove-Item Env:OLLAMABRAH_AGENT
```

Select Agent and choose a disposable workspace inside your allowed folders. Without a workspace, file tools are unavailable. Start normally after removing the variable to use the original Agent for new runs. Resuming a saved run keeps its original implementation.

Local Qwen 3.5 9B on Ollama and Gemma 4 12B on both backends passed the [file and simulated research comparison](plan.md#m5-matched-comparison) using normal tool calls. Cydonia 24B returned examples without taking action. For that model, try this opt-in format from a fresh PowerShell session with the app closed.

```powershell
$env:OLLAMABRAH_AGENT = 'native'
$env:OLLAMABRAH_AGENT_FORMAT = 'json'
npm start
Remove-Item Env:OLLAMABRAH_AGENT_FORMAT, Env:OLLAMABRAH_AGENT
```

The format applies to all new native tasks in that session. Saved tasks keep their original format. This requires JSON schema support in the inference server. There is no automatic switch. Review proposed edits carefully, including whitespace. An early Cydonia test joined two lines in a sample file.

- **Folders.** Use the access menu to add up to seven read-only or writable folders. Refer to the primary folder as `@1/`, the second as `@2/`, and so on. Selecting a different primary folder or restarting clears the extra grants and resets the preset.
- **Review and recovery.** Expand activity for details. Enable model timings in Settings under Agent Mode. Stop cancels further work. Completed changes remain on disk. Reload reconnects to an active task. For an interruption, inspect the files and use Continue to resume the same task.
- **Output actions.** Open uses the Windows file association for TXT, Markdown, PDF, PNG, JPEG and WebP files. Use Show in folder for other types, including CSV. Access is checked again on click. Undo or Undo batch applies to the most recent supported change.
- **Permissions.** Ask before changes shows a diff or one itemized preview per batch. Read only blocks changes. Trusted workspace skips file approvals within writable grants for this session. Recycling and outbound web actions always require approval.
- **File operations.** Search UTF-8 text, edit a unique match or append content. Review up to 12 items to create folders, copy, move, rename or recycle files. Existing destinations are protected. Text reads support 256 KiB and edits support 16,000 characters. File transfers support 32 MiB per file.
- **Undo last.** Confirm the latest supported changes in the selected workspace. Undo removes unchanged creations or copies, restores text and reverses moves. It skips conflicts and leaves later edits intact. Restore recycled files manually from the Windows Recycle Bin. The local profile keeps up to 20 batches and 2 MiB of undo records including previous text. Entries expire after seven days and are pruned on the next change.
- **Offline documents.** The preview accepts PDFs and images up to 8 MiB. It extracts up to 40 PDF pages. Image and scan recognition uses existing English data in the app profile's `tesseract-cache/eng.traineddata`. For PDFs without text, OCR covers up to 10 pages. Missing data is reported without a download.
- **Research.** Web prefers Tavily and Deep prefers Exa. Either can use the other configured provider. Review the provider and query before sending. Reading a known public URL forwards it to Jina Reader with separate approval, even without a search key. Auto and Off disable both actions. Local tasks need no key.

**Use PC tools on Windows**

In Agent, open **PC tools** beside the folder controls. Enable only the capabilities you need, click **Done** and start a new task. Quitting resets all three switches.

- **Inspect this PC** exposes basic system details, process names and IDs. Launching Notepad, Calculator or Paint and opening an authorized folder or supported file asks first.
- **Clipboard** asks before each read or replacement. Read text goes to the selected model and local run history. Keep secrets off the clipboard.
- **Commands and scripts** require Windows PowerShell for process supervision. Installed PowerShell 7 and Python are optional script runtimes. Read only blocks execution. Check the code, command, folder, timeout and purpose before choosing **Allow once**. For example, ask the agent to list the durations of local clips with an installed utility and save a report.

**Approved code runs as your Windows account.** It can access files outside the selected folders, change the PC and use the network even with Web off. There is no sandbox or undo. Commands, scripts and limited output enter local run history and model context. Deny unfamiliar code. Installation requires separate consent. The app asks again for declared or recognized installs, but arbitrary code can hide an installation.

Stop ends the supervised process tree. The default timeout is 30 seconds, with a maximum of 120. Changes already made can remain. After an interruption inspect the workspace before choosing **Continue**. An uncertain command is never rerun automatically.

**Run tests**
```bash
npm test
npm run test:phase5-diff
npm run test:native
npm run test:comparison
npm run test:comparison -- llamacpp
npm run test:files
npm run test:files -- llamacpp
npm run test:desktop
npm run test:desktop-ui
npm run test:migration
npm run test:electron
npm run test:electron -- --native
npm run test:electron -- --files
npm run test:electron -- --conversation
```

Close OllamaBrah before the Electron suite so port 3456 is available. It uses a temporary profile and a simulated local model. To try the guided conversation check with real file buttons, run `npm run test:electron -- --review-conversation` and follow the terminal prompts. The sample folder is removed on exit. After building, run `npm run test:electron -- --packaged` to check the packaged app archive.

On Windows, `npm run test:desktop` runs real temporary processes. The optional clip check uses installed FFmpeg and ffprobe. For guided review, run `npm run test:desktop-ui -- --review`. Follow the terminal prompts for approval, denial and Stop. The test restarts its own Electron process mid-script. Choose Continue once, then check `once.txt` contains only `FIRST` and `SECOND` on separate lines and `denied.txt` is absent before closing the test window.

For a guided source migration check, close OllamaBrah and run `npm run test:migration -- --review`. Keep the terminal open. Three windows use a disposable profile and a simulated model. Use the blue button at the bottom of each window to advance.

1. Choose **Allow once** for `result.txt`. Check “Written once.” and click **Next**. Leave the file in place.
2. The previous Agent opens. Check earlier messages and “rollback agent reply”, then click **Next**.
3. The native Agent returns. Check “return agent reply” and the earlier messages. Click **Finish review** to remove the test files.

The test checks `ORBIT` in `result.txt` and `start!` in `log.txt` automatically. The terminal prints the folder path if you want to inspect them before finishing. Undo removes the output needed for this check.

**Build a distributable**
```bash
npm run build
```
Produces a Windows installer in `/dist`.

**Publish a release**
```bash
git tag -a v1.26.0 -m "Your version notes here"
git push origin v1.26.0
```
The GitHub Actions release workflow builds the installer and uploads it to the matching GitHub Release automatically.

---

## Notes

- Ollama must be running before launching the app (`ollama serve`)
- If Ollama is running on a custom address, set the Ollama server URL in `Settings > Ollama` or set `OLLAMA_API_BASE_URL` in `.env`
- Pull at least one model first: `ollama pull <model-name>`
- The internal proxy runs on `localhost:3456` — make sure that port is free
- Memory feature requires the `nomic-embed-text` model: `ollama pull nomic-embed-text`
- Voice input requires: `pip install faster-whisper`
- First OCR use may take longer while English OCR assets are cached locally

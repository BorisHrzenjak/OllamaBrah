# OllamaBrah

![OllamaBrah](assets/banner.png)

A Windows desktop assistant for local [Ollama](https://ollama.com) and [llama.cpp](https://github.com/ggerganov/llama.cpp) models. Use Chat for conversation or switch to Agent to work with files, research sources and run approved tasks on your PC.

> Ported from the [OllamaBro browser extension](https://github.com/BorisHrzenjak/OllamaBro) — all the same features, now as a standalone desktop app.

---

## What's New - v1.28.0

**The new native Agent is now the default for new tasks.** Select a folder and try asking it to read invoices, flag missing totals and prepare a CSV for your review. Local file work needs no separate agent service or search key.

- **Files and documents.** Search folders, read PDFs and images with offline English OCR data, preview a batch of edits and undo supported changes. Undo preserves later edits when it detects a conflict.
- **Research.** Choose Web or Deep, review outgoing requests and follow the sources from the conversation.
- **Windows tools.** Enable PC inspection, clipboard access or command requests as needed. Review a proposed script and its working folder before running it.
- **Recovery.** Reopen a task from Agent Runs, inspect saved outputs and choose when to continue after an interruption. Existing conversations and older Agent tasks remain available.
- **Model compatibility.** Choose Standard tool calls or Structured JSON per Ollama model or llama.cpp model file.

**Ask before changes** is the default. Optional **Full access** persists across restarts and allows PC-wide file changes and commands without repeated prompts. See the [v1.28.0 release notes](releases/v1.28.0.md) for permissions and known limitations.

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
- **Chat / Agent** — switch between conversation and desktop tasks in the same window
- **Web search** — augment responses with live Tavily search results
- **Deep research** — multi-step Exa research pipeline before answering
- **Native Agent** — list, read, search, write and edit files, organize folders in batches, read documents offline and research sources with approval. The loop preserves tool results and pauses for continuation after 20 model calls including retries.
- **Model compatibility** — choose Standard tool calls or Structured JSON independently for each Ollama model or llama.cpp model file. JSON requires schema support, requests one action or batch at a time and shows the answer when complete. Both formats use the same permission checks.
- **Windows PC tools** — enable system inspection, clipboard text and command execution independently. Trusted workspace still asks before running code.
- **Full access** — opt into PC-wide file operations, commands and scripts without per-action review. Change the permission preset to revoke it and stop active Full access tasks.
- **Activity and outputs** — see active folders, web access and permissions beside the composer. Expand the summary for steps, inspect an inline preview, and use Open, Show in folder or Undo on supported outputs.
- **Agent Runs** — reopen the original conversation, reconnect to a running task or explicitly continue after a pause. Select the original model first. Interrupted runs stay idle even if `AGENT_AUTO_RESUME_INTERRUPTED_RUNS=1` was set. Inspect any changes before continuing.
- **Compatibility** — the previous Agent remains available for rollback and older tasks. Its plan prompts, YOLO mode, memory injection, skills and coding tools apply only to that runner. Recovered legacy tasks drop old session and YOLO grants.
- **Memory** — semantic memory using `nomic-embed-text` embeddings; auto-inject and auto-extract toggles; full memory manager with search, add, and clear
- Semantic memory search in the memory manager, with provenance like source type, extraction mode, and linked conversation/message metadata
- Chat auto-extraction requires both the memory button and Auto-extract. The legacy Agent uses its separate Inject + Save setting.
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

**Choose a backend**
- Start [Ollama](https://ollama.com) with a local model, or configure `llama-server` and a GGUF model for llama.cpp.
- Python 3 is optional for Whisper voice input and Python scripts. The Windows installer does not require a separate Node.js installation.

**Run from source**

Use [Node.js](https://nodejs.org) 20.x to match the release workflow. The source checks include Node.js 20.20.2.

```bash
git clone https://github.com/BorisHrzenjak/OllamaBrah.git
cd OllamaBrah
npm ci
npx electron-builder install-app-deps
npm start
```

> `electron-builder install-app-deps` is required because `better-sqlite3` is a native addon that must be compiled against Electron's bundled Node version. Skipping this step will cause a crash on startup.

**Use Agent with a local model**

Open OllamaBrah, select a model and switch to **Agent → Select Folder**. Choose a folder with sample files and leave **Ask before changes** selected. Try “Read notes.md and summarize the deadlines. Do not change any files.” Expand the activity to see what the model read. File tools require a selected folder unless you enable Full access.

New models use **Standard tool calls**. If the model only describes a tool or shows an example, open **Settings → Agent Mode → Tool requests** and select **Structured JSON**. Start a new task. This preference saves automatically for the selected backend and model. A different GGUF path has its own setting. Returning to Standard tool calls clears the preference. There is no automatic model switch or execution of examples.

In the [local comparison](plan.md#m5-rollout-results), Qwen 3.5 9B on Ollama and Gemma 4 12B on both backends worked with standard tool calls. Cydonia 24B needed Structured JSON on both. Review proposed edits carefully, including whitespace. An early Cydonia test joined two lines in a sample file.

For testing, `OLLAMABRAH_AGENT_FORMAT=json` forces JSON for all new native tasks and locks the selector until you remove the variable and restart. To temporarily use the old runner for new tasks, close the app first and run the following in PowerShell.

```powershell
$env:OLLAMABRAH_AGENT = 'legacy'
npm start
Remove-Item Env:OLLAMABRAH_AGENT
```

Start normally again to return to native. Existing runs always keep their implementation and tool format. Rollback preserves the saved files.

- **Folders.** Use the access menu to add up to seven read-only or writable folders. Refer to the primary folder as `@1/`, the second as `@2/`, and so on. Selecting a different primary folder or restarting clears the extra grants and resets session presets. Full access stays on.
- **Review and recovery.** Expand activity for details. Enable model timings in Settings under Agent Mode. Stop cancels further work. Completed changes remain on disk. Reload reconnects to an active task. For an interruption, inspect the files and use Continue to resume the same task.
- **Output actions.** Open uses the Windows file association for TXT, Markdown, PDF, PNG, JPEG and WebP files. Use Show in folder for other types, including CSV. Access is checked again on click. Undo or Undo batch applies to the most recent supported change.
- **Permissions.** Ask before changes shows a diff or one itemized preview per batch. Read only blocks changes. Trusted workspace skips file approvals within writable grants for this session and still asks before recycling.
- **Full access.** In Agent, open **Ask before changes → Full access** and confirm **Enable Full access**. New desktop tasks can read, write, move and recycle files on local drives and run commands and scripts without prompting. The working folder defaults to your home folder. Give an absolute path for another location. Native file tools still check blocked paths, links, disabled tools and explicitly read-only folders.
- **Turning it off.** Full access persists across restarts. Choose **Ask before changes** or **Read only** to stop active Full access tasks and clear the saved choice. **Clear folders** also turns it off. Earlier changes remain. Continue uses ordinary approvals. Local API requests cannot use this permission.
- **File operations.** Search UTF-8 text, edit a unique match or append content. Review up to 12 items to create folders, copy, move, rename or recycle files. Existing destinations are protected. Text reads support 256 KiB and edits support 16,000 characters. File transfers support 32 MiB per file.
- **Undo last.** Confirm the latest supported changes in the selected workspace. Undo removes unchanged creations or copies, restores text and reverses moves. It skips conflicts and leaves later edits intact. Restore recycled files manually from the Windows Recycle Bin. The local profile keeps up to 20 batches and 2 MiB of undo records including previous text. Entries expire after seven days and are pruned on the next change.
- **Offline documents.** Agent accepts PDFs and images up to 8 MiB. It extracts up to 40 PDF pages. Image and scan recognition uses existing English data in the app profile's `tesseract-cache/eng.traineddata`. For PDFs without text, OCR covers up to 10 pages. Missing data is reported without a download.
- **Research.** Web prefers Tavily and Deep prefers Exa. Either can use the other configured provider. Review the provider and query before sending. Reading a known public URL forwards it to Jina Reader with separate approval, even without a search key. Auto and Off disable both actions. Local tasks need no key.

**Use PC tools on Windows**

In Agent, open **PC tools** beside the folder controls. Enable only the capabilities you need, click **Done** and start a new task. Quitting resets the individual switches. Full access automatically enables command and script execution while it is selected.

- **Inspect this PC** exposes basic system details, process names and IDs. Launching Notepad, Calculator or Paint and opening an authorized folder or supported file asks first.
- **Clipboard** asks before each read or replacement. Read text goes to the selected model and local run history. Keep secrets off the clipboard.
- **Commands and scripts** require Windows PowerShell for process supervision. Installed PowerShell 7 and Python are optional script runtimes. Read only blocks execution. Check the code, command, folder, timeout and purpose before choosing **Allow once**. For example, ask the agent to list the durations of local clips with an installed utility and save a report.

**Code runs as your Windows account.** It can change files even in read-only or blocked folders, access private data and use the network even with Web off. There is no sandbox or undo for code. Commands, scripts and limited output enter local run history and model context. Use Full access only with trusted tasks and inputs. Web tools, clipboard access, app launches and declared or recognized installations still require consent. Arbitrary code can hide an installation.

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
npm run test:electron -- --legacy
npm run test:electron -- --native
npm run test:electron -- --files
npm run test:electron -- --conversation
```

Close OllamaBrah before the Electron suite so port 3456 is available. Use `npm run test:electron` so the launcher can remove its entire temporary profile after Electron exits. Tests use a simulated local model. For the guided conversation check with real file buttons, run `npm run test:electron -- --review-conversation` and follow the terminal prompts. Inspect the sample files before closing the test window.

After building, run `npm run test:electron -- --packaged` to check the archive under `dist/win-unpacked`. For a custom build output directory, use `--packaged=dist/my-test` in place of `--packaged`. The test checks the app name, version and Windows process supervisor before loading the archive. A clean installation still needs a separate manual check.

On Windows, `npm run test:desktop` runs real temporary processes. The optional clip check uses installed FFmpeg and ffprobe. For guided review, run `npm run test:desktop-ui -- --review`. Follow the terminal prompts for approval, denial and Stop. The test restarts its own Electron process mid-script. Choose Continue once, then check `once.txt` contains only `FIRST` and `SECOND` on separate lines and `denied.txt` is absent before closing the test window.

To try Full access in a disposable profile, close OllamaBrah and run `npm run test:desktop-ui -- --full --review`. Follow the instructions above the permissions menu. A simulated model writes a temporary file outside the selected folder and reads it using real PowerShell. After the automatic restart, switch back to Ask before changes and deny the last edit. Your regular profile is unchanged.

For a guided source migration check, close OllamaBrah and run `npm run test:migration -- --review`. Keep the terminal open. Three windows use a disposable profile and a simulated model. Use the blue button at the bottom of each window to advance.

1. Choose **Allow once** for `result.txt`. Check “Written once.” and click **Next**. Leave the file in place.
2. The previous Agent opens. Check earlier messages and “rollback agent reply”, then click **Next**.
3. The native Agent returns. Check “return agent reply” and the earlier messages. Click **Finish review** to remove the test files.

The test checks `ORBIT` in `result.txt` and `start!` in `log.txt` automatically. The terminal prints the folder path if you want to inspect them before finishing. Undo removes the output needed for this check.

**Independent QA with an external coding agent**

Give the external coding agent [the QA assignment](qa/QWEN.md) and access to this checkout. The [playbook](qa/PLAYBOOK.md) covers automated source tests, optional real models, disposable desktop exercises and Windows package checks. Close OllamaBrah before starting. `npm run qa` runs the scripted source suite and writes local evidence to `logs/qa`. It does not build the app. Real models and installed-app review are separate.

**Build a distributable**
```bash
npm run build
```
Produces a Windows installer in `/dist`.

**Publish a release (maintainers)**

Commit `releases/v<version>.md` alongside the matching `package.json` version on `main`. Use [v1.28.0](releases/v1.28.0.md) as an example. Write the body only. The [release workflow](.github/workflows/release.yml) adds the **What's New** heading and the **Installation** section with the Windows installer name.

After release approval, run the following from the reviewed commit in Git Bash. Pushing a `v*` tag triggers the build and publication. The workflow reads the Markdown file from the tagged commit and stops before building if the tag differs from `v<version>` or the file is missing or blank.

```bash
tag="v$(node -p "require('./package.json').version")"
git tag -a --cleanup=whitespace "$tag" -F "releases/$tag.md" &&
  git push origin "refs/tags/$tag"
```

Compare the published description with the prepared notes. Verify that the GitHub release includes `Ollama-Brah-Setup-<version>.exe`, its blockmap and `latest.yml`.

---

## Notes

- For the Ollama backend, start the service with `ollama serve` if it is not already running.
- If Ollama is running on a custom address, set the Ollama server URL in `Settings > Ollama` or set `OLLAMA_API_BASE_URL` in `.env`
- To download an Ollama model, run `ollama pull <model-name>`.
- The internal proxy runs on `localhost:3456` — make sure that port is free
- Memory feature requires the `nomic-embed-text` model: `ollama pull nomic-embed-text`
- Voice input requires: `pip install faster-whisper`
- Chat attachments can cache English OCR data on first use. Native Agent uses only local OCR data and reports when it is missing.

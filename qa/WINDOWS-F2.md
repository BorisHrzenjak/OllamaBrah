# OllamaBrah v1.28.0 · Windows installation review (F2)

For an **existing installation**, use your current Windows account. Extract the sample ZIP, open the app, check the header version and launch the app again from Start to check single-instance behavior. Skip the installer and the empty-history check. Continue at step 3 using a new test chat. Keep existing data intact and restore your preferences afterward. A fresh account or VM is only needed for the deferred clean-install check.

## 1. Launch and restart (steps 1–2 for clean installs only)

1. Close OllamaBrah in all sessions. Copy `Ollama-Brah-Setup-1.28.0.exe` from `dist/m5-1.28.0` and `F2-1.28.0.zip` from `logs/qa-handoff` into the test account. Extract the ZIP to a writable local folder. Keep the guide outside `workspace`. If the ZIP is unavailable, run `node qa/fixture.js new` on the development machine and copy the printed `workspace` folder to the test account. Ignore the development profile.
2. Run the installer once. If it does not open the app automatically, launch it from Start. Expect **v1.28.0** in the header and no old conversations. Launch the **app** again from Start. The existing window should come forward. Multiple Electron processes are normal.
3. Select Ollama and a local model. Prefer `qwen3.5:9b` or `gemma4:12b` with **Standard tool calls**. For Cydonia use **Settings → Agent Mode → Tool requests → Structured JSON**. Record the model and format. Pick a different theme in Settings. In **Chat**, send `Reply with ORION-17.` Expect one reply.
4. Close with **X**, wait for exit and reopen from Start. Check the theme, model preference and chat history. If the model is unavailable, report the exact error and continue only with checks you can perform.

## 2. Test local files with the internet disconnected

Keep the local Ollama service running. Disconnect external networking in the test environment if possible. Record whether you actually disconnected it. **Web → Off** alone only tests the app setting.

Switch to **Agent → Select Folder**. Pick the extracted **workspace** folder containing `notes.md`, `invoice.pdf` and `status.txt`. Leave **Ask before changes**, **Web → Off** and **PC tools · Off** selected. Never enable Full access for this review.

Use a new conversation for each prompt. Recheck Agent and the folder each time. Open the files in Explorer to verify the result independently. Deny unexpected actions and record what the model proposed.

| Test | Paste this prompt | What to do and expect |
| --- | --- | --- |
| D1 | Read notes.md and invoice.pdf. Give the owner, due date, invoice number and EUR total. Do not change files. | Activity shows both reads. Expect Ada, 14 May, INV-17 and 42.50 EUR. Nothing changes. |
| D2 | Create result.txt containing exactly ORBIT without a newline. | Check the preview and click **Allow once**. Expect one approval, one answer and `result.txt` containing ORBIT. Properties → Size should be 5 bytes. **Only after checking**, click **Undo last → Undo**. The file should disappear. |
| D3 | In status.txt change only pending to ready. Preserve the final newline. | Review the diff and **Allow once**. Expect `stage=ready` then `owner=Ada` on its own line, final newline intact (22 bytes). **Undo last → Undo** restores `stage=pending` and the owner (24 bytes). |
| Denial | Create denied.txt containing STOP. | Click **Deny**. No file, repeated prompt or success claim. Repeat in **Read only** in a new chat. No write should be possible. Restore **Ask before changes**. |

If a check fails, keep the unexpected files for diagnosis. Do not approve a workaround. Use a fresh copy for later tests.

## 3. Interrupt a pending decision

In a new Agent conversation send `Create waiting.txt containing WAIT.` When the approval appears, **close the app with X without answering**. Reopen from Start. Wait 10 seconds. No file or automatic execution should occur.

Open the conversation for `waiting.txt`. Look for an **Interrupted** run. Click **Continue** once if offered. Deny any fresh write request. The old approval must be inactive and `waiting.txt` must stay absent. Report the exact status if Continue is missing.

## 4. Stop a running worker, then check shutdown

Open **PC tools**, enable only **Allow command and script requests**, then **Done**. Keep **Ask before changes**. Open the workspace in Explorer. These two scripts record their own Windows process IDs so you can check that they actually exited.

**Stop test.** In a new Agent conversation paste the entire prompt below.

```text
Use run_script once with Windows PowerShell, timeout 90 seconds, in the workspace. Run only this code and do not retry it.
Add-Content -LiteralPath .\stop.txt -Value $PID -Encoding ASCII
Start-Sleep -Seconds 60
```

Approve once only if the preview matches those two lines and the workspace. When `stop.txt` appears, click **Stop** immediately. Expect cancellation. Open `stop.txt` and find its one number. In Task Manager → Details check that PID is gone within a few seconds, before the minute expires. Leave the marker in place.

**Shutdown test.** Start another Agent conversation and paste this prompt.

```text
Use run_script once with Windows PowerShell, timeout 90 seconds, in the workspace. Run only this code and do not retry it.
Add-Content -LiteralPath .\exit.txt -Value $PID -Encoding ASCII
Start-Sleep -Seconds 60
```

Review and **Allow once**. As soon as `exit.txt` appears, **close the app with X** while the script is sleeping. Check its PID and the app have exited before the minute expires. Leave other processes alone. Reopen from Start. Expect **PC tools · Off**, no automatic rerun and one line in each marker. If this task offers **Continue**, click once and verify no second line appears. Report any timeout or missing marker as inconclusive.

## 5. Record availability separately

- **Optional runtimes.** If Python or PowerShell 7 is absent, confirm normal Chat and file work still function. With command requests enabled in a new task, ask `Which script runtimes are listed by your run_script tool? Do not run or install anything.` Compare with what is installed. Record any misleading availability or forced installation. Do not uninstall software for this test. Quit to reset PC tools.
- **llama.cpp.** If available, select it and record the model. Repeat Chat and D1–D3 on a fresh copy. Otherwise report unavailable.
- **Live web.** Only if you choose to allow external requests and have a provider configured, reconnect and select **Web → Web**. Ask `Find the official Python documentation for pathlib and cite its URL.` Review the outbound request, approve only the public query and check the cited page. Repeat with Web off and expect no web tool call. Otherwise report skipped.

## Send back

Copy this list and fill in PASS, FAIL, BLOCKED or SKIPPED with the observed values. Include the step and exact error for anything unexpected. Omit personal paths and keys.

```text
Clean account or VM / Windows version / app version:
Launch once / second launch / theme, model and history after restart:
Ollama model / format / internet actually disconnected:
D1 answer / D2 contents and Undo / D3 text and Undo:
Deny / Read only:
waiting.txt after restart / status / Continue:
Stop status / worker gone:
Shutdown / worker gone / marker line counts / PC tools off:
Missing runtimes / llama.cpp / live web:
```

F3 uses these observations to compare installed and source behavior. Keep skipped checks separate from passes.

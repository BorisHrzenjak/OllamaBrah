'use strict';

// Only compact, serializable activity belongs in a conversation. Full events,
// permission arguments, diffs and model diagnostics remain in the run store.
const NativeActivity = (() => {
    const labels = {
        read_file: 'Read', write_file: 'Write', edit_file: 'Edit', list_files: 'List',
        search_files: 'Search files', manage_files: 'Manage files', web_search: 'Search web', read_url: 'Read page',
        system_info: 'Inspect PC', list_processes: 'List processes', launch_app: 'Launch app', open_item: 'Open item',
        read_clipboard: 'Read clipboard', write_clipboard: 'Replace clipboard', discover_runtime: 'Find runtime',
        run_command: 'Run command', run_script: 'Run script',
    };
    function element(tag, className, text) {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    let latestUndo;
    function updateUndo(id, preset) {
        latestUndo = preset === 'read' ? null : id;
        for (const button of document.querySelectorAll('.native-undo')) {
            button.hidden = button.dataset.undo !== latestUndo;
        }
    }

    function button(label, action) {
        const node = element('button', 'native-action', label);
        node.onclick = async () => {
            if (node.disabled) return;
            node.disabled = true;
            try { await action(); }
            catch (error) { alert(error.message); }
            finally { node.disabled = false; }
        };
        return node;
    }

    function artifacts(view, runId, items, undo) {
        const list = element('div', 'native-files');
        const groups = new Set();
        for (const item of items) {
            const row = element('div', 'native-file');
            const name = element('span', 'native-name', item.path);
            name.title = item.operation + ' · ' + item.path;
            row.append(name);
            const invoke = action => window.electronAPI.workspace.artifact(runId, item.index, action);
            if (item.operation !== 'mkdir' && /\.(txt|md|pdf|png|jpe?g|webp)$/i.test(item.path)) {
                row.append(button('Open', () => invoke('open')));
            }
            row.append(button('Show in folder', () => invoke('show')));
            if (item.undo && !groups.has(item.undo)) {
                groups.add(item.undo);
                const batch = items.some(other => other !== item && other.undo === item.undo);
                const reverse = button(batch ? 'Undo batch' : 'Undo', () => undo(item.undo));
                reverse.classList.add('native-undo');
                reverse.dataset.undo = item.undo;
                reverse.hidden = item.undo !== latestUndo;
                row.append(reverse);
            }
            list.append(row);
        }
        if (items.length) view.append(list);
    }

    function create(host, runId, callbacks, saved) {
        host.dataset.runId = runId;
        const activity = saved || { steps: [], files: [], timings: [] };
        const details = element('details', 'native-activity');
        const summary = element('summary', 'native-summary', 'Working…');
        summary.setAttribute('aria-live', 'polite');
        const steps = element('ol', 'native-steps');
        const timings = element('div', 'native-timings');
        const approval = element('div', 'native-review');
        const answer = element('div', 'native-answer');
        details.append(summary, steps, timings);
        host.replaceChildren(details, approval, answer);
        const step = value => steps.append(element('li', '', value));
        activity.steps.forEach(step);
        let text = '';
        let state = 'completed';
        let pending;
        let tool;
        let fileIndex = 0;
        function record(value) {
            activity.steps.push(value);
            step(value);
        }
        function clearApproval() {
            pending?.dispose();
            approval.replaceChildren();
            pending = null;
        }
        function paint(streaming) {
            host.dataset.fullMessage = text;
            answer.replaceChildren();
            if (text) answer.append(callbacks.markdown(text, streaming));
        }
        function event(e) {
            switch (e.type) {
                case 'status':
                    if (e.resetContent) {
                        text = '';
                        state = 'completed';
                        activity.note = '';
                        paint(true);
                    } else if (e.text) record(e.text);
                    summary.textContent = e.text || 'Working…';
                    break;
                case 'content':
                    text += e.text;
                    paint(true);
                    break;
                case 'model_step_diagnostics':
                    activity.timings.push('Step ' + e.step + ' · ' + e.elapsedMs + ' ms');
                    break;
                case 'tool_call':
                    if (text) {
                        text = '';
                        paint(true);
                    }
                    tool = [labels[e.name] || e.name, e.args?.path].filter(Boolean).join(' ');
                    summary.textContent = tool + '…';
                    break;
                case 'permission_request':
                    if (e.resolved) break;
                    clearApproval();
                    pending = callbacks.permission(e);
                    approval.append(pending);
                    summary.textContent = 'Review requested';
                    callbacks.focus(pending);
                    break;
                case 'permission_decision':
                    clearApproval();
                    summary.textContent = e.approved ? 'Approved · working…' : 'Denied';
                    if (!e.approved) activity.denied = (activity.denied || 0) + 1;
                    break;
                case 'file_changed': {
                    const { operation, path, destination, status } = e.result;
                    const index = fileIndex++;
                    if (status === 'done') {
                        activity.files.push({ path: destination || path, operation, index, undo: e.undo });
                    } else record('Recycled ' + path);
                    break;
                }
                case 'tool_result': {
                    clearApproval();
                    let result = e.error ? String(e.result).slice(0, 200) : 'done';
                    if (['run_command', 'run_script'].includes(e.name)) {
                        try {
                            const output = JSON.parse(e.result);
                            result = output.timedOut ? 'Timed out' : 'Exit ' + output.exitCode;
                            if (output.invalidOutput) result += ' · invalid UTF-8';
                            if (output.truncated) result += ' · output shortened';
                            if (output.stderr) result += ' · ' + output.stderr.slice(0, 200);
                        } catch { /* The tool returned a plain error or refusal. */ }
                    }
                    if (e.name === 'manage_files' && !e.error) {
                        // A batch can include successful changes and skipped items.
                        try {
                            const batch = JSON.parse(e.result);
                            result = batch.completed + ' completed';
                            if (batch.failed) {
                                result += ', ' + batch.failed + ' failed';
                                for (const item of batch.items.filter(i => i.error)) {
                                    record(item.path + ' · ' + item.error.slice(0, 200));
                                }
                            }
                        } catch { result = 'See individual outputs'; }
                    }
                    if (e.error) activity.errors = (activity.errors || 0) + 1;
                    record((tool || e.name) + ' · ' + result);
                    tool = null;
                    break;
                }
                case 'cancel_requested':
                case 'cancelled':
                    state = 'cancelled';
                    clearApproval();
                    break;
                case 'error':
                    state = 'failed';
                    activity.note = e.text;
                    break;
                case 'interrupted':
                case 'model_timeout':
                case 'agent_paused':
                case 'run_budget_reached':
                case 'reasoning_only_response':
                case 'empty_model_response':
                    if (e.canResume === false) break;
                    state = e.type === 'interrupted' ? 'interrupted' : 'paused';
                    activity.note = e.text || (e.type === 'run_budget_reached'
                        ? 'Step limit reached.' : 'The model returned no visible answer.');
                    break;
            }
            callbacks.scroll();
        }
        function finish(finalState = state, content = text) {
            clearApproval();
            const status = { completed: 'Finished', cancelled: 'Stopped', paused: 'Paused',
                interrupted: 'Interrupted', failed: 'Failed' }[finalState];
            const parts = [status];
            if (activity.steps.length) parts.push(activity.steps.length === 1 ? '1 step' : activity.steps.length + ' steps');
            if (activity.denied) parts.push(activity.denied + ' denied');
            if (activity.errors > (activity.denied || 0)) parts.push('Check activity');
            if (activity.files.length) parts.push(activity.files.length === 1 ? '1 output' : activity.files.length + ' outputs');
            summary.textContent = parts.join(' · ');
            details.open = false;
            timings.textContent = activity.timings.join(' / ');
            text = content || (finalState === 'cancelled' ? '*(Agent run cancelled.)*' : '*(Agent run ' + finalState + '.)*');
            paint(false);
            if (activity.note) host.append(element('div', 'native-note', activity.note));
            artifacts(host, runId, activity.files, callbacks.undo);
            if (['paused', 'interrupted'].includes(finalState) && callbacks.resume) {
                host.append(button('Continue', () => callbacks.resume(runId)));
            }
            return { text, finalState, activity };
        }
        return { event, finish, clearApproval };
    }
    return { create, updateUndo, label: name => labels[name] || name };
})();

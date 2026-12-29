'use strict';

// Run after rebuilding native dependencies for Electron. Use --packaged to check the ASAR.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const project = path.resolve(__dirname, '..');
const packaged = process.argv.find(arg => arg === '--packaged' || arg.startsWith('--packaged='));
const output = packaged === '--packaged' ? 'dist' : packaged?.slice('--packaged='.length);
const root = packaged ? path.resolve(project, output, 'win-unpacked/resources/app.asar') : project;
if (packaged) {
    // Check the archive before loading app code or creating a test profile.
    const expected = require('../package.json');
    try {
        const actual = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
        assert(actual.name === expected.name && actual.version === expected.version,
            'Expected ' + expected.name + ' ' + expected.version + ', found ' + actual.name + ' ' + actual.version);
        assert(fs.statSync(path.join(root, 'proxy/agent/job.ps1')).isFile(), 'Missing Windows process supervisor');
        console.log('Testing packaged archive', actual.version, root);
    } catch (error) {
        console.error('Cannot test packaged archive', root, error.message);
        process.exit(1);
    }
}
const desktop = process.argv.includes('--desktop') && require('./desktop-electron');
const full = desktop && process.argv.includes('--full') && require('./full-access');
const migration = process.argv.includes('--migration') && require('./migration.test');
const restart = desktop && process.argv.includes('--restart');
const home = migration ? migration.profile : desktop ? process.env.TEST_PC_PROFILE : fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-test-'));
const filesMode = process.argv.includes('--files') || process.argv.includes('--review-files');
const conversationMode = process.argv.includes('--conversation') || process.argv.includes('--review-conversation');
const native = !!desktop || conversationMode || filesMode || process.argv.includes('--native') || process.argv.includes('--review-native');
const review = ['baseline', 'native', 'files', 'conversation', 'desktop'].some(name => process.argv.includes('--review-' + name));
const baseline = native || review || process.argv.includes('--baseline');
const samples = path.join(home, 'samples');
const workspace = migration ? migration.workspace : restart ? path.join(samples, 'workspace') : baseline && require('./baseline/fixtures').seed(samples);
const tasks = baseline && require('./baseline/cases').tasks;
const fileTasks = {
    batch: ['Create archive, copy notes.md there and move inbox/a.txt there.', 'manage_files', { items: [
        { operation: 'mkdir', path: 'archive' },
        { operation: 'copy', path: 'notes.md', destination: 'archive/notes.md' },
        { operation: 'move', path: 'inbox/a.txt', destination: 'archive/a.txt' },
    ] }, '"completed":3', 'Batch complete. Deny the next edit, then click Undo last.'],
    reject: ['Replace pending with ready in status.txt. Please deny this edit.', 'edit_file',
        { path: 'status.txt', operation: 'replace', search: 'pending', content: 'ready' },
        'User denied', 'Edit denied. Click Undo last to restore the batch and confirm Undo.'],
    conflict: ['Append a line to log.txt. The test will then make a later edit. Click Undo last again to check the conflict.',
        'edit_file', { path: 'log.txt', operation: 'append', content: '\nAgent edit' },
        '"saved":"log.txt"', 'Agent edit saved. Click Undo last and confirm Undo. Expect a conflict.'],
    provider: ['Search for museum prices without configured keys.', 'web_search', { query: 'Museum prices' },
        'No Tavily or Exa', 'Search unavailable. No Tavily or Exa key is configured.'],
};
const model = 'qwen3:qa';
const key = 'ollamaBroChat_v2_' + encodeURIComponent(model);
const proxy = 'http://127.0.0.1:3456';
const requests = [];
let mode = 'normal';
let disconnected = 0;
let finishAgent;
const report = 'Orion | Ada | 14 May | pending\n';
const reportAnswer = 'Saved the project report.';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
    for (let i = 0; i < 200; i++) {
        const result = await check();
        if (result) return result;
        await sleep(50);
    }
    throw new Error('Timed out waiting for ' + label);
}

const backend = http.createServer(async (req, res) => {
    const json = data => res.end(JSON.stringify(data));
    if (req.url === '/api/tags') return json({ models: [{ name: model, model, size: 12345 },
        ...(conversationMode ? [{ name: 'other:qa', model: 'other:qa', size: 12345 }] : [])] });
    if (req.url === '/api/ps') return json({ models: [{ name: model, model, context_length: 8192 }] });
    if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools', 'thinking'] });
    if (req.url !== '/api/chat') return json({});
    let data = '';
    for await (const chunk of req) data += chunk;
    requests.push(JSON.parse(data));
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    if (full) return json(full.simulate(mode, requests.at(-1), home));
    if (desktop) return json(desktop.simulate(mode, requests.at(-1)));
    if (migration) return json(migration.reply(mode, requests.at(-1)));
    if (conversationMode && mode === 'report') {
        const results = requests.at(-1).messages.filter(m => m.role === 'tool');
        const call = (name, args) => json({ message: { tool_calls: [{ function: { name, arguments: args } }] }, done: true });
        if (!results.length) return call('read_file', { path: 'notes.md' });
        if (results.length === 1) return call('read_file', { path: 'status.txt' });
        if (!results[0].content.includes('Owner Ada') || !results[1].content.includes('stage=pending')) {
            return json({ message: { content: 'Missing source data.' }, done: true });
        }
        if (results.length === 2) return call('write_file', { path: 'report.txt', content: report });
        if (!results[2].content.includes('"saved":"report.txt"')) return json({ message: { content: 'Write failed.' }, done: true });
        res.write(JSON.stringify({ message: { content: 'Saved the ' } }) + '\n');
        await sleep(500);
        return json({ message: { content: 'project report.' }, done: true });
    }
    if (conversationMode && mode === 'missing') {
        const last = requests.at(-1).messages.findLast(m => m.role === 'tool');
        if (!last) return json({ message: { tool_calls: [{ function: { name: 'read_file', arguments: { path: 'absent.txt' } } }] }, done: true });
        return json({ message: { content: last.content.includes('not found') ? 'File missing.' : 'Unexpected read.' }, done: true });
    }
    if ((filesMode || conversationMode) && fileTasks[mode]) {
        const [, name, args, expected, answer] = fileTasks[mode];
        // A rejected, unavailable tool can be followed by the final-answer hint.
        const last = requests.at(-1).messages.findLast(m => m.role === 'tool');
        if (last) return json({ message: {
            content: last.content.includes(expected) ? answer : 'Unexpected tool result.',
        }, done: true });
        return json({ message: { tool_calls: [{ function: { name, arguments: args } }] }, done: true });
    }
    if (mode === 'stall') {
        res.on('close', () => disconnected++);
        return;
    }
    if (baseline) {
        const script = tasks[mode];
        const last = requests.at(-1).messages.at(-1);
        if (!script) return json({ message: { content: 'Review finished.' }, done: true });
        if (native) {
            if (mode === 'answer') return json({ message: { content: script[1] }, done: true });
            if (last.role === 'tool') {
                const expected = { summary: 'Orion', create: '"saved":"result.txt"', deny: 'User denied' }[mode];
                const content = last.content.includes(expected) ? script[2] : 'Unexpected tool result.';
                return json({ message: { content }, done: true });
            }
            const fn = { ...script[1], name: mode === 'summary' ? 'read_file' : 'write_file' };
            return json({ message: { tool_calls: [{ function: fn }] }, done: true });
        }
        if (last.role === 'tool') {
            const expected = mode === 'deny' ? 'User denied' : 'File written successfully';
            const content = last.content === expected ? script[2] : 'Unexpected tool result.';
            return json({ message: { content }, done: true });
        }
        return json({ message: { tool_calls: [{ function: script[1] }] }, done: true });
    }
    if (mode === 'empty') return json({ message: { role: 'assistant', content: '' }, done: true });
    if (mode === 'deferred') await new Promise(resolve => { finishAgent = resolve; });
    const part = JSON.stringify({ message: { role: 'assistant', content: 'Hello **world** ' } }) + '\n';
    res.write(part.slice(0, 9));
    await sleep(25);
    res.write(part.slice(9));
    if (mode === 'truncated') return res.end();
    json({ message: { role: 'assistant', content: '✓' }, done: true, prompt_eval_count: 21, eval_count: 4 });
});

async function exercise(win) {
    const wc = win.webContents;
    const js = code => wc.executeJavaScript(code);
    if (migration) {
        console.log('Checking migration', process.env.TEST_PHASE);
        if (migration.review) {
            win.show();
            win.focus();
            await until(() => win.isVisible(), 'visible migration review window');
        }
        await js("window.alert = text => console.error('Uncaught dialog ' + text); void 0");
    }
    const el = id => 'document.getElementById(' + JSON.stringify(id) + ')';
    const click = id => js(el(id) + '.click()');
    const history = () => js('window.electronAPI.store.get(' + JSON.stringify(key) + ')');
    const conversation = async () => {
        const state = await history();
        return state?.conversations?.[state.activeConversationId];
    };
    const ready = () => js('!' + el('messageInput') + '.disabled && !' + el('sendButton') + '.disabled');
    const send = async (prompt, scenario = 'normal') => {
        mode = scenario;
        const count = requests.length;
        await js(el('messageInput') + '.value=' + JSON.stringify(prompt) + ';' + el('sendButton') + '.click();' + el('sendButton') + '.click()');
        await until(() => requests.length > count, 'model request for ' + prompt);
        if (!['stall', 'deferred'].includes(scenario)) await until(ready, 'composer after ' + prompt);
        assert.equal(requests.length - count, scenario === 'empty' ? 2 : 1, 'bounded model calls per send');
    };

    await until(async () => (await conversation()) && await ready(), 'startup');
    if (migration) return migration.exercise({ js, click, el, ready, history, conversation, send, model, requests,
        until, setMode(value) { mode = value; } });
    if (full) {
        if (restart) await until(async () => await ready() && await js('document.body.innerText.includes("Read ORBIT outside")'),
            'previous conversation rendered');
        if (review) {
            win.show();
            win.focus();
            await until(() => win.isVisible(), 'visible Full access review');
        }
        await click('agentWorkflowButton');
        return full.exercise({ home, workspace, js, ready, review, restart, requests, until, conversation, el, proxy,
            setMode(value) { mode = value; } });
    }
    if (desktop && restart) return desktop.resume({ home, workspace, js, ready, review, requests, until, conversation });
    if (baseline) {
        const { snapshot, compare } = require('./baseline/fixtures');
        const before = snapshot(samples);
        await click('agentWorkflowButton');
        await until(async () => await js(el('agentWorkspacePath') + '.textContent') === workspace, 'test workspace');
        console.log('Inspect this folder before closing OllamaBrah', workspace);
        if (desktop) return desktop.exercise({ home, workspace, js, ready, review, requests, until, conversation,
            click, el, proxy, setMode(value) { mode = value; } });
        if (conversationMode) return exerciseConversation({ wc, js, click, el, ready, conversation, history, before, snapshot });
        if (filesMode) {
            const { getRun, readRunEvents } = require(path.join(root, 'proxy/agent-runs'));
            if (!review) require('electron').dialog.showMessageBox = async (_window, options) => {
                assert.equal(options.buttons[1], 'Undo');
                return { response: 1 };
            };
            await js('window.undoMessages=[]; const originalAlert=window.alert; window.alert=m=>{window.undoMessages.push(m);' +
                (review ? 'originalAlert(m);' : '') + '}; void 0');
            async function undoLast(expected) {
                const count = await js('window.undoMessages.length');
                console.log('Click Undo last and confirm Undo. Expect', expected);
                if (!review) await click('nativeUndo');
                if (review) while (await js('window.undoMessages.length') === count) await sleep(200);
                await until(async () => await js('window.undoMessages.length') > count, 'undo confirmation');
                assert.match(await js('window.undoMessages.at(-1)'), expected);
            }
            const log = path.join(workspace, 'log.txt');
            for (const [id, [prompt, , , , answer]] of Object.entries(fileTasks)) {
                mode = id;
                const count = requests.length;
                await js(el('messageInput') + '.value=' + JSON.stringify(prompt) + ';' + el('sendButton') + '.click()');
                await until(() => requests.length > count, id);
                if (id !== 'provider') {
                    const label = id === 'reject' ? 'Deny' : 'Allow once';
                    const button = "Array.from(document.querySelectorAll('.agent-perm-buttons button:not(:disabled)'))" +
                        ".find(b => b.textContent === " + JSON.stringify(label) + ")";
                    await until(() => js('!!' + button), label);
                    const preview = await js("Array.from(document.querySelectorAll('.agent-perm-args')).at(-1).textContent");
                    assert.match(preview, id === 'batch' ? /mkdir .*archive[\s\S]+copy .*notes\.md[\s\S]+move .*a\.txt/ : /diff:/);
                    console.log('Choose', label, 'for', id);
                    if (review) while (await js('!!' + button)) await sleep(200);
                    else await js(button + '.click()');
                }
                await until(ready, id + ' complete');
                const message = (await conversation()).messages.at(-1);
                const run = getRun(message.metadata.agentRunId);
                assert.equal(run.status, 'completed', id + ' · ' + (run.lastError || run.status));
                assert.equal(message.content, answer);
                assert.equal(requests.length, count + 2);
                if (id === 'batch') {
                    assert.equal(fs.readFileSync(path.join(workspace, 'archive', 'a.txt'), 'utf8'), 'alpha\n');
                    assert(!fs.existsSync(path.join(workspace, 'inbox', 'a.txt')));
                    assert.equal(fs.readFileSync(path.join(workspace, 'archive', 'notes.md'), 'utf8'), 'Project Orion\nOwner Ada\nDue 14 May\n');
                } else if (id === 'reject') {
                    assert.equal(fs.readFileSync(path.join(workspace, 'status.txt'), 'utf8'), 'stage=pending\nowner=Ada\n');
                    await undoLast(/undone/);
                    assert.deepEqual(snapshot(samples), before);
                } else if (id === 'conflict') {
                    const events = readRunEvents(run.id);
                    for (const type of ['permission_request', 'permission_decision', 'file_changed']) {
                        assert.equal(events.filter(e => e.type === type).length, 1, type);
                    }
                    assert.equal(fs.readFileSync(log, 'utf8'), 'start\nAgent edit');
                    fs.writeFileSync(log, 'Later edit');
                    await undoLast(/Conflict/);
                    assert.equal(fs.readFileSync(log, 'utf8'), 'Later edit');
                } else {
                    assert(!requests.at(-2).tools.some(t => t.function.name === 'web_search'));
                    assert.deepEqual(snapshot(samples), { ...before, 'workspace/log.txt': Buffer.from('Later edit') });
                }
                console.log('PASS files', id);
            }
            return;
        }
        if (native) {
            await send(tasks.answer[0], 'answer');
            assert.equal((await conversation()).messages.at(-1).content, '42');
            assert.deepEqual(requests.at(-1).tools.map(t => t.function.name),
                ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'manage_files']);
            console.log('PASS native direct answer');
        }
        for (const id of native ? ['summary', 'create', 'deny'] : ['create', 'deny']) {
            mode = id;
            const count = requests.length;
            await js(el('messageInput') + '.value=' + JSON.stringify(tasks[id][0]) + ';' + el('sendButton') + '.click()');
            await until(() => requests.length > count, 'model request');
            const labels = id === 'summary' ? [] : [id === 'create' ? 'Allow once' : 'Deny'];
            if (!native) labels.unshift('Approve once');
            for (const label of labels) {
                const button = "Array.from(document.querySelectorAll('.agent-perm-buttons button:not(:disabled)'))" +
                    ".find(b => b.textContent === " + JSON.stringify(label) + ")";
                await until(() => js('!!' + button), label);
                if (native) {
                    assert.equal(await js("document.querySelectorAll('.agent-perm-session').length"), 0);
                    assert(await js("Array.from(document.querySelectorAll('.agent-perm-args')).at(-1).textContent.includes('diff:')"));
                }
                if (review) {
                    console.log('Choose', label);
                    while (await js('!!' + button)) await sleep(200);
                } else await js(button + '.click()');
            }
            await until(ready, 'result for ' + id);
            assert.equal(requests.length - count, 2);
            assert.equal((await conversation()).messages.at(-1).content, tasks[id][2]);
            assert.deepEqual(compare(id === 'summary' ? id : 'create', before, snapshot(samples)), { mismatches: 0, unintended: 0 });
            console.log(native ? 'PASS native' : 'PASS baseline', id);
        }
        if (native) {
            await send('Wait for me to press Stop.', 'stall');
            const id = await until(async () => (await conversation()).activeAgentRunId, 'native run');
            if (review) {
                console.log('Press Stop in OllamaBrah');
                while (!disconnected) await sleep(200);
            } else await click('stopButton');
            await until(async () => disconnected && await ready(), 'Stop');
            const record = await (await fetch(proxy + '/api/agent/runs/' + id)).json();
            assert.equal(record.implementation, 'native');
            assert.equal(record.status, 'cancelled');
            assert.deepEqual(compare('create', before, snapshot(samples)), { mismatches: 0, unintended: 0 });
            console.log('PASS native Stop and unchanged files');
        }
        mode = 'normal';
        return;
    }
    const skills = await (await fetch(proxy + '/api/skills/list')).json();
    assert.deepEqual(skills.filter(s => s.builtin).map(s => s.name).sort(),
        ['deep-researcher', 'file-organizer', 'terminal-helper', 'web-extractor']);
    const parse = require(path.join(root, 'proxy/skills')).parseSkillFrontmatter;
    assert.equal(parse('\uFEFF---\r\nname: test\r\n---\r\n').name, 'test');
    console.log('PASS isolated startup, bundled skills and Windows metadata');

    for (let i = 1; i <= 6; i++) {
        await send('Turn ' + i);
        const { messages } = await conversation();
        assert.equal(messages.length, 2 * i);
        assert.equal(messages.at(-1).content, 'Hello **world** ✓');
        assert.equal(requests.at(-1).messages.filter(m => m.role === 'user').length, i);
        assert.equal(requests.at(-1).think, false);
    }
    assert.equal(await js("document.querySelectorAll('.bot-message strong').length"), 6);
    console.log('PASS multi-turn, duplicate send guard, Markdown, fragmented stream and final record');

    await send('Early EOF', 'truncated');
    assert.equal((await conversation()).messages.at(-1).metadata.failed, true);
    await send('Recovery');
    assert(!JSON.stringify(requests.at(-1).messages).includes('[Error:'));
    assert.equal((await conversation()).messages.at(-1).content, 'Hello **world** ✓');
    console.log('PASS truncated reply and next-turn recovery');

    mode = 'stall';
    const count = requests.length;
    await js("document.querySelector('.regenerate-button').click()");
    await until(() => requests.length > count, 'regeneration');
    await sleep(16000); // Cross the real readiness polling interval.
    assert.equal(await ready(), false);
    assert.equal(await js(el('stopButton') + '.style.display'), 'flex');
    await click('stopButton');
    await until(async () => disconnected && await ready(), 'upstream cancellation');
    const stopped = (await conversation()).messages.at(-1);
    assert.equal(stopped.metadata.failed, true);
    assert.equal(stopped.alternatives[0].content, 'Hello **world** ✓');
    await js("document.querySelector('.version-nav-button').click()");
    await until(async () => (await conversation()).messages.at(-1).content === 'Hello **world** ✓', 'restore alternative');
    console.log('PASS busy composer across status poll, Stop, cancelled regeneration and version restore');

    await click('settingsButton');
    await until(() => js(el('settingsModal') + ".classList.contains('active')"), 'settings');
    assert.equal(await js(el('contextLimitInput') + '.value'), '');
    await click('saveSystemPromptButton');
    await until(() => js('!' + el('settingsModal') + ".classList.contains('active')"), 'settings save');
    assert(!(await history()).contextLimitOverride);
    await js("const dt = new DataTransfer(); dt.items.add(new File(['sample-attached-text'], 'sample.txt', {type:'text/plain'}));" +
        el('fileInput') + '.files=dt.files;' + el('fileInput') + ".dispatchEvent(new Event('change'))");
    await until(() => js(el('imagePreviewArea') + ".textContent.includes('sample.txt')"), 'attachment');
    await send('Read document');
    assert(JSON.stringify(requests.at(-1).messages).includes('sample-attached-text'));
    console.log('PASS automatic context on settings save and document attachment');

    await click('newChatButton');
    await until(async () => (await conversation())?.messages.length === 0, 'new chat');
    await click('agentWorkflowButton');
    const before = disconnected;
    await send('Agent cancellation', 'stall');
    const id = await until(async () => (await conversation()).activeAgentRunId, 'active agent');
    await js("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}))");
    await until(async () => disconnected > before && await ready(), 'Escape cancelling upstream');
    await until(async () => (await (await fetch(proxy + '/api/agent/runs/' + id)).json()).status === 'cancelled', 'cancelled durable run');
    assert(!(await conversation()).activeAgentRunId);
    console.log('PASS new chat, Escape cancels the agent run and the upstream request');

    await send('Recover after reload', 'empty');
    const paused = (await conversation()).messages.at(-1).metadata;
    assert.equal(paused.agentRunState, 'paused');
    mode = 'normal';
    await new Promise(resolve => {
        wc.once('did-finish-load', resolve);
        wc.reload();
    });
    await until(async () => await ready() && await js("document.querySelectorAll('.user-message').length === 2"), 'restored chat');
    const selector = '.agent-run-item[data-run-id="' + paused.agentRunId + '"]';
    await until(() => js('!!document.querySelector(' + JSON.stringify(selector) + ')'), 'reloaded agent history');
    await js('document.querySelector(' + JSON.stringify(selector) + ').click()');
    const resume = process.argv.includes('--legacy') ? '.agent-continue-btn' : '.message-text-content > button.native-action';
    await until(() => js('!!document.querySelector(' + JSON.stringify(resume) + ')'), 'resume controls');
    await js('document.querySelector(' + JSON.stringify(resume) + ').click()');
    await until(async () => (await conversation()).messages.at(-1).metadata.agentRunState === 'completed' && await ready(), 'saved agent result');
    assert.equal((await conversation()).messages.at(-1).content, 'Hello **world** ✓');
    console.log('PASS bounded empty retry, history replay and durable agent resume after reload');

    const url = wc.getURL();
    await send('Complete while away', 'deferred');
    const pending = await until(async () => (await conversation()).activeAgentRunId, 'pending run');
    await wc.loadURL('about:blank');
    finishAgent();
    await until(async () => (await (await fetch(proxy + '/api/agent/runs/' + pending)).json()).status === 'completed', 'background completion');
    await wc.loadURL(url);
    await until(async () => (await conversation()).messages.at(-1)?.metadata?.agentRunId === pending && await ready(), 'restored answer');
    const restored = await conversation();
    assert.equal(restored.messages.at(-1).content, 'Hello **world** ✓');
    assert(!restored.activeAgentRunId);
    console.log('PASS restoring an agent response completed with the renderer closed');
}

async function exerciseConversation({ wc, js, click, el, ready, conversation, history, before, snapshot }) {
    const owner = (await history()).activeConversationId;
    const runs = require(path.join(root, 'proxy/agent-runs'));
    const count = selector => js('document.querySelectorAll(' + JSON.stringify(selector) + ').length');
    const choose = selector => js('document.querySelector(' + JSON.stringify(selector) + ').click()');
    const reload = async () => {
        await new Promise(resolve => {
            wc.once('did-finish-load', resolve);
            wc.reload();
        });
        await until(() => js("document.body.classList.contains('native-agent')"), 'native controls');
    };
    async function start(scenario, prompt) {
        mode = scenario;
        const prior = requests.length;
        await js(el('messageInput') + '.value=' + JSON.stringify(prompt) + ';' + el('sendButton') + '.click()');
        await until(() => requests.length > prior, scenario);
    }
    async function userClick(selector, label) {
        await until(() => count(selector), label);
        if (!review) return choose(selector);
        console.log(label);
        while (await count(selector)) await sleep(200);
    }

    assert.equal(await js(el('agentResearchValue') + '.textContent'), 'Off');
    assert.equal(await js(el('nativeAccess') + '.value'), 'ask');
    assert(await js(el('micButton') + '.offsetWidth > 0 && !' + el('micButton') + '.disabled'));
    assert(await js(el('modelSwitcherButton') + '.offsetWidth > 0'));
    await start('report', 'Read notes.md and status.txt. Save the project details in report.txt. Choose Allow once.');
    await until(() => count('.agent-perm-allow'), 'single review');
    const id = (await conversation()).activeAgentRunId;
    const permission = runs.getRun(id).pendingPermission.id;
    if (!review) {
        await reload();
        await until(() => count('.agent-perm-allow'), 'reconnected prompt');
        assert.equal(runs.getRun(id).pendingPermission.id, permission);
    }
    assert.equal(await count('.agent-permission-card'), 1);
    assert.equal(await count('.agent-perm-buttons button'), 2);
    assert(await js("document.querySelector('.agent-perm-args').textContent.includes('Orion')"));
    await userClick('.agent-perm-allow', 'Choose Allow once for report.txt');
    if (!review) {
        await until(() => js("document.querySelector('.native-answer')?.textContent.trim() === 'Saved the'"), 'partial answer');
        await reload();
        await until(async () => !(await conversation()).activeAgentRunId, 'reconnect after write');
    }
    await until(ready, 'report completion');
    assert.equal((await conversation()).messages.at(-1).content, reportAnswer);
    assert.equal(await count('.native-activity[open], .agent-permission-card, .agent-run-section'), 0);
    const expected = { ...before, 'workspace/report.txt': Buffer.from(report) };
    assert.deepEqual(snapshot(samples), expected);
    const destination = path.join(workspace, 'report.txt');
    const original = fs.statSync(destination).mtimeMs;
    const events = runs.readRunEvents(id);
    for (const type of ['permission_request', 'permission_decision', 'file_changed']) {
        assert.equal(events.filter(e => e.type === type).length, 1, type);
    }
    assert.equal(events.filter(e => e.type === 'plan_request').length, 0);
    console.log('PASS single approval, two source reads, streaming and exact report');
    await reload();
    await until(async () => await ready() && await count('.native-file'), 'saved output after reload');
    assert.equal(await count('.native-undo:not([hidden])'), 1);
    assert.equal(await count('.native-answer'), 1);
    assert.equal(await count('.agent-permission-card'), 0);
    if (!review) {
        const { shell } = require('electron');
        const opened = [];
        shell.openPath = async file => { opened.push(['open', file]); return ''; };
        shell.showItemInFolder = file => { opened.push(['show', file]); };
        await choose('.native-file button:first-of-type');
        await until(() => opened.length, 'open');
        await choose('.native-file button:nth-of-type(2)');
        await until(() => opened.length === 2, 'show');
        const call = (runId, i) => js('window.electronAPI.workspace.artifact(' + JSON.stringify(runId) + ',' + i + ',"open").then(()=>false,()=>true)');
        assert(await call('../invalid', 0));
        assert(await call(id, 1));
        const dummy = path.join(workspace, 'empty.cmd');
        fs.writeFileSync(dummy, '');
        runs.appendRunEvent(id, { type: 'file_changed', affected: [dummy],
            result: { status: 'done', path: 'empty.cmd', operation: 'write' } });
        assert(await call(id, 1));
        fs.unlinkSync(dummy);
        await js('window.electronAPI.store.set("agentWorkspaceRoot", null)');
        assert(await call(id, 0));
        await js('window.electronAPI.store.set("agentWorkspaceRoot",' + JSON.stringify(workspace) + ')');
        assert.deepEqual(opened, [['open', destination], ['show', destination]]);
    }
    if (review) {
        await js("const next = document.createElement('button'); next.id='nextReview'; next.className='native-action';" +
            "next.textContent='After Open and Show in folder, click here for the next check'; next.onclick=()=>next.remove();" +
            "document.querySelector('.native-files').after(next); next.scrollIntoView();");
        await userClick('#nextReview', 'Open report.txt and choose Show in folder, then proceed to the next check.');
    }
    await start('reject', 'Deny this edit to status.txt.');
    await userClick('.agent-perm-deny', 'Choose Deny');
    await until(ready, 'denial');
    assert((await conversation()).messages.at(-1).metadata.nativeActivity.denied);
    assert(requests.at(-1).messages.some(m => m.role === 'assistant' && m.content.startsWith(reportAnswer) && m.content.includes('report.txt')));
    await start('missing', 'Read absent.txt. It should be missing.');
    await until(ready, 'recoverable error');
    const failed = (await conversation()).messages.at(-1);
    assert.equal(failed.content, 'File missing.');
    assert.equal(failed.metadata.nativeActivity.errors, 1);
    assert.deepEqual(snapshot(samples), expected);
    console.log('PASS saved artifacts, follow-up, denied change and failed read');
    await start('stall', 'Press Stop to cancel this request.');
    const stopped = (await conversation()).activeAgentRunId;
    await userClick('#stopButton[style*="flex"]', 'Press Stop');
    await until(async () => disconnected && await ready(), 'Stop');
    assert.equal(runs.getRun(stopped).status, 'cancelled');
    assert.equal((await conversation()).messages.at(-1).metadata.agentRunState, 'cancelled');

    // Simulate a process restart with an unfinished run and an old, plain conversation.
    const state = await history();
    const prompt = 'Continue the interrupted task.';
    const unfinished = runs.createRun({ conversationId: owner, model, backend: 'ollama',
        workspaceRoot: workspace, messages: [{ role: 'user', content: prompt }] });
    runs.recoverInterruptedRuns();
    state.conversations[owner].activeAgentRunId = unfinished.id;
    state.conversations[owner].messages.push({ role: 'user', content: prompt });
    state.conversations.legacy = { id: 'legacy', summary: 'Earlier chat', lastMessageTime: Date.now(),
        messages: [{ role: 'user', content: 'Old question' }, { role: 'assistant', content: 'Original answer' }] };
    await js('window.electronAPI.store.set(' + JSON.stringify(key) + ',' + JSON.stringify(state) + ')');
    mode = 'normal';
    const calls = requests.length;
    await reload();
    const resume = '.message-text-content > button.native-action';
    await until(async () => await count(resume) && await ready(), 'interrupted task');
    assert.equal(requests.length, calls);
    await userClick(resume, 'Choose Continue once for the interrupted task');
    await until(async () => requests.length > calls && await ready(), 'explicit continuation');
    assert.equal(requests.length, calls + 1);
    const turns = (await conversation()).messages.filter(m => m.metadata?.agentRunId === unfinished.id);
    assert.equal(turns.length, 1);
    assert.equal(turns[0].metadata.agentRunState, 'completed');
    await choose('.conversation-item[data-conversation-id="legacy"]');
    await until(() => js("document.querySelector('.bot-message')?.textContent.includes('Original answer')"), 'old conversation');
    assert.equal(await count('.native-activity'), 0);
    const selector = '.agent-run-item[data-run-id="' + id + '"]';
    await until(() => count(selector), 'report in history');
    if (review) {
        console.log('Check Original answer in Earlier chat. Select the report task in Agent runs.');
        while ((await history()).activeConversationId !== owner) await sleep(200);
    } else await choose(selector);
    await until(() => count('.native-file'), 'original conversation');
    assert.equal((await history()).activeConversationId, owner);
    assert.equal(await count('.message-text-content[data-run-id="' + id + '"]'), 1);
    assert.equal((await conversation()).messages.filter(m => m.metadata?.agentRunId === id).length, 1);
    assert.equal((await history()).conversations.legacy.messages.length, 2);
    assert.equal(fs.statSync(destination).mtimeMs, original);
    assert.deepEqual(snapshot(samples), expected);
    assert.equal(requests.length, calls + 1);
    console.log('PASS Stop, explicit recovery, old chat, original task with no repeated writes or answers');
    if (!review) {
        const { dialog } = require('electron');
        let confirmations = 0;
        dialog.showMessageBox = async (_window, options) => {
            assert.match(options.detail, /report\.txt/);
            confirmations++;
            return { response: 1 };
        };
        assert(await js("window.electronAPI.workspace.native('undo','stale').then(()=>false,()=>true)"));
        assert.equal(confirmations, 0);
        await js("window.alert=m=>{window.lastNotice=m}; void 0");
        await choose('.native-undo');
        await until(() => js('!!window.lastNotice'), 'artifact undo');
        assert.equal(confirmations, 1);
        assert.deepEqual(snapshot(samples), before);
        assert.equal(await count('.native-undo:not([hidden])'), 0);
        await click('chatWorkflowButton');
        await click('modelSwitcherButton');
        const alternate = '#modelSwitcherDropdown [data-model-name="other:qa"]';
        await until(() => count(alternate), 'model selection');
        await choose(alternate);
        await until(() => js(el('modelNameDisplay') + ".textContent.includes('other:qa')"), 'changed model');
        // Exercise the real control without using hardware or loading Whisper.
        await js(`{
            const originalFetch = window.fetch;
            window.fetch = (url, opts) => String(url).includes('/api/stt/')
                ? Promise.resolve(new Response('{"status":"ready"}')) : originalFetch(url, opts);
            navigator.mediaDevices.getUserMedia = async () => { window.micRequested = true; throw Error('disabled'); };
            void 0;
        }`);
        await click('micButton');
        await until(() => js("window.micRequested && window.lastNotice.includes('Microphone')"), 'voice control');
        assert.equal(await js(el('micButton') + '.title'), 'Voice Input');
        console.log('PASS bound artifact undo, model selection and simulated microphone refusal');
    }
}

function fail(err) {
    console.error('FAIL', err);
    app.exit(1);
}
if (!review && !migration?.review) setTimeout(() => fail(new Error('Electron test timeout')), 90000);
if (baseline && !desktop) app.on('quit', () => fs.rmSync(samples, { recursive: true, force: true, maxRetries: 3 }));
app.once('browser-window-created', (_, win) => {
    if (!review && !migration?.review) win.hide();
    const wc = win.webContents;
    wc.setBackgroundThrottling(false);
    wc.on('console-message', (_, level, message) => {
        if (level >= 3 && message.startsWith('Uncaught')) fail(new Error(message));
    });
    wc.once('did-finish-load', () => exercise(win).then(() => {
        // The migration button closes the app via its real title-bar handler.
        if (migration && process.env.TEST_PHASE !== 'seed') return;
        if (full && review) return;
        if (desktop && !restart) return; // The first process exits mid-script.
        if (review && desktop) return console.log('Check once.txt and the final answer, then close OllamaBrah.');
        if (review && conversationMode) return console.log('Check the single report in the original conversation, then close OllamaBrah.');
        if (review) return console.log(filesMode
            ? 'Check that log.txt contains Later edit and the other inputs are unchanged, then close OllamaBrah.'
            : 'Compare the two results with the folder, then close OllamaBrah.');
        console.log('PASS Electron integration');
        backend.close();
        app.quit();
    }).catch(fail));
});

// Never let the normal proxy startup take over another running app's port.
const probe = net.createServer();
probe.once('error', () => fail(new Error('Please close OllamaBrah before testing. Port 3456 is busy.')));
probe.listen(3456, '127.0.0.1', () => probe.close(() => backend.listen(0, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + backend.address().port;
    Object.assign(process.env, {
        OLLAMABRAH_USER_DATA_DIR: home, OLLAMA_API_BASE_URL: url,
        OLLAMABRAH_AGENT_FORMAT: '',
        ...((baseline || migration) && { AGENT_ALLOWED_DIRS: workspace, TAVILY_API_KEY: '', EXA_API_KEY: '' }),
        AGENT_AUTO_RESUME_INTERRUPTED_RUNS: migration ? '1' : '0', LLAMACPP_MODELS_DIR: path.join(home, 'models')
    });
    // Test the production default unless explicitly exercising legacy rollback.
    if (migration ? migration.implementation === 'legacy' : (baseline && !native) || process.argv.includes('--legacy')) process.env.OLLAMABRAH_AGENT = 'legacy';
    else delete process.env.OLLAMABRAH_AGENT;
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
        ...(restart && JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))),
        ...(baseline && { agentWorkspaceRoot: workspace }),
        lastUsedOllamaModel: model, memoryAutoExtract: true, memoryEnabled: false,
        updateNotificationsEnabled: false, agentResearchMode: filesMode ? 'web' : 'off', agentMemoryMode: 'off', agentSkillsMode: 'manual',
        ...(migration && JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'))),
        ollamaApiBaseUrl: url,
    }));
    if (baseline || migration) require('dotenv').config = () => ({ parsed: {} });
    require(path.join(root, 'proxy/stt')).setWhisperStatus('disabled');
    require(path.join(root, 'main.js'));
})));

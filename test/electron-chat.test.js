'use strict';

// Run after rebuilding native dependencies for Electron. Use --packaged to check the ASAR.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const root = path.resolve(__dirname, '..', process.argv.includes('--packaged') ? 'dist/win-unpacked/resources/app.asar' : '.');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-test-'));
const native = process.argv.includes('--native') || process.argv.includes('--review-native');
const review = process.argv.includes('--review-baseline') || process.argv.includes('--review-native');
const baseline = native || review || process.argv.includes('--baseline');
const samples = path.join(home, 'samples');
const workspace = baseline && require('./baseline/fixtures').seed(samples);
const tasks = baseline && require('./baseline/cases').tasks;
const model = 'qwen3:qa';
const key = 'ollamaBroChat_v2_' + encodeURIComponent(model);
const proxy = 'http://127.0.0.1:3456';
const requests = [];
let mode = 'normal';
let disconnected = 0;
let finishAgent;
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
    if (req.url === '/api/tags') return json({ models: [{ name: model, model, size: 12345 }] });
    if (req.url === '/api/ps') return json({ models: [{ name: model, model, context_length: 8192 }] });
    if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools', 'thinking'] });
    if (req.url !== '/api/chat') return json({});
    let data = '';
    for await (const chunk of req) data += chunk;
    requests.push(JSON.parse(data));
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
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

async function exercise(wc) {
    const js = code => wc.executeJavaScript(code);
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
    if (baseline) {
        const { snapshot, compare } = require('./baseline/fixtures');
        const before = snapshot(samples);
        await click('agentWorkflowButton');
        await until(async () => await js(el('agentWorkspacePath') + '.textContent') === workspace, 'test workspace');
        console.log('Inspect this folder before closing OllamaBrah', workspace);
        if (native) {
            await send(tasks.answer[0], 'answer');
            assert.equal((await conversation()).messages.at(-1).content, '42');
            assert.deepEqual(requests.at(-1).tools.map(t => t.function.name), ['list_files', 'read_file', 'write_file']);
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
    await until(() => js("!!document.querySelector('.agent-continue-btn')"), 'resume controls');
    await js("document.querySelector('.agent-continue-btn').click()");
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

function fail(err) {
    console.error('FAIL', err);
    app.exit(1);
}
if (!review) setTimeout(() => fail(new Error('Electron test timeout')), 90000);
if (baseline) app.on('quit', () => fs.rmSync(samples, { recursive: true, force: true, maxRetries: 3 }));
app.once('browser-window-created', (_, win) => {
    if (!review) win.hide();
    const wc = win.webContents;
    wc.setBackgroundThrottling(false);
    wc.on('console-message', (_, level, message) => {
        if (level >= 3 && message.startsWith('Uncaught')) fail(new Error(message));
    });
    wc.once('did-finish-load', () => exercise(wc).then(() => {
        if (review) return console.log('Compare the two results with the folder, then close OllamaBrah.');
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
        OLLAMABRAH_AGENT: native ? 'native' : 'legacy',
        ...(baseline && { AGENT_ALLOWED_DIRS: workspace, TAVILY_API_KEY: '', EXA_API_KEY: '' }),
        AGENT_AUTO_RESUME_INTERRUPTED_RUNS: '0', LLAMACPP_MODELS_DIR: path.join(home, 'models')
    });
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
        ...(baseline && { agentWorkspaceRoot: workspace }),
        lastUsedOllamaModel: model, ollamaApiBaseUrl: url, memoryAutoExtract: true, memoryEnabled: false,
        updateNotificationsEnabled: false, agentResearchMode: 'off', agentMemoryMode: 'off', agentSkillsMode: 'manual'
    }));
    if (baseline) require('dotenv').config = () => ({ parsed: {} });
    require(path.join(root, 'proxy/stt')).setWhisperStatus('disabled');
    require(path.join(root, 'main.js'));
})));
